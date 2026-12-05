export const PNCP_BASE_URL = 'https://pncp.gov.br/api/consulta';
export const PNCP_PORTAL_URL = 'https://pncp.gov.br/app/editais';

export const PAGE_SIZE = 50;
/** Safety net against endless pagination. */
export const MAX_PAGES = 1000;

export const DEFAULT_LIMIT = 50;
export const DEFAULT_PROPOSAL_DEADLINE_DAYS = 30;
/** Courtesy pause between consecutive page requests, to avoid hammering the public PNCP API. */
export const PAGE_DELAY_MS = 150;
export const REQUEST_TIMEOUT_MS = 30000;
export const MAX_RETRIES = 3;
export const BASE_RETRY_DELAY_MS = 1000;
export const MAX_RETRY_DELAY_MS = 60000;

/** Brazil (Brasília) is UTC-3 all year; PNCP timestamps have no zone designator. */
export const PNCP_UTC_OFFSET = '-03:00';

/** PNCP modalidade de contratação codes (Manual das APIs de Consulta do PNCP). */
export const MODALITIES: ReadonlyArray<{ code: number; name: string }> = [
	{ code: 1, name: 'Leilão - Eletrônico' },
	{ code: 2, name: 'Diálogo Competitivo' },
	{ code: 3, name: 'Concurso' },
	{ code: 4, name: 'Concorrência - Eletrônica' },
	{ code: 5, name: 'Concorrência - Presencial' },
	{ code: 6, name: 'Pregão - Eletrônico' },
	{ code: 7, name: 'Pregão - Presencial' },
	{ code: 8, name: 'Dispensa de Licitação' },
	{ code: 9, name: 'Inexigibilidade' },
	{ code: 10, name: 'Manifestação de Interesse' },
	{ code: 11, name: 'Pré-qualificação' },
	{ code: 12, name: 'Credenciamento' },
	{ code: 13, name: 'Leilão - Presencial' },
];

/** Concorrência (electronic and in person) and electronic Pregão: typical for AEC works and services. */
export const DEFAULT_MODALITIES: number[] = [4, 5, 6];

export const BRAZILIAN_UFS: ReadonlyArray<string> = [
	'AC',
	'AL',
	'AP',
	'AM',
	'BA',
	'CE',
	'DF',
	'ES',
	'GO',
	'MA',
	'MT',
	'MS',
	'MG',
	'PA',
	'PB',
	'PR',
	'PE',
	'PI',
	'RJ',
	'RN',
	'RS',
	'RO',
	'RR',
	'SC',
	'SP',
	'SE',
	'TO',
];

export interface PncpErrorPattern {
	code: string;
	message: string;
	details: string;
	retryable: boolean;
}

/** Known PNCP API error responses, keyed by HTTP status. */
export const PNCP_ERROR_PATTERNS: Readonly<Record<number, PncpErrorPattern>> = {
	400: {
		code: 'INVALID_REQUEST',
		message: 'Invalid or malformed query parameters',
		details: 'Check the date, CNPJ and other required fields.',
		retryable: false,
	},
	401: {
		code: 'UNAUTHORIZED',
		message: 'Unauthorized access to the PNCP API',
		details: 'Credentials were missing or invalid.',
		retryable: false,
	},
	403: {
		code: 'FORBIDDEN',
		message: 'Access to the requested data was denied',
		details: 'You do not have permission to access this data.',
		retryable: false,
	},
	404: {
		code: 'NOT_FOUND',
		message: 'Tender or endpoint not found',
		details: 'Check that the CNPJ, year and sequence number are correct.',
		retryable: false,
	},
	422: {
		code: 'UNPROCESSABLE_ENTITY',
		message: 'The request could not be processed',
		details: 'Invalid date format or inconsistent parameters.',
		retryable: false,
	},
	429: {
		code: 'RATE_LIMIT_EXCEEDED',
		message: 'Rate limit exceeded',
		details: 'Too many requests to the PNCP API. Wait before sending new requests.',
		retryable: true,
	},
	500: {
		code: 'INTERNAL_SERVER_ERROR',
		message: 'PNCP internal server error',
		details: 'Temporary problem on the government servers.',
		retryable: true,
	},
	502: {
		code: 'BAD_GATEWAY',
		message: 'Bad gateway while accessing the PNCP API',
		details: 'Connectivity problem with the government servers.',
		retryable: true,
	},
	503: {
		code: 'SERVICE_UNAVAILABLE',
		message: 'PNCP service temporarily unavailable',
		details: 'The API is under maintenance or overloaded.',
		retryable: true,
	},
	504: {
		code: 'GATEWAY_TIMEOUT',
		message: 'Timeout while connecting to the PNCP API',
		details: 'The request took too long to be processed.',
		retryable: true,
	},
};

/** Network error codes worth retrying. ENOTFOUND/ECONNREFUSED fail fast. */
export const RETRYABLE_NETWORK_CODES: ReadonlyArray<string> = [
	'ETIMEDOUT',
	'ECONNRESET',
	'ECONNABORTED',
	'EAI_AGAIN',
	'ESOCKETTIMEDOUT',
];
export const FATAL_NETWORK_CODES: ReadonlyArray<string> = ['ENOTFOUND', 'ECONNREFUSED'];
