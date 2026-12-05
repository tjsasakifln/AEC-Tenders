import { BRAZILIAN_UFS, MODALITIES } from './constants';

/** Thrown for invalid user input. The node converts it into a NodeOperationError. */
export class ValidationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ValidationError';
	}
}

const CNPJ_WEIGHTS = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

function cnpjCheckDigit(base: string): number {
	const offset = CNPJ_WEIGHTS.length - base.length;
	let sum = 0;
	for (let i = 0; i < base.length; i++) {
		// Numeric digits map to 0-9; the alphanumeric CNPJ maps 'A'..'Z' to 17..42 (charCode - 48).
		sum += (base.charCodeAt(i) - 48) * CNPJ_WEIGHTS[i + offset];
	}
	const rest = sum % 11;
	return rest < 2 ? 0 : 11 - rest;
}

/**
 * Normalises a CNPJ (accepts the usual mask `12.345.678/0001-90`) and returns
 * the 14-character form, or `undefined` when it is invalid (wrong length,
 * bad characters, repeated digits or wrong check digits).
 * The alphanumeric CNPJ format is supported as well.
 */
export function normalizeCnpj(input: unknown): string | undefined {
	if (typeof input !== 'string' && typeof input !== 'number') return undefined;
	// A numeric CNPJ loses its leading zeros when stored as a number.
	const raw = typeof input === 'number' ? String(input).padStart(14, '0') : input;
	const cleaned = raw
		.trim()
		.replace(/[.\-/\s]/g, '')
		.toUpperCase();
	if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(cleaned)) return undefined;
	if (/^(\d)\1{13}$/.test(cleaned)) return undefined;

	const base = cleaned.slice(0, 12);
	const d1 = cnpjCheckDigit(base);
	const d2 = cnpjCheckDigit(base + d1);
	return cleaned.endsWith(`${d1}${d2}`) ? cleaned : undefined;
}

export function isValidCnpj(input: unknown): boolean {
	return normalizeCnpj(input) !== undefined;
}

/** Returns the normalised CNPJ or throws a ValidationError. */
export function requireCnpj(input: unknown): string {
	const cnpj = normalizeCnpj(input);
	if (!cnpj) {
		throw new ValidationError(
			'Invalid CNPJ. It must have 14 characters with valid check digits (the mask 12.345.678/0001-90 is accepted)',
		);
	}
	return cnpj;
}

function pad(n: number, width: number): string {
	return String(n).padStart(width, '0');
}

export function isRealDate(year: number, month: number, day: number): boolean {
	if (year < 1 || month < 1 || month > 12 || day < 1) return false;
	const d = new Date(Date.UTC(year, month - 1, day));
	return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/**
 * Converts a user/n8n date into the PNCP `YYYYMMDD` format, or returns
 * `undefined` when it is invalid.
 *
 * - ISO strings (`2025-01-31`, `2025-01-31T00:00:00`, `2025-01-31T00:00:00.000Z`,
 *   with or without offset) keep their calendar date as written, so the result
 *   never shifts with the server timezone.
 * - `YYYYMMDD` strings pass through (validated).
 * - Date objects and epoch numbers use their UTC calendar date.
 */
export function tryFormatDate(value: unknown): string | undefined {
	if (value instanceof Date || typeof value === 'number') {
		const d = new Date(value);
		if (Number.isNaN(d.getTime())) return undefined;
		return `${pad(d.getUTCFullYear(), 4)}${pad(d.getUTCMonth() + 1, 2)}${pad(d.getUTCDate(), 2)}`;
	}
	if (typeof value !== 'string') return undefined;
	const text = value.trim();

	const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(text);
	const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(text);
	const match = iso ?? compact;
	if (match) {
		const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
		if (!isRealDate(year, month, day)) return undefined;
		if (iso && /[T ]/.test(text) && Number.isNaN(Date.parse(text.replace(' ', 'T')))) {
			return undefined;
		}
		return `${match[1]}${match[2]}${match[3]}`;
	}

	// Anything else is rejected: non-ISO text would depend on the server timezone/locale.
	return undefined;
}

/** Like tryFormatDate but throws a ValidationError mentioning `label`. */
export function formatDate(value: unknown, label = 'Date'): string {
	const formatted = tryFormatDate(value);
	if (!formatted) {
		throw new ValidationError(`${label} is invalid. Use a valid date such as 2025-01-31`);
	}
	return formatted;
}

/** Validates both dates and that start <= end. Returns PNCP formatted dates. */
export function validateDateRange(
	startDate: unknown,
	endDate: unknown,
): { start: string; end: string } {
	const start = formatDate(startDate, 'Start date');
	const end = formatDate(endDate, 'End date');
	if (start > end) {
		throw new ValidationError('Start date must be on or before end date');
	}
	return { start, end };
}

/** Validates an optional Brazilian state code. Empty input returns `undefined`. */
export function validateUf(value: unknown): string | undefined {
	if (value === undefined || value === null) return undefined;
	if (typeof value !== 'string') throw new ValidationError('State (UF) must be text such as SP');
	const uf = value.trim().toUpperCase();
	if (uf === '') return undefined;
	if (!BRAZILIAN_UFS.includes(uf)) {
		throw new ValidationError(
			`Invalid state (UF) "${value.trim()}". Use a two-letter code such as SP`,
		);
	}
	return uf;
}

export function parsePositiveInt(value: unknown, label: string): number {
	const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
	if (typeof n !== 'number' || !Number.isInteger(n) || n <= 0) {
		throw new ValidationError(`${label} must be a positive integer`);
	}
	return n;
}

export function validateModalities(value: unknown): number[] {
	const list = Array.isArray(value) ? value : [value];
	const codes = list.map((v) => Number(v));
	if (codes.length === 0 || codes.some((c) => Number.isNaN(c))) {
		throw new ValidationError('Select at least one modality');
	}
	const known = MODALITIES.map((m) => m.code);
	const unknown = codes.filter((c) => !known.includes(c));
	if (unknown.length > 0) {
		throw new ValidationError(`Unknown modality code(s): ${unknown.join(', ')}`);
	}
	return Array.from(new Set(codes));
}

/** Splits a comma-separated keyword string; throws when no keyword is left. */
export function parseKeywords(value: unknown): string[] {
	if (typeof value !== 'string') throw new ValidationError('Keywords are required for search');
	const keywords = value
		.split(',')
		.map((k) => k.trim())
		.filter((k) => k !== '');
	if (keywords.length === 0) throw new ValidationError('Keywords are required for search');
	return keywords;
}
