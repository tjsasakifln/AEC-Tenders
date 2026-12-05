import { NodeOperationError } from 'n8n-workflow';

import { DEFAULT_LIMIT, PAGE_DELAY_MS, PAGE_SIZE } from '../nodes/AecTenders/constants';
import {
	OPERATIONS,
	getById,
	listByPublicationDate,
	listWithOpenProposals,
	searchByKeyword,
	todayInBrazil,
} from '../nodes/AecTenders/operations';
import type { OperationOptions } from '../nodes/AecTenders/operations';
import { ValidationError } from '../nodes/AecTenders/validation';
import {
	createMockContext,
	fullResponse,
	httpError,
	pageBody,
	rawTender,
} from './helpers/mockContext';

const NOW = new Date('2025-06-01T15:30:00.000Z');
const sleep = jest.fn(async (_ms: number) => undefined);
const OPTS: OperationOptions = { now: NOW, pageDelayMs: 0, request: { sleep, random: () => 1 } };

const ids = (rows: Array<{ pncpId?: unknown }>) => rows.map((r) => r.pncpId);
const qsOf = (c: unknown) => (c as [{ qs: Record<string, unknown> }])[0].qs;

beforeEach(() => sleep.mockClear());

describe('todayInBrazil', () => {
	it('uses the Brasilia calendar day (UTC-3)', () => {
		expect(todayInBrazil(new Date('2025-06-01T15:30:00Z'))).toBe('20250601');
		expect(todayInBrazil(new Date('2025-06-01T02:59:59Z'))).toBe('20250531');
		expect(todayInBrazil(new Date('2025-06-01T03:00:00Z'))).toBe('20250601');
		expect(todayInBrazil(new Date('2025-01-01T00:00:00Z'))).toBe('20241231');
	});

	it('adds calendar days ahead (crossing month/year boundaries)', () => {
		expect(todayInBrazil(new Date('2025-06-01T15:30:00Z'), 30)).toBe('20250701');
		expect(todayInBrazil(new Date('2025-12-20T15:30:00Z'), 15)).toBe('20260104');
		expect(todayInBrazil(new Date('2025-06-01T02:00:00Z'), 1)).toBe('20250601');
	});
});

describe('OPERATIONS registry', () => {
	it('exposes the four operations', () => {
		expect(Object.keys(OPERATIONS).sort()).toEqual(
			['getById', 'listByPublicationDate', 'listWithOpenProposals', 'searchByKeyword'].sort(),
		);
		expect(OPERATIONS.getById).toBe(getById);
	});
});

