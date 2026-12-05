import { NodeApiError } from 'n8n-workflow';

import { USER_AGENT, computeDelay, parseRetryAfter, pncpRequest } from '../nodes/AecTenders/client';
import type { RequestOptions } from '../nodes/AecTenders/client';
import { MAX_RETRIES, PNCP_BASE_URL, REQUEST_TIMEOUT_MS } from '../nodes/AecTenders/constants';
import { createMockContext, fullResponse, httpError, networkError } from './helpers/mockContext';

const NOW_MS = Date.UTC(2025, 5, 1, 12, 0, 0);

function setup(http: (n: number) => unknown, extra: RequestOptions = {}) {
	let n = 0;
	const { ctx, httpRequest } = createMockContext({ http: () => http(n++) });
	const sleep = jest.fn(async (_ms: number) => undefined);
	const options: RequestOptions = { sleep, random: () => 1, now: () => NOW_MS, ...extra };
	const run = (endpoint = '/x', qs = {}) => pncpRequest(ctx, endpoint, qs, options);
	return { ctx, httpRequest, sleep, run };
}

async function failure(promise: Promise<unknown>): Promise<NodeApiError> {
	try {
		await promise;
	} catch (e) {
		expect(e).toBeInstanceOf(NodeApiError);
		return e as NodeApiError;
	}
	throw new Error('expected rejection');
}

describe('parseRetryAfter', () => {
	it('parses delta-seconds (string, decimal and number)', () => {
		expect(parseRetryAfter('120')).toBe(120_000);
		expect(parseRetryAfter(' 2.5 ')).toBe(2500);
		expect(parseRetryAfter(3)).toBe(3000);
		expect(parseRetryAfter('0')).toBe(0);
	});

	it('parses HTTP dates relative to now', () => {
		const date = new Date(NOW_MS + 90_000).toUTCString();
		expect(parseRetryAfter(date, NOW_MS)).toBe(90_000);
	});

	it('clamps past dates to 0', () => {
		expect(parseRetryAfter(new Date(NOW_MS - 5000).toUTCString(), NOW_MS)).toBe(0);
	});

	it.each([undefined, null, '', '   ', 'soon', -1, Number.NaN, Infinity, {}, []])(
		'returns undefined for %p',
		(v) => {
			expect(parseRetryAfter(v, NOW_MS)).toBeUndefined();
		},
	);
});

describe('computeDelay', () => {
	const base = { baseDelayMs: 1000, maxDelayMs: 60_000 };

	it('grows exponentially with jitter between 50% and 100%', () => {
		expect(computeDelay(0, undefined, { ...base, random: () => 1 })).toBe(1000);
		expect(computeDelay(0, undefined, { ...base, random: () => 0 })).toBe(500);
		expect(computeDelay(1, undefined, { ...base, random: () => 1 })).toBe(2000);
		expect(computeDelay(3, undefined, { ...base, random: () => 0.5 })).toBe(6000);
	});

	it('prefers Retry-After when larger than backoff, backoff when larger', () => {
		expect(computeDelay(0, 5000, { ...base, random: () => 1 })).toBe(5000);
		expect(computeDelay(2, 100, { ...base, random: () => 1 })).toBe(4000);
	});

	it('caps at maxDelayMs, including huge Retry-After values', () => {
		expect(computeDelay(10, undefined, { ...base, random: () => 1 })).toBe(60_000);
		expect(computeDelay(0, 3_600_000, { ...base, random: () => 1 })).toBe(60_000);
	});
});

