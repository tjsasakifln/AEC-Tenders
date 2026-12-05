import type { IDataObject } from 'n8n-workflow';

import { PNCP_PORTAL_URL, PNCP_UTC_OFFSET } from './constants';
import { isRealDate } from './validation';
import type {
	NormalizedTender,
	RawTender,
	TenderCategory,
	TenderOutput,
	UrgencyLevel,
} from './types';

const DAY_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Low-level helpers
// ---------------------------------------------------------------------------

function asObject(value: unknown): IDataObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
		? (value as IDataObject)
		: {};
}

/** Primitive to trimmed string; objects/arrays/null become ''. */
function str(value: unknown): string {
	if (typeof value === 'string') return value.trim();
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	return '';
}

function firstString(...values: unknown[]): string {
	for (const v of values) {
		const s = str(v);
		if (s !== '') return s;
	}
	return '';
}

function num(value: unknown): number {
	const n = typeof value === 'string' ? Number(value.trim()) : Number(value);
	return typeof value === 'object' || !Number.isFinite(n) ? 0 : n;
}

function firstNumber(...values: unknown[]): number {
	for (const v of values) {
		const n = num(v);
		if (n !== 0) return n;
	}
	return 0;
}

/** Lowercases and strips diacritics (NFD) so "Construção" matches "construcao". */
export function normalizeText(text: string): string {
	return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/**
 * Parses a PNCP timestamp. Values without a zone designator (the norm in PNCP)
 * are interpreted as Brasília time (UTC-3), so results do not depend on the
 * machine timezone. Returns `undefined` for empty or invalid input.
 */
export function parsePncpDate(value: string): Date | undefined {
	const text = value.trim();
	if (text === '') return undefined;
	const ymd = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
	if (ymd && !isRealDate(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]))) return undefined;
	let iso = text.includes(' ') && !text.includes('T') ? text.replace(' ', 'T') : text;
	if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) iso += 'T00:00:00';
	if (/T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(iso)) iso += PNCP_UTC_OFFSET;
	const d = new Date(iso);
	return Number.isNaN(d.getTime()) ? undefined : d;
}

// ---------------------------------------------------------------------------
// Normalisation
// ---------------------------------------------------------------------------

/**
 * Unifies PNCP field-name variants (list endpoints vs. detail endpoint) into a
 * single shape: objetoCompra/objetoContratacao, valorTotalEstimado/valorEstimadoTotal,
 * modalidadeNome/modalidadeContratacao, situacaoCompraNome/situacaoContratacao,
 * dataPublicacaoPncp/dataPublicacaoTURE.
 */
export function normalizeTender(raw: RawTender): NormalizedTender {
	const entity = asObject(raw.orgaoEntidade);
	return {
		pncpId: str(raw.numeroControlePNCP),
		entityName: firstString(raw.razaoSocial, entity.razaoSocial),
		entityCnpj: str(entity.cnpj),
		object: firstString(raw.objetoContratacao, raw.objetoCompra),
		modality: firstString(raw.modalidadeContratacao, raw.modalidadeNome),
		situation: firstString(raw.situacaoContratacao, raw.situacaoCompraNome),
		publicationDate: firstString(raw.dataPublicacaoTURE, raw.dataPublicacaoPncp),
		proposalOpeningDate: str(raw.dataAberturaProposta),
		proposalClosingDate: str(raw.dataEncerramentoProposta),
		estimatedValue: firstNumber(raw.valorEstimadoTotal, raw.valorTotalEstimado),
	};
}

// ---------------------------------------------------------------------------
// Scoring (all pure)
// ---------------------------------------------------------------------------