describe('listByPublicationDate', () => {
	const base = { startDate: '2025-05-01', endDate: '2025-05-31', limit: 50 };

	it('queries each modality in turn with formatted dates and transforms tenders', async () => {
		const { ctx, httpRequest } = createMockContext({
			params: { ...base, modality: [4, 5] },
			http: (o) => {
				const qs = o.qs as Record<string, unknown>;
				return pageBody([rawTender(`m${qs.codigoModalidadeContratacao}`)], { paginasRestantes: 0 });
			},
		});
		const out = await listByPublicationDate(ctx, 0, OPTS);
		expect(ids(out)).toEqual(['m4', 'm5']);
		expect(out[0]).toMatchObject({
			currency: 'BRL',
			_extractedAt: NOW.toISOString(),
			tenderObject: 'Obra m4',
		});
		expect(httpRequest.mock.calls.map((c) => c[0].qs)).toEqual([
			{
				dataInicial: '20250501',
				dataFinal: '20250531',
				codigoModalidadeContratacao: 4,
				pagina: 1,
				tamanhoPagina: PAGE_SIZE,
			},
			{
				dataInicial: '20250501',
				dataFinal: '20250531',
				codigoModalidadeContratacao: 5,
				pagina: 1,
				tamanhoPagina: PAGE_SIZE,
			},
		]);
		expect(httpRequest.mock.calls[0][0].url).toMatch(/\/v1\/contratacoes\/publicacao$/);
	});

	it('defaults to the default modalities (4, 5, 6) when none is provided', async () => {
		const { ctx, calls } = createMockContext({
			params: base,
			http: () => pageBody([], {}),
		});
		await listByPublicationDate(ctx, 0, OPTS);
		expect(calls().map((q) => q.codigoModalidadeContratacao)).toEqual([4, 5, 6]);
	});

	it('paginates using paginasRestantes and totalPaginas/numeroPagina', async () => {
		const { ctx, calls } = createMockContext({
			params: { ...base, modality: [4], returnAll: true },
			http: (o) => {
				const page = (o.qs as { pagina: number }).pagina;
				if (page === 1) return pageBody([rawTender('a')], { paginasRestantes: 2 });
				if (page === 2) return pageBody([rawTender('b')], { paginasRestantes: 1 });
				return pageBody([rawTender('c')], { paginasRestantes: 0 });
			},
		});
		expect(ids(await listByPublicationDate(ctx, 0, OPTS))).toEqual(['a', 'b', 'c']);
		expect(calls().map((q) => q.pagina)).toEqual([1, 2, 3]);

		const second = createMockContext({
			params: { ...base, modality: [4], returnAll: true },
			http: (o) => {
				const page = (o.qs as { pagina: number }).pagina;
				return pageBody([rawTender(`p${page}`)], { numeroPagina: page, totalPaginas: 2 });
			},
		});
		expect(ids(await listByPublicationDate(second.ctx, 0, OPTS))).toEqual(['p1', 'p2']);
		expect(second.httpRequest).toHaveBeenCalledTimes(2);
	});

	it('keeps asking until an empty page when the API gives no pagination info', async () => {
		const { ctx, calls } = createMockContext({
			params: { ...base, modality: [4], returnAll: true },
			http: (o) => {
				const page = (o.qs as { pagina: number }).pagina;
				return page <= 2 ? pageBody([rawTender(`p${page}`)]) : pageBody([]);
			},
		});
		expect(ids(await listByPublicationDate(ctx, 0, OPTS))).toEqual(['p1', 'p2']);
		expect(calls()).toHaveLength(3);
	});

	it('applies the limit across modalities and stops requesting more', async () => {
		const { ctx, calls } = createMockContext({
			params: { ...base, modality: [4, 5, 6], limit: 3 },
			http: (o) => {
				const m = (o.qs as { codigoModalidadeContratacao: number }).codigoModalidadeContratacao;
				return pageBody([rawTender(`${m}a`), rawTender(`${m}b`)], { paginasRestantes: 0 });
			},
		});
		expect(ids(await listByPublicationDate(ctx, 0, OPTS))).toEqual(['4a', '4b', '5a']);
		expect(calls().map((q) => q.codigoModalidadeContratacao)).toEqual([4, 5]);
	});

	it('returnAll ignores the limit', async () => {
		const { ctx } = createMockContext({
			params: { ...base, modality: [4], limit: 1, returnAll: true },
			http: () =>
				pageBody([rawTender('a'), rawTender('b'), rawTender('c')], { paginasRestantes: 0 }),
		});
		expect(ids(await listByPublicationDate(ctx, 0, OPTS))).toEqual(['a', 'b', 'c']);
	});

	it('uses DEFAULT_LIMIT when limit is not set', async () => {
		const many = Array.from({ length: DEFAULT_LIMIT + 10 }, (_, i) => rawTender(`t${i}`));
		const { ctx } = createMockContext({
			params: { startDate: '2025-05-01', endDate: '2025-05-31', modality: [4] },
			http: () => pageBody(many, { paginasRestantes: 0 }),
		});
		expect(await listByPublicationDate(ctx, 0, OPTS)).toHaveLength(DEFAULT_LIMIT);
	});

	it('returns [] for empty (204 / empty body / no data array) responses', async () => {
		for (const response of [
			fullResponse(undefined, 204),
			fullResponse(''),
			fullResponse({ data: 'x' }),
		]) {
			const { ctx } = createMockContext({
				params: { ...base, modality: [4] },
				http: () => response,
			});
			expect(await listByPublicationDate(ctx, 0, OPTS)).toEqual([]);
		}
	});

	it.each([
		['invalid start date', { startDate: 'x' }, /Start date is invalid/],
		['invalid end date', { endDate: '2025-02-30' }, /End date is invalid/],
		['start after end', { startDate: '2025-06-01', endDate: '2025-05-01' }, /on or before/],
		['unknown modality', { modality: [99] }, /Unknown modality/],
		['no modality', { modality: [] }, /at least one modality/],
		['zero limit', { limit: 0 }, /Limit must be a positive integer/],
		['fractional limit', { limit: 1.5 }, /Limit must be/],
	])(
		'validation: %s becomes a ValidationError (no request made)',
		async (_n, override, message) => {
			const { ctx, httpRequest } = createMockContext({
				params: { ...base, modality: [4], ...override },
			});
			await expect(listByPublicationDate(ctx, 0, OPTS)).rejects.toThrow(ValidationError);
			await expect(listByPublicationDate(ctx, 0, OPTS)).rejects.toThrow(message);
			expect(httpRequest).not.toHaveBeenCalled();
		},
	);

	it('propagates API errors', async () => {
		const { ctx } = createMockContext({
			params: { ...base, modality: [4] },
			http: () => Promise.reject(httpError(400)),
		});
		await expect(listByPublicationDate(ctx, 0, OPTS)).rejects.toThrow(/INVALID_REQUEST/);
	});

	it('reads parameters for the requested item index', async () => {
		const { ctx, calls } = createMockContext({
			params: [{}, { ...base, modality: [6] }],
			http: () => pageBody([]),
		});
		await listByPublicationDate(ctx, 1, OPTS);
		expect(calls()[0].codigoModalidadeContratacao).toBe(6);
	});
});