describe('pncpRequest', () => {
	it('returns the body and sends the expected request', async () => {
		const { run, httpRequest, sleep } = setup(() => fullResponse({ data: [1] }));
		await expect(run('/v1/foo', { a: 1 })).resolves.toEqual({ data: [1] });
		expect(sleep).not.toHaveBeenCalled();
		expect(httpRequest).toHaveBeenCalledTimes(1);
		const opts = httpRequest.mock.calls[0][0];
		expect(opts).toMatchObject({
			method: 'GET',
			url: `${PNCP_BASE_URL}/v1/foo`,
			qs: { a: 1 },
			returnFullResponse: true,
			json: true,
			timeout: REQUEST_TIMEOUT_MS,
		});
		expect(opts.headers['User-Agent']).toBe(USER_AGENT);
		expect(opts.headers.Accept).toBe('application/json');
		expect(opts.headers['X-Request-ID']).toMatch(/^pncp-1748779200000-[0-9a-z]+$/);
		expect(USER_AGENT).toMatch(/^n8n-nodes-pncp-aec\/\d+\.\d+\.\d+/);
	});

	it('accepts a bare body without full-response wrapper', async () => {
		const { run } = setup(() => ({ data: [] }));
		await expect(run()).resolves.toEqual({ data: [] });
	});

	it.each([
		['204 status', fullResponse(undefined, 204)],
		['empty string body', fullResponse('', 200)],
		['null body', fullResponse(null, 200)],
		['undefined response', undefined],
	])('returns undefined for %s', async (_name, response) => {
		const { run } = setup(() => response);
		await expect(run()).resolves.toBeUndefined();
	});

	it.each([
		['array body', fullResponse([1, 2])],
		['string body', fullResponse('<html>oops</html>')],
	])('throws a format error for %s', async (_name, response) => {
		const { run } = setup(() => response);
		const err = await failure(run('/v1/x'));
		expect(err.message).toBe('Unexpected response format from the PNCP API');
		expect(err.description).toContain('/v1/x');
	});

	describe('retries', () => {
		it('retries 429 honouring Retry-After (seconds)', async () => {
			const { run, sleep, httpRequest } = setup((n) =>
				n === 0
					? Promise.reject(httpError(429, { 'retry-after': '7' }))
					: fullResponse({ ok: true }),
			);
			await expect(run()).resolves.toEqual({ ok: true });
			expect(httpRequest).toHaveBeenCalledTimes(2);
			expect(sleep).toHaveBeenCalledTimes(1);
			expect(sleep).toHaveBeenCalledWith(7000);
		});

		it('honours Retry-After as HTTP date and the capitalised header name', async () => {
			const date = new Date(NOW_MS + 12_000).toUTCString();
			const { run, sleep } = setup((n) =>
				n === 0 ? Promise.reject(httpError(429, { 'Retry-After': date })) : fullResponse({}),
			);
			await run();
			expect(sleep).toHaveBeenCalledWith(12_000);
		});

		it('caps Retry-After at maxDelayMs', async () => {
			const { run, sleep } = setup(
				(n) =>
					n === 0 ? Promise.reject(httpError(429, { 'retry-after': '9999' })) : fullResponse({}),
				{ maxDelayMs: 5000 },
			);
			await run();
			expect(sleep).toHaveBeenCalledWith(5000);
		});

		it('uses exponential backoff on 5xx with fixed jitter', async () => {
			const { run, sleep, httpRequest } = setup((n) =>
				n < 3 ? Promise.reject(httpError(503)) : fullResponse({ ok: 1 }),
			);
			await expect(run()).resolves.toEqual({ ok: 1 });
			expect(httpRequest).toHaveBeenCalledTimes(4);
			expect(sleep.mock.calls.map((c) => c[0])).toEqual([1000, 2000, 4000]);
		});

		it('retries unknown 5xx statuses (e.g. 520) and reads status from statusCode/httpCode', async () => {
			const e1 = Object.assign(new Error('x'), { statusCode: 520 });
			const e2 = Object.assign(new Error('x'), { httpCode: '502' });
			const { run, httpRequest } = setup((n) =>
				n === 0 ? Promise.reject(e1) : n === 1 ? Promise.reject(e2) : fullResponse({}),
			);
			await run();
			expect(httpRequest).toHaveBeenCalledTimes(3);
		});

		it('exhausts retries and maps the last error (default MAX_RETRIES)', async () => {
			const { run, sleep, httpRequest } = setup(() => Promise.reject(httpError(503, {}, 'down')));
			const err = await failure(run('/v1/y'));
			expect(httpRequest).toHaveBeenCalledTimes(MAX_RETRIES + 1);
			expect(sleep).toHaveBeenCalledTimes(MAX_RETRIES);
			expect(err.message).toBe(
				'PNCP API error (SERVICE_UNAVAILABLE): PNCP service temporarily unavailable',
			);
			expect(err.httpCode).toBe('503');
			expect(err.description).toContain('Technical details: down');
			expect(err.description).toContain('Endpoint: /v1/y');
			expect(err.description).toMatch(/Request ID: pncp-/);
		});

		it('respects custom maxRetries (0 means no retry)', async () => {
			const { run, sleep, httpRequest } = setup(() => Promise.reject(httpError(500)), {
				maxRetries: 0,
			});
			await failure(run());
			expect(httpRequest).toHaveBeenCalledTimes(1);
			expect(sleep).not.toHaveBeenCalled();
		});

		it('429 after exhausting retries includes a wait hint from Retry-After', async () => {
			const { run } = setup(() => Promise.reject(httpError(429, { 'retry-after': '30' })), {
				maxRetries: 1,
			});
			const err = await failure(run());
			expect(err.message).toBe(
				'PNCP API error (RATE_LIMIT_EXCEEDED): Rate limit exceeded. Try again in 30 seconds.',
			);
		});

		it('429 without Retry-After has no hint', async () => {
			const { run } = setup(() => Promise.reject(httpError(429)), { maxRetries: 0 });
			const err = await failure(run());
			expect(err.message).toBe('PNCP API error (RATE_LIMIT_EXCEEDED): Rate limit exceeded');
		});

		it('rounds the 429 hint up to whole seconds', async () => {
			const { run } = setup(() => Promise.reject(httpError(429, { 'retry-after': '1.2' })), {
				maxRetries: 0,
			});
			expect((await failure(run())).message).toMatch(/Try again in 2 seconds\.$/);
		});

		it('retries timeouts (code and message based) then succeeds', async () => {
			const { run, httpRequest, sleep } = setup((n) =>
				n === 0
					? Promise.reject(networkError('ETIMEDOUT'))
					: n === 1
						? Promise.reject(new Error('timeout of 30000ms exceeded'))
						: n === 2
							? Promise.reject(networkError('ECONNRESET'))
							: fullResponse({ ok: true }),
			);
			await expect(run()).resolves.toEqual({ ok: true });
			expect(httpRequest).toHaveBeenCalledTimes(4);
			expect(sleep).toHaveBeenCalledTimes(3);
		});

		it('maps a persistent timeout to a timeout message', async () => {
			const { run } = setup(() => Promise.reject(networkError('ETIMEDOUT', 'timed out')), {
				maxRetries: 1,
			});
			const err = await failure(run());
			expect(err.message).toBe('Timeout while querying the PNCP API');
			expect(err.description).toContain('shorter date range');
		});

		it('maps a persistent message-only timeout to our timeout message', async () => {
			const { run } = setup(() => Promise.reject(new Error('timeout of 30000ms exceeded')), {
				maxRetries: 1,
			});
			const err = await failure(run());
			expect(err.message).toBe('Timeout while querying the PNCP API');
			expect(err.description).toContain('shorter date range');
		});
	});

	describe('no retry', () => {
		it.each(['ENOTFOUND', 'ECONNREFUSED'])(
			'%s fails fast with a connection message',
			async (code) => {
				const { run, sleep, httpRequest } = setup(() =>
					Promise.reject(networkError(code, `getaddrinfo ${code}`)),
				);
				const err = await failure(run());
				expect(httpRequest).toHaveBeenCalledTimes(1);
				expect(sleep).not.toHaveBeenCalled();
				expect(err.message).toBe('Could not connect to the PNCP API');
				expect(err.description).toContain('Check your internet connection');
				expect(err.description).toContain(`getaddrinfo ${code}`);
			},
		);

		it('fatal network code wins even if the message mentions a timeout', async () => {
			const { run, httpRequest } = setup(() =>
				Promise.reject(networkError('ENOTFOUND', 'timeout resolving')),
			);
			const err = await failure(run());
			expect(httpRequest).toHaveBeenCalledTimes(1);
			expect(err.message).toBe('Could not connect to the PNCP API');
		});

		it('maps a code-less fatal-looking failure through the generic path', async () => {
			const { run } = setup(() => Promise.reject(new Error('socket hang up')));
			expect((await failure(run())).message).toBe('Unexpected PNCP API error: socket hang up');
		});

		it.each([
			[400, 'INVALID_REQUEST'],
			[401, 'UNAUTHORIZED'],
			[403, 'FORBIDDEN'],
			[404, 'NOT_FOUND'],
			[422, 'UNPROCESSABLE_ENTITY'],
		])('%d is not retried and maps to %s', async (status, code) => {
			const { run, sleep, httpRequest } = setup(() => Promise.reject(httpError(status)));
			const err = await failure(run());
			expect(httpRequest).toHaveBeenCalledTimes(1);
			expect(sleep).not.toHaveBeenCalled();
			expect(err.message).toContain(`PNCP API error (${code})`);
			expect(err.httpCode).toBe(String(status));
		});

		describe('server message and sanitising', () => {
			const withData = (status: number, data: unknown, extra: Record<string, unknown> = {}) =>
				Object.assign(new Error('Request failed'), {
					response: { status, headers: {}, data, ...extra },
				});

			it('includes the PNCP body message in the description', async () => {
				const { run } = setup(() =>
					Promise.reject(withData(400, { message: '  dataInicial invalida ' })),
				);
				const err = await failure(run());
				expect(err.description).toContain('PNCP said: dataInicial invalida');
			});

			it('also reads a plain string body and response.body', async () => {
				const a = await failure(setup(() => Promise.reject(withData(422, 'texto do erro'))).run());
				expect(a.description).toContain('PNCP said: texto do erro');
				const b = await failure(
					setup(() =>
						Promise.reject(withData(422, undefined, { body: { message: 'via body' } })),
					).run(),
				);
				expect(b.description).toContain('PNCP said: via body');
			});

			it('truncates the body message to 300 characters', async () => {
				const { run } = setup(() => Promise.reject(withData(400, { message: 'x'.repeat(500) })));
				const err = await failure(run());
				expect(err.description).toContain(`PNCP said: ${'x'.repeat(300)}...`);
				expect(err.description).not.toContain('x'.repeat(301));
			});

			it('omits "PNCP said" when there is no usable body message', async () => {
				for (const data of [undefined, {}, { message: 5 }, 42]) {
					const { run } = setup(() => Promise.reject(withData(400, data)));
					expect((await failure(run())).description).not.toContain('PNCP said');
				}
			});

			it('does not leak request config or headers into the error', async () => {
				const error = Object.assign(new Error('boom'), {
					response: { status: 400, headers: { authorization: 'Bearer SECRET' } },
					config: { headers: { Authorization: 'Bearer SECRET' } },
				});
				const err = await failure(setup(() => Promise.reject(error)).run());
				expect(JSON.stringify(err)).not.toContain('SECRET');
				expect(err.description).not.toContain('SECRET');
			});

			it('includes PNCP said for unmapped statuses too', async () => {
				const err = await failure(
					setup(() => Promise.reject(withData(418, { message: 'cha' }))).run(),
				);
				expect(err.description).toContain('PNCP said: cha');
			});
		});

		it('does not retry unmapped 4xx and reports an unexpected error with the status', async () => {
			const { run, httpRequest } = setup(() => Promise.reject(httpError(418, {}, 'teapot')));
			const err = await failure(run());
			expect(httpRequest).toHaveBeenCalledTimes(1);
			expect(err.message).toBe('Unexpected PNCP API error: teapot');
			expect(err.httpCode).toBe('418');
		});

		it('does not retry unknown errors without status and wraps non-Error throwables', async () => {
			const { run, httpRequest } = setup(() => Promise.reject('plain string failure'));
			const err = await failure(run());
			expect(httpRequest).toHaveBeenCalledTimes(1);
			expect(err.message).toBe('Unexpected PNCP API error: plain string failure');
		});
	});

	it('uses real defaults for sleep/random/now when no options are given', async () => {
		jest.useFakeTimers();
		try {
			let n = 0;
			const { ctx, httpRequest } = createMockContext({
				http: () => (n++ === 0 ? Promise.reject(httpError(500)) : fullResponse({ ok: true })),
			});
			const promise = pncpRequest(ctx, '/x');
			await jest.advanceTimersByTimeAsync(2000);
			await expect(promise).resolves.toEqual({ ok: true });
			expect(httpRequest).toHaveBeenCalledTimes(2);
		} finally {
			jest.useRealTimers();
		}
	});
});
