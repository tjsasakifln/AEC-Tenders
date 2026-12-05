import { NodeApiError } from 'n8n-workflow';
import type { IDataObject, IHttpRequestOptions, INode, JsonObject } from 'n8n-workflow';

import { version as PACKAGE_VERSION } from '../../package.json';
import {
	BASE_RETRY_DELAY_MS,
	FATAL_NETWORK_CODES,
	MAX_RETRIES,
	MAX_RETRY_DELAY_MS,
	PNCP_BASE_URL,
	PNCP_ERROR_PATTERNS,
	REQUEST_TIMEOUT_MS,
	RETRYABLE_NETWORK_CODES,
} from './constants';
import { defaultSleep } from './pagination';

export const USER_AGENT = `n8n-nodes-pncp-aec/${PACKAGE_VERSION}`;

/** Minimal slice of IExecuteFunctions needed by the client (easy to mock). */
export interface PncpHttpContext {
	getNode(): INode;
	helpers: {
		httpRequest(options: IHttpRequestOptions): Promise<unknown>;
	};
}

export interface RequestOptions {
	maxRetries?: number;
	baseDelayMs?: number;
	maxDelayMs?: number;
	/** Injectable for tests. Default: setTimeout based. */
	sleep?: (ms: number) => Promise<void>;
	/** Injectable for tests. Default: Math.random. Used for jitter. */
	random?: () => number;
	/** Injectable for tests. Default: Date.now. Used for Retry-After dates. */
	now?: () => number;
}

interface ErrorInfo {
	status: number;
	code: string;
	message: string;
	retryAfterHeader: unknown;
	/** Message sent by PNCP in the response body, truncated. */
	bodyMessage: string;
}

function prop(obj: unknown, key: string): unknown {
	return typeof obj === 'object' && obj !== null
		? (obj as Record<string, unknown>)[key]
		: undefined;
}

function toStatus(value: unknown): number {
	const n = typeof value === 'string' ? Number(value) : value;
	return typeof n === 'number' && Number.isFinite(n) ? n : 0;
}

const BODY_MESSAGE_MAX = 300;

function extractBodyMessage(response: unknown): string {
	const data = prop(response, 'data') ?? prop(response, 'body');
	const raw = typeof data === 'string' ? data : prop(data, 'message');
	if (typeof raw !== 'string') return '';
	const text = raw.trim();
	return text.length > BODY_MESSAGE_MAX ? `${text.slice(0, BODY_MESSAGE_MAX)}...` : text;
}

function describeError(error: unknown): ErrorInfo {
	const response = prop(error, 'response');
	const headers = prop(response, 'headers');
	const retryAfterHeader =
		prop(headers, 'retry-after') ?? prop(headers, 'Retry-After') ?? prop(error, 'retryAfter');
	const rawMessage = prop(error, 'message');
	const rawCode = prop(error, 'code');
	return {
		status:
			toStatus(prop(response, 'status')) ||
			toStatus(prop(error, 'statusCode')) ||
			toStatus(prop(error, 'httpCode')),
		code: typeof rawCode === 'string' ? rawCode : '',
		message: typeof rawMessage === 'string' ? rawMessage : String(error),
		retryAfterHeader,
		bodyMessage: extractBodyMessage(response),
	};
}

/**
 * NodeApiError derives message/description from the raw error (axios config,
 * headers, response data) and remaps well-known network codes (ENOTFOUND,
 * ETIMEDOUT, ...) to generic texts. Passing only a sanitised object keeps our
 * friendly message and avoids leaking request config/headers into the output.
 */
function sanitized(info: ErrorInfo): JsonObject {
	return { message: info.message };
}

/**
 * Parses a Retry-After header (delta-seconds or HTTP date) into milliseconds.
 * Returns `undefined` when absent or unparsable.
 */
export function parseRetryAfter(value: unknown, nowMs: number = Date.now()): number | undefined {
	if (typeof value === 'number')
		return Number.isFinite(value) && value >= 0 ? value * 1000 : undefined;
	if (typeof value !== 'string' || value.trim() === '') return undefined;
	const text = value.trim();
	if (/^\d+(\.\d+)?$/.test(text)) return Number(text) * 1000;
	const date = Date.parse(text);
	return Number.isNaN(date) ? undefined : Math.max(0, date - nowMs);
}

function isTimeout(info: ErrorInfo): boolean {
	return RETRYABLE_NETWORK_CODES.includes(info.code) || /timeout|timed out/i.test(info.message);
}

function isRetryable(info: ErrorInfo): boolean {
	if (FATAL_NETWORK_CODES.includes(info.code)) return false;
	if (info.status) return PNCP_ERROR_PATTERNS[info.status]?.retryable ?? info.status >= 500;
	return isTimeout(info);
}

