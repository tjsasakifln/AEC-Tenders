import { NodeOperationError } from 'n8n-workflow';

import { PAGE_DELAY_MS } from '../nodes/AecTenders/constants';
import { AecTenders } from '../nodes/AecTenders/AecTenders.node';
import {
	createMockContext,
	fullResponse,
	httpError,
	pageBody,
	rawTender,
} from './helpers/mockContext';

const node = new AecTenders();
const run = (ctx: ReturnType<typeof createMockContext>['ctx']) => node.execute.call(ctx);

const listParams = {
	resource: 'tender',
	operation: 'listByPublicationDate',
	startDate: '2025-05-01',
	endDate: '2025-05-31',
	modality: [4],
	limit: 10,
};

describe('AecTenders.execute', () => {
	it('returns one output per tender with pairedItem pointing at its input', async () => {
		const { ctx } = createMockContext({
			params: [listParams, { ...listParams, modality: [5] }],
			http: (o) => {
				const m = (o.qs as { codigoModalidadeContratacao: number }).codigoModalidadeContratacao;
				return pageBody([rawTender(`${m}a`), rawTender(`${m}b`)], { paginasRestantes: 0 });
			},
		});
		const [out] = await run(ctx);
		expect(out.map((i) => [i.json.pncpId, i.pairedItem])).toEqual([
			['4a', { item: 0 }],
			['4b', { item: 0 }],
			['5a', { item: 1 }],
			['5b', { item: 1 }],
		]);
	});

	it('returns an empty output for an item with no results', async () => {
		const { ctx } = createMockContext({
			params: listParams,
			http: () => fullResponse(undefined, 204),
		});
		await expect(run(ctx)).resolves.toEqual([[]]);
	});

	it('runs getById through the registry', async () => {
		const { ctx } = createMockContext({
			params: {
				resource: 'tender',
				operation: 'getById',
				procuringEntityCNPJ: '11222333000181',
				year: 2025,
				sequenceNumber: 1,
			},
			http: () => fullResponse({ numeroControlePNCP: 'abc', objetoContratacao: 'X' }),
		});
		const [out] = await run(ctx);
		expect(out).toHaveLength(1);
		expect(out[0].json.pncpId).toBe('abc');
	});

	it('throws NodeOperationError for an unsupported resource, with itemIndex', async () => {
		const { ctx, httpRequest } = createMockContext({
			params: [listParams, { ...listParams, resource: 'contract' }],
			http: () => pageBody([]),
		});
		const p = run(ctx);
		await expect(p).rejects.toThrow(NodeOperationError);
		await expect(p).rejects.toThrow('Resource "contract" is not supported');
		await expect(p).rejects.toMatchObject({ context: { itemIndex: 1 } });
		expect(httpRequest).toHaveBeenCalledTimes(1); // only item 0 ran; item 1 was rejected
	});

	it('throws NodeOperationError for an unknown operation', async () => {
		const { ctx } = createMockContext({ params: { ...listParams, operation: 'nope' } });
		await expect(run(ctx)).rejects.toThrow('Operation "nope" is not supported');
		await expect(run(ctx)).rejects.toBeInstanceOf(NodeOperationError);
	});

	it('does not resolve prototype properties as operations (e.g. "toString")', async () => {
		const { ctx } = createMockContext({ params: { ...listParams, operation: 'toString' } });
		await expect(run(ctx)).rejects.toThrow('Operation "toString" is not supported');
	});

	it('converts ValidationError to NodeOperationError carrying the message and itemIndex', async () => {
		const { ctx, httpRequest } = createMockContext({
			params: { ...listParams, startDate: 'garbage' },
		});
		const p = run(ctx);
		await expect(p).rejects.toThrow(NodeOperationError);
		await expect(p).rejects.toThrow('Start date is invalid. Use a valid date such as 2025-01-31');
		await expect(p).rejects.toMatchObject({ context: { itemIndex: 0 } });
		expect(httpRequest).not.toHaveBeenCalled();
	});

	it('lets API errors through unchanged', async () => {
		const { ctx } = createMockContext({
			params: listParams,
			http: () => Promise.reject(httpError(403)),
		});
		await expect(run(ctx)).rejects.toThrow(/FORBIDDEN/);
	});

	it('converts the pagination safety-limit ValidationError into NodeOperationError', async () => {
		const { ctx } = createMockContext({
			params: { ...listParams, returnAll: true },
			http: (o) => {
				const p = (o.qs as { pagina: number }).pagina;
				return pageBody([rawTender(`p${p}`)], { paginasRestantes: 1 });
			},
		});
		jest.useFakeTimers();
		try {
			const p = node.execute.call(ctx);
			const assertion = expect(p).rejects.toThrow(NodeOperationError);
			await jest.advanceTimersByTimeAsync(PAGE_DELAY_MS * 1000);
			await assertion;
			await expect(p).rejects.toThrow(/Reached the safety limit of 1000 pages/);
		} finally {
			jest.useRealTimers();
		}
	});

	describe('continueOnFail', () => {
		it('emits an error item paired with the failing input and continues with the next', async () => {
			const { ctx } = createMockContext({
				continueOnFail: true,
				params: [{ ...listParams, startDate: 'bad' }, { ...listParams, resource: 'x' }, listParams],
				http: () => pageBody([rawTender('ok')], { paginasRestantes: 0 }),
			});
			const [out] = await run(ctx);
			expect(out).toEqual([
				{
					json: { error: expect.stringContaining('Start date is invalid') },
					pairedItem: { item: 0 },
				},
				{ json: { error: 'Resource "x" is not supported' }, pairedItem: { item: 1 } },
				{ json: expect.objectContaining({ pncpId: 'ok' }), pairedItem: { item: 2 } },
			]);
		});

		it('captures API errors too', async () => {
			const { ctx } = createMockContext({
				continueOnFail: true,
				params: listParams,
				http: () => Promise.reject(httpError(401)),
			});
			const [out] = await run(ctx);
			expect(out).toHaveLength(1);
			expect(out[0].json.error).toContain('UNAUTHORIZED');
		});
	});
});