const CATEGORY_RULES: ReadonlyArray<[TenderCategory, readonly string[]]> = [
	['infrastructure', ['ponte', 'viaduto', 'tunel', 'rodovia', 'estrada', 'infraestrutura']],
	['architecture', ['projeto', 'arquitetonico', 'arquitetura', 'urbanismo', 'paisagismo']],
	['engineering', ['engenharia', 'estrutural', 'geotecnica', 'hidraulica', 'eletrica', 'mecanica']],
	['construction', ['construcao', 'obra', 'edificacao', 'fundacao', 'estrutura']],
	['renovation', ['reforma', 'modernizacao', 'restauracao', 'manutencao', 'recuperacao']],
	[
		'environmental',
		['ambiental', 'sustentavel', 'verde', 'energia renovavel', 'eficiencia energetica'],
	],
];

/** Categorises a tender object description (accent/case insensitive). */
export function categorizeTender(tenderObject: string): TenderCategory {
	const text = normalizeText(tenderObject);
	for (const [category, keywords] of CATEGORY_RULES) {
		if (keywords.some((k) => text.includes(k))) return category;
	}
	return 'general';
}

function daysBetween(from: Date, to: Date): number {
	return (to.getTime() - from.getTime()) / DAY_MS;
}

/** Deadline for proposals: closing date when present, otherwise the opening date. */
function proposalDeadline(t: NormalizedTender): Date | undefined {
	return parsePncpDate(t.proposalClosingDate) ?? parsePncpDate(t.proposalOpeningDate);
}

/**
 * Risk score 0-100: value (40), complexity keywords (30), short preparation
 * window (20), modality (10). Higher means more complex/risky.
 */
export function calculateRiskScore(tender: NormalizedTender): number {
	let score = 0;

	const value = tender.estimatedValue;
	if (value > 50_000_000) score += 40;
	else if (value > 10_000_000) score += 30;
	else if (value > 1_000_000) score += 20;
	else if (value > 100_000) score += 10;

	const obj = normalizeText(tender.object);
	if (['complexa', 'integrada', 'sistema'].some((k) => obj.includes(k))) score += 15;
	if (['inovacao', 'tecnologia', 'smart'].some((k) => obj.includes(k))) score += 10;
	if (['multipla', 'diversas', 'varias'].some((k) => obj.includes(k))) score += 5;

	const published = parsePncpDate(tender.publicationDate);
	const deadline = proposalDeadline(tender);
	if (published && deadline) {
		const days = daysBetween(published, deadline);
		if (days < 15) score += 20;
		else if (days < 30) score += 10;
	}

	const modality = normalizeText(tender.modality);
	if (modality.includes('concorrencia')) score += 10;
	else if (modality.includes('tomada de precos')) score += 5;

	return Math.min(100, Math.max(0, score));
}

/** Completeness score 0-100 over the seven key fields. */
export function assessDataQuality(tender: NormalizedTender): number {
	const fields: unknown[] = [
		tender.pncpId,
		tender.entityName,
		tender.object,
		tender.publicationDate,
		tender.proposalOpeningDate,
		tender.estimatedValue,
		tender.modality,
	];
	const present = fields.filter((v) => v !== '' && v !== 0 && v !== undefined).length;
	return Math.round((present / fields.length) * 100);
}

const CLOSED_SITUATIONS = ['revogad', 'anulad', 'cancelad', 'fracassad', 'deserta'];

/**
 * Urgency by days left until the proposal deadline:
 * `closed` (deadline passed or tender revoked/annulled/cancelled), `critical`
 * (<= 7 days), `high` (<= 15), `medium` (<= 30, or no usable date), `low`.
 */
export function calculateUrgencyLevel(
	tender: NormalizedTender,
	now: Date = new Date(),
): UrgencyLevel {
	const situation = normalizeText(tender.situation);
	if (CLOSED_SITUATIONS.some((s) => situation.includes(s))) return 'closed';

	const deadline = proposalDeadline(tender);
	if (!deadline) return 'medium';

	const days = daysBetween(now, deadline);
	if (days < 0) return 'closed';
	if (days <= 7) return 'critical';
	if (days <= 15) return 'high';
	if (days <= 30) return 'medium';
	return 'low';
}

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

/**
 * Builds the public PNCP portal URL; empty string when it cannot be derived.
 *
 * NOTE: the `/app/editais/{cnpj}/{ano}/{sequencial}` format has NOT been
 * verified against the live portal (it is a SPA), so treat the link as
 * best-effort. The sequence is used without leading zeros.
 */