describe('listWithOpenProposals', () => {
	it('sends dataFinal = Brasilia today + 30 days by default and an upper-cased UF', async () => {
		const { ctx, httpRequest } = createMockContext({
			params: { stateUf: ' sp ', limit: 10 },
			http: () => pageBody([rawTender('x')], { paginasRestantes: 0 }),
		});
		const out = await listWithOpenProposals(ctx, 0, {
			...OPTS,
			now: new Date('2025-06-01T02:00:00Z'),
		});
		expect(ids(out)).toEqual(['x']);
		expect(qsOf(httpRequest.mock.calls[0])).toEqual({
			dataFinal: '20250630', // 2025-05-31 (Brasilia) + 30
			uf: 'SP',
			pagina: 1,
			tamanhoPagina: PAGE_SIZE,
		});
		expect(httpRequest.mock.calls[0][0].url).toMatch(/\/v1\/contratacoes\/proposta$/);
	});

	it('honours proposalDeadlineDays (number or numeric string)', async () => {
		for (const [days, expected] of [
			[7, '20250608'],
			['10', '20250611'],
		] as const) {
			const { ctx, calls } = createMockContext({
				params: { proposalDeadlineDays: days },
				http: () => pageBody([]),
			});
			await listWithOpenProposals(ctx, 0, OPTS);
			expect(calls()[0].dataFinal).toBe(expected);
		}
	});

	it.each([0, -3, 1.5, 'x'])('rejects invalid proposalDeadlineDays %p', async (days) => {
		const { ctx, httpRequest } = createMockContext({ params: { proposalDeadlineDays: days } });
		await expect(listWithOpenProposals(ctx, 0, OPTS)).rejects.toThrow(
			'Proposal deadline (days) must be a positive integer',
		);
		expect(httpRequest).not.toHaveBeenCalled();
	});

	it('omits uf when empty', async () => {
		const { ctx, calls } = createMockContext({ params: { stateUf: '' }, http: () => pageBody([]) });
		await listWithOpenProposals(ctx, 0, OPTS);
		expect(calls()[0]).not.toHaveProperty('uf');
		expect(calls()[0].dataFinal).toBe('20250701');
	});

	it('paginates up to the limit', async () => {
		const { ctx, calls } = createMockContext({
			params: { limit: 3 },
			http: (o) => {
				const p = (o.qs as { pagina: number }).pagina;
				return pageBody([rawTender(`p${p}a`), rawTender(`p${p}b`)], { paginasRestantes: 5 });
			},
		});
		expect(ids(await listWithOpenProposals(ctx, 0, OPTS))).toEqual(['p1a', 'p1b', 'p2a']);
		expect(calls()).toHaveLength(2);
	});

	it('de-duplicates tenders repeated across pages; empty pncpId is never a duplicate', async () => {
		const { ctx } = createMockContext({
			params: { returnAll: true },
			http: (o) => {
				const p = (o.qs as { pagina: number }).pagina;
				return p === 1
					? pageBody([rawTender('a'), rawTender('b'), rawTender('')], { paginasRestantes: 1 })
					: pageBody([rawTender('b'), rawTender('c'), rawTender('')], { paginasRestantes: 0 });
			},
		});
		expect(ids(await listWithOpenProposals(ctx, 0, OPTS))).toEqual(['a', 'b', '', 'c', '']);
	});

	it('rejects invalid UF', async () => {
		const { ctx, httpRequest } = createMockContext({ params: { stateUf: 'ZZ' } });
		await expect(listWithOpenProposals(ctx, 0, OPTS)).rejects.toThrow(/Invalid state \(UF\) "ZZ"/);
		expect(httpRequest).not.toHaveBeenCalled();
	});

	it('defaults options (now) when omitted', async () => {
		const { ctx } = createMockContext({
			params: {},
			http: () => pageBody([rawTender('x')], { paginasRestantes: 0 }),
		});
		const [row] = await listWithOpenProposals(ctx, 0, {
			request: OPTS.request,
			pageDelayMs: 0,
			now: undefined,
		});
		expect(row._extractedAt).toEqual(expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/));
	});

	it('throttles between pages through the injected sleep', async () => {
		const { ctx } = createMockContext({
			params: { returnAll: true },
			http: (o) => {
				const p = (o.qs as { pagina: number }).pagina;
				return pageBody([rawTender(`p${p}`)], { paginasRestantes: p < 3 ? 1 : 0 });
			},
		});
		await listWithOpenProposals(ctx, 0, { ...OPTS, pageDelayMs: 40 });
		expect(sleep.mock.calls.map((c) => c[0])).toEqual([40, 40]);
	});

	it('uses PAGE_DELAY_MS by default', async () => {
		const { ctx } = createMockContext({
			params: { returnAll: true },
			http: (o) => {
				const p = (o.qs as { pagina: number }).pagina;
				return pageBody([rawTender(`p${p}`)], { paginasRestantes: p < 2 ? 1 : 0 });
			},
		});
		await listWithOpenProposals(ctx, 0, { now: NOW, request: OPTS.request });
		expect(sleep.mock.calls.map((c) => c[0])).toEqual([PAGE_DELAY_MS]);
	});

	it('fails with ValidationError when the page safety limit is exceeded', async () => {
		const { ctx, httpRequest } = createMockContext({
			params: { returnAll: true },
			http: (o) => {
				const p = (o.qs as { pagina: number }).pagina;
				return pageBody([rawTender(`p${p}`)], { paginasRestantes: 1 });
			},
		});
		await expect(listWithOpenProposals(ctx, 0, OPTS)).rejects.toThrow(
			/Reached the safety limit of 1000 pages/,
		);
		expect(httpRequest).toHaveBeenCalledTimes(1000);
	});
});