/** Exponential backoff with jitter (50%-100% of the nominal delay); Retry-After wins when larger. */
export function computeDelay(
	attempt: number,
	retryAfterMs: number | undefined,
	opts: Required<Pick<RequestOptions, 'baseDelayMs' | 'maxDelayMs' | 'random'>>,
): number {
	const backoff = opts.baseDelayMs * 2 ** attempt * (0.5 + opts.random() * 0.5);
	return Math.min(opts.maxDelayMs, Math.max(backoff, retryAfterMs ?? 0));
}

function mapError(
	ctx: PncpHttpContext,
	info: ErrorInfo,
	endpoint: string,
	requestId: string,
	nowMs: number,
): NodeApiError {
	const node = ctx.getNode();
	const pattern = PNCP_ERROR_PATTERNS[info.status];
	const server = info.bodyMessage ? `\n\nPNCP said: ${info.bodyMessage}` : '';
	const technical = `${server}\n\nTechnical details: ${info.message}\nRequest ID: ${requestId}\nEndpoint: ${endpoint}`;
	const httpCode = info.status ? String(info.status) : undefined;

	if (pattern) {
		let message = `PNCP API error (${pattern.code}): ${pattern.message}`;
		if (pattern.code === 'RATE_LIMIT_EXCEEDED') {
			const wait = parseRetryAfter(info.retryAfterHeader, nowMs);
			if (wait !== undefined) message += `. Try again in ${Math.ceil(wait / 1000)} seconds.`;
		}
		return new NodeApiError(node, sanitized(info), {
			message,
			description: `${pattern.details}${technical}`,
			httpCode,
		});
	}

	if (FATAL_NETWORK_CODES.includes(info.code)) {
		return new NodeApiError(node, sanitized(info), {
			message: 'Could not connect to the PNCP API',
			description: `Check your internet connection and try again. The service may be temporarily unavailable.${technical}`,
		});
	}

	if (isTimeout(info)) {
		return new NodeApiError(node, sanitized(info), {
			message: 'Timeout while querying the PNCP API',
			description: `The request took too long. Try a shorter date range or try again later.${technical}`,
		});
	}

	return new NodeApiError(node, sanitized(info), {
		message: `Unexpected PNCP API error: ${info.message}`,
		description: technical.trim(),
		httpCode,
	});
}

function parseBody(
	ctx: PncpHttpContext,
	response: unknown,
	endpoint: string,
): IDataObject | undefined {
	const status = toStatus(prop(response, 'statusCode'));
	// With returnFullResponse the payload is in `body`; tolerate a bare body too.
	const body = prop(response, 'body') !== undefined || status ? prop(response, 'body') : response;

	if (status === 204 || body === undefined || body === null || body === '') return undefined;
	if (typeof body === 'object' && !Array.isArray(body)) return body as IDataObject;

	throw new NodeApiError(
		ctx.getNode(),
		{ message: 'Unexpected response format from the PNCP API' },
		{
			message: 'Unexpected response format from the PNCP API',
			description: `Expected a JSON object from ${endpoint}.`,
		},
	);
}

/**
 * GET request against the PNCP consulta API.
 *
 * - Retries (iteratively) on 429/5xx and transient network errors with
 *   exponential backoff + jitter, honouring `Retry-After` (capped at `maxDelayMs`).
 * - Maps failures to NodeApiError with English messages.
 * - Returns `undefined` for empty bodies / HTTP 204.
 */
export async function pncpRequest(
	ctx: PncpHttpContext,
	endpoint: string,
	qs: IDataObject = {},
	options: RequestOptions = {},
): Promise<IDataObject | undefined> {
	const {
		maxRetries = MAX_RETRIES,
		baseDelayMs = BASE_RETRY_DELAY_MS,
		maxDelayMs = MAX_RETRY_DELAY_MS,
		sleep = defaultSleep,
		random = Math.random,
		now = Date.now,
	} = options;

	const requestId = `pncp-${now()}-${Math.floor(random() * 1e9).toString(36)}`;
	const requestOptions: IHttpRequestOptions = {
		method: 'GET',
		url: `${PNCP_BASE_URL}${endpoint}`,
		qs,
		headers: {
			Accept: 'application/json',
			'User-Agent': USER_AGENT,
			'X-Request-ID': requestId,
		},
		returnFullResponse: true,
		json: true,
		timeout: REQUEST_TIMEOUT_MS,
	};

	for (let attempt = 0; ; attempt++) {
		let response: unknown;
		try {
			response = await ctx.helpers.httpRequest(requestOptions);
		} catch (error) {
			const info = describeError(error);
			if (isRetryable(info) && attempt < maxRetries) {
				const retryAfter = parseRetryAfter(info.retryAfterHeader, now());
				await sleep(computeDelay(attempt, retryAfter, { baseDelayMs, maxDelayMs, random }));
				continue;
			}
			throw mapError(ctx, info, endpoint, requestId, now());
		}
		return parseBody(ctx, response, endpoint);
	}
}
