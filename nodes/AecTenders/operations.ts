import type { IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import {
	DEFAULT_LIMIT,
	DEFAULT_MODALITIES,
	DEFAULT_PROPOSAL_DEADLINE_DAYS,
	PAGE_SIZE,
} from './constants';
import { pncpRequest } from './client';
import type { RequestOptions } from './client';
import { paginate } from './pagination';
import type { Page } from './pagination';
import { matchesKeywords, transformTenderData } from './transform';
import type { TenderOutput } from './types';
import {
	formatDate,
	parseKeywords,
	parsePositiveInt,
	requireCnpj,
	validateDateRange,
	validateModalities,
	validateUf,
} from './validation';

export interface OperationOptions {
	/** Reference time for `_extractedAt`/urgency and "today". Default: new Date(). */
	now?: Date;
	/** Overrides for the HTTP client (retries, sleep, ...). */
	request?: RequestOptions;
	/** Pause between pages (throttle). Default PAGE_DELAY_MS; set 0 in tests. */
	pageDelayMs?: number;
}

export type OperationFn = (
	ctx: IExecuteFunctions,
	itemIndex: number,
	options?: OperationOptions,
) => Promise<IDataObject[]>;

const BRASILIA_OFFSET_MS = 3 * 60 * 60 * 1000;

/** Calendar date in Brasília time (plus `daysAhead` days), as PNCP's YYYYMMDD. */
export function todayInBrazil(now: Date, daysAhead = 0): string {
	const shifted = now.getTime() - BRASILIA_OFFSET_MS + daysAhead * 24 * 60 * 60 * 1000;
	return formatDate(new Date(shifted), 'Today');
}

function paginationOptions<T>(
	options: OperationOptions,
	limit: number,
	filter: (item: T) => boolean,
) {
	return { limit, filter, pageDelayMs: options.pageDelayMs, sleep: options.request?.sleep };
}

/** Filter that drops tenders already seen (same pncpId) and applies `extra`. */
function dedupeFilter(
	extra?: (tender: TenderOutput) => boolean,
): (tender: TenderOutput) => boolean {
	const seen = new Set<string>();
	return (tender) => {
		if (extra && !extra(tender)) return false;
		if (tender.pncpId === '') return true;
		if (seen.has(tender.pncpId)) return false;
		seen.add(tender.pncpId);
		return true;
	};
}

/** Reads `returnAll`/`limit`; the limit is Infinity when returning all. */
function readLimit(ctx: IExecuteFunctions, itemIndex: number): number {
	const returnAll = ctx.getNodeParameter('returnAll', itemIndex, false) as boolean;
	if (returnAll) return Infinity;
	return parsePositiveInt(ctx.getNodeParameter('limit', itemIndex, DEFAULT_LIMIT), 'Limit');
}

function paginationInfo(response: IDataObject): boolean | undefined {
	const remaining = response.paginasRestantes;
	if (typeof remaining === 'number') return remaining > 0;
	const total = response.totalPaginas;
	const current = response.numeroPagina;
	if (typeof total === 'number' && typeof current === 'number') return current < total;
	return undefined;
}

/** Fetches one PNCP page and transforms its tenders. */
async function fetchTenderPage(
	ctx: IExecuteFunctions,
	endpoint: string,
	qs: IDataObject,
	page: number,
	options: OperationOptions,
): Promise<Page<TenderOutput>> {
	const response = await pncpRequest(
		ctx,
		endpoint,
		{ ...qs, pagina: page, tamanhoPagina: PAGE_SIZE },
		options.request,
	);
	if (!response) return { items: [] };
	const data = Array.isArray(response.data) ? (response.data as IDataObject[]) : [];
	const now = options.now ?? new Date();
	return {
		items: data.map((tender) => transformTenderData(tender, now)),
		hasMore: paginationInfo(response),
	};
}

/**
 * Collects published tenders for each selected modality (the API requires one
 * modality per request) until `limit` filtered results are gathered.
 */
async function collectByPublication(
	ctx: IExecuteFunctions,
	itemIndex: number,
	limit: number,
	options: OperationOptions,
	filter?: (tender: TenderOutput) => boolean,
): Promise<TenderOutput[]> {
	const { start, end } = validateDateRange(
		ctx.getNodeParameter('startDate', itemIndex, ''),
		ctx.getNodeParameter('endDate', itemIndex, ''),
	);
	const modalities = validateModalities(
		ctx.getNodeParameter('modality', itemIndex, DEFAULT_MODALITIES),
	);

	const unique = dedupeFilter(filter);
	const results: TenderOutput[] = [];
	for (const modality of modalities) {
		const remaining = limit - results.length;
		if (remaining <= 0) break;
		const items = await paginate(
			(page) =>
				fetchTenderPage(
					ctx,
					'/v1/contratacoes/publicacao',
					{ dataInicial: start, dataFinal: end, codigoModalidadeContratacao: modality },
					page,
					options,
				),
			paginationOptions(options, remaining, unique),
		);
		results.push(...items);
	}
	return results;
}

export const listByPublicationDate: OperationFn = async (ctx, itemIndex, options = {}) => {
	const limit = readLimit(ctx, itemIndex);
	return collectByPublication(ctx, itemIndex, limit, options);
};

export const listWithOpenProposals: OperationFn = async (ctx, itemIndex, options = {}) => {
	const uf = validateUf(ctx.getNodeParameter('stateUf', itemIndex, ''));
	const limit = readLimit(ctx, itemIndex);
	const days = parsePositiveInt(
		ctx.getNodeParameter('proposalDeadlineDays', itemIndex, DEFAULT_PROPOSAL_DEADLINE_DAYS),
		'Proposal deadline (days)',
	);
	// On this endpoint `dataFinal` is the upper bound of the proposal deadline, not a publication date.
	const qs: IDataObject = { dataFinal: todayInBrazil(options.now ?? new Date(), days) };
	if (uf) qs.uf = uf;

	return paginate(
		(page) => fetchTenderPage(ctx, '/v1/contratacoes/proposta', qs, page, options),
		paginationOptions(options, limit, dedupeFilter()),
	);
};

export const getById: OperationFn = async (ctx, itemIndex, options = {}) => {
	const cnpj = requireCnpj(ctx.getNodeParameter('procuringEntityCNPJ', itemIndex, ''));
	const year = parsePositiveInt(ctx.getNodeParameter('year', itemIndex, 0), 'Year');
	const sequence = parsePositiveInt(
		ctx.getNodeParameter('sequenceNumber', itemIndex, 0),
		'Sequence number',
	);

	const response = await pncpRequest(
		ctx,
		`/v1/orgaos/${cnpj}/compras/${year}/${sequence}`,
		{},
		options.request,
	);
	if (!response || Object.keys(response).length === 0) {
		throw new NodeOperationError(ctx.getNode(), 'Tender not found with the provided parameters', {
			itemIndex,
		});
	}
	return [transformTenderData(response, options.now ?? new Date())];
};

export const searchByKeyword: OperationFn = async (ctx, itemIndex, options = {}) => {
	const keywords = parseKeywords(ctx.getNodeParameter('keywords', itemIndex, ''));
	const limit = readLimit(ctx, itemIndex);
	// The limit applies to the FILTERED results: pages are fetched until enough match.
	return collectByPublication(ctx, itemIndex, limit, options, (tender) =>
		matchesKeywords(tender, keywords),
	);
};

export const OPERATIONS: Readonly<Record<string, OperationFn>> = {
	listByPublicationDate,
	listWithOpenProposals,
	getById,
	searchByKeyword,
};