describe('getById', () => {
	const params = { procuringEntityCNPJ: '11.222.333/0001-81', year: 2025, sequenceNumber: 7 };

	it('requests the detail endpoint with a normalised CNPJ and transforms the result', async () => {
		const { ctx, httpRequest } = createMockContext({
			params,
			http: () =>
				fullResponse({
					numeroControlePNCP: '11222333000181-1-000007/2025',
					objetoContratacao: 'Detalhe',
					valorEstimadoTotal: 99,
				}),
		});
		const out = await getById(ctx, 0, OPTS);
		expect(httpRequest.mock.calls[0][0].url).toMatch(
			/\/v1\/orgaos\/11222333000181\/compras\/2025\/7$/,
		);
		expect(out).toHaveLength(1);
		expect(out[0]).toMatchObject({
			tenderObject: 'Detalhe',
			estimatedTotalValue: 99,
			_extractedAt: NOW.toISOString(),
		});
	});

	it.each([
		['204', fullResponse(undefined, 204)],
		['empty object', fullResponse({})],
	])('throws NodeOperationError when not found (%s)', async (_n, response) => {
		const { ctx } = createMockContext({ params, http: () => response });
		const p = getById(ctx, 3, OPTS);
		await expect(p).rejects.toThrow(NodeOperationError);
		await expect(p).rejects.toThrow('Tender not found with the provided parameters');
	});

	it('surfaces a 404 from the API as an API error', async () => {
		const { ctx } = createMockContext({ params, http: () => Promise.reject(httpError(404)) });
		await expect(getById(ctx, 0, OPTS)).rejects.toThrow(/NOT_FOUND/);
	});

	it.each([
		['invalid CNPJ', { procuringEntityCNPJ: '123' }, /Invalid CNPJ/],
		['CNPJ with wrong DV', { procuringEntityCNPJ: '11222333000182' }, /Invalid CNPJ/],
		['bad year', { year: 'abc' }, /Year must be a positive integer/],
		['zero sequence', { sequenceNumber: 0 }, /Sequence number must be a positive integer/],
	])('validation: %s', async (_n, override, message) => {
		const { ctx, httpRequest } = createMockContext({ params: { ...params, ...override } });
		await expect(getById(ctx, 0, OPTS)).rejects.toThrow(ValidationError);
		await expect(getById(ctx, 0, OPTS)).rejects.toThrow(message);
		expect(httpRequest).not.toHaveBeenCalled();
	});

	it('accepts numeric strings for year and sequence', async () => {
		const { ctx, httpRequest } = createMockContext({
			params: { ...params, year: '2024', sequenceNumber: '12' },
			http: () => fullResponse({ numeroControlePNCP: 'x' }),
		});
		await getById(ctx, 0, OPTS);
		expect(httpRequest.mock.calls[0][0].url).toMatch(/compras\/2024\/12$/);
	});
});