export function buildPortalUrl(tender: RawTender): string {
	const cnpj = str(asObject(tender.orgaoEntidade).cnpj);
	const year = num(tender.anoCompra);
	const sequence = num(tender.sequencialCompra);
	if (cnpj && year && sequence) return `${PNCP_PORTAL_URL}/${cnpj}/${year}/${sequence}`;

	// Control number format: {cnpj}-{tipo}-{sequencial}/{ano}
	const match = /^(\w{14})-\d+-0*(\d+)\/(\d{4})$/.exec(str(tender.numeroControlePNCP));
	if (match) return `${PNCP_PORTAL_URL}/${match[1]}/${match[3]}/${match[2]}`;
	return '';
}

/**
 * Transforms a raw PNCP tender into the node's standardised output.
 * Pure: pass `now` to make `_extractedAt` and `_urgencyLevel` deterministic.
 */
export function transformTenderData(raw: RawTender, now: Date = new Date()): TenderOutput {
	const n = normalizeTender(raw);
	const unit = asObject(raw.unidadeOrgao);
	const legal = asObject(raw.amparoLegal);

	return {
		pncpId: n.pncpId,
		procuringEntityName: n.entityName,
		procuringEntityCNPJ: n.entityCnpj,
		tenderObject: n.object,
		tenderModality: n.modality,
		tenderSituation: n.situation,
		publicationDate: n.publicationDate,
		proposalOpeningDate: n.proposalOpeningDate,
		estimatedTotalValue: n.estimatedValue,

		municipalityCode: str(unit.codigoIbge),
		municipalityName: str(unit.municipioNome),
		stateCode: str(unit.ufSigla),
		stateName: str(unit.ufNome),
		unitName: str(unit.nomeUnidade),
		unitCode: str(unit.codigoUnidade),

		legalProcedure: str(legal.nome),
		legalDescription: str(legal.descricao),
		legalCode: str(legal.codigo),

		process: str(raw.processo),
		numeroCompra: str(raw.numeroCompra),
		anoCompra: num(raw.anoCompra),
		sequencialCompra: num(raw.sequencialCompra),

		linkSistemaOrigem: str(raw.linkSistemaOrigem),
		informacaoComplementar: str(raw.informacaoComplementar),
		dataEncerramentoProposta: n.proposalClosingDate,
		modoDisputaNome: str(raw.modoDisputaNome),
		tipoInstrumentoConvocatorioNome: str(raw.tipoInstrumentoConvocatorioNome),
		justificativaPresencial: str(raw.justificativaPresencial),
		linkProcessoEletronico: str(raw.linkProcessoEletronico),
		usuarioNome: str(raw.usuarioNome),

		currency: 'BRL',
		valorTotalHomologado: num(raw.valorTotalHomologado),
		srp: Boolean(raw.srp),

		dataInclusao: str(raw.dataInclusao),
		dataAtualizacao: str(raw.dataAtualizacao),
		dataAtualizacaoGlobal: str(raw.dataAtualizacaoGlobal),

		portalUrl: buildPortalUrl(raw),

		_extractedAt: now.toISOString(),
		_category: categorizeTender(n.object),
		_riskScore: calculateRiskScore(n),
		_dataQuality: assessDataQuality(n),
		_urgencyLevel: calculateUrgencyLevel(n, now),
	};
}

/**
 * True when ANY keyword appears (accent/case insensitive) in the tender
 * object or procuring entity name. (The modality is not searched: it is
 * always the one that was queried.)
 */
export function matchesKeywords(
	tender: Pick<TenderOutput, 'tenderObject' | 'procuringEntityName'>,
	keywords: readonly string[],
): boolean {
	const haystacks = [tender.tenderObject, tender.procuringEntityName].map(normalizeText);
	return keywords
		.map(normalizeText)
		.filter((k) => k !== '')
		.some((k) => haystacks.some((h) => h.includes(k)));
}