describe('de-duplication across modalities', () => {
	it('keeps the first occurrence and counts only unique tenders toward the limit', async () => {
		const { ctx } = createMockContext({
			params: {
				startDate: '2025-05-01',
				endDate: '2025-05-31',
				modality: [4, 5],
				limit: 3,
			},
			http: (o) => {
				const m = (o.qs as { codigoModalidadeContratacao: number }).codigoModalidadeContratacao;
				return pageBody(
					m === 4
						? [rawTender('a'), rawTender('b')]
						: [rawTender('b'), rawTender('c'), rawTender('d')],
					{ paginasRestantes: 0 },
				);
			},
		});
		expect(ids(await listByPublicationDate(ctx, 0, OPTS))).toEqual(['a', 'b', 'c']);
	});
});

describe('searchByKeyword', () => {
	const base = {
		startDate: '2025-05-01',
		endDate: '2025-05-31',
		modality: [4],
		keywords: 'reforma, ponte',
	};

	it('fetches pages until the FILTERED limit is reached', async () => {
		const { ctx, calls } = createMockContext({
			params: { ...base, limit: 3 },
			http: (o) => {
				const p = (o.qs as { pagina: number }).pagina;
				return pageBody(
					[
						rawTender(`p${p}-match`, { objetoCompra: 'REFORMA do prédio' }),
						rawTender(`p${p}-miss`, { objetoCompra: 'Aquisição de canetas' }),
						rawTender(`p${p}-pt`, { objetoCompra: 'Nova Ponte' }),
					],
					{ paginasRestantes: 9 },
				);
			},
		});
		expect(ids(await searchByKeyword(ctx, 0, OPTS))).toEqual(['p1-match', 'p1-pt', 'p2-match']);
		expect(calls().map((q) => q.pagina)).toEqual([1, 2]);
	});

	it('matches accent-insensitively and across modalities', async () => {
		const { ctx } = createMockContext({
			params: { ...base, modality: [4, 5], keywords: 'construcao', returnAll: true },
			http: (o) => {
				const m = (o.qs as { codigoModalidadeContratacao: number }).codigoModalidadeContratacao;
				return pageBody(
					[
						rawTender(`${m}-yes`, { objetoCompra: 'Construção de escola' }),
						rawTender(`${m}-no`, { objetoCompra: 'Café' }),
					],
					{ paginasRestantes: 0 },
				);
			},
		});
		expect(ids(await searchByKeyword(ctx, 0, OPTS))).toEqual(['4-yes', '5-yes']);
	});

	it('returns [] when nothing matches and pagination ends', async () => {
		const { ctx, httpRequest } = createMockContext({
			params: { ...base, limit: 5 },
			http: () => pageBody([rawTender('a', { objetoCompra: 'Café' })], { paginasRestantes: 0 }),
		});
		expect(await searchByKeyword(ctx, 0, OPTS)).toEqual([]);
		expect(httpRequest).toHaveBeenCalledTimes(1);
	});

	it.each([[''], [' , '], [undefined]])('requires keywords (%p)', async (keywords) => {
		const { ctx, httpRequest } = createMockContext({ params: { ...base, keywords } });
		await expect(searchByKeyword(ctx, 0, OPTS)).rejects.toThrow('Keywords are required for search');
		expect(httpRequest).not.toHaveBeenCalled();
	});
});
