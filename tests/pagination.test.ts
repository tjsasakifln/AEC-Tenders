import { PAGE_DELAY_MS } from '../nodes/AecTenders/constants';
import { paginate } from '../nodes/AecTenders/pagination';
import type { Page } from '../nodes/AecTenders/pagination';
import { ValidationError } from '../nodes/AecTenders/validation';

function pagesFrom<T>(pages: Array<Page<T>>) {
	const fetchPage = jest.fn(
		async (page: number): Promise<Page<T>> => pages[page - 1] ?? { items: [] },
	);
	return fetchPage;
}

describe('paginate', () => {
	it('collects every page until the API reports hasMore=false', async () => {
		const fetchPage = pagesFrom([
			{ items: [1, 2], hasMore: true },
			{ items: [3, 4], hasMore: true },
			{ items: [5], hasMore: false },
			{ items: [99] },
		]);
		await expect(paginate(fetchPage)).resolves.toEqual([1, 2, 3, 4, 5]);
		expect(fetchPage.mock.calls.map((c) => c[0])).toEqual([1, 2, 3]);
	});

	it('stops on an empty page when hasMore is unknown', async () => {
		const fetchPage = pagesFrom<number>([
			{ items: [1] },
			{ items: [2] },
			{ items: [] },
			{ items: [3] },
		]);
		await expect(paginate(fetchPage)).resolves.toEqual([1, 2]);
		expect(fetchPage).toHaveBeenCalledTimes(3);
	});

	it('stops on an empty page even if hasMore is true', async () => {
		const fetchPage = pagesFrom<number>([{ items: [], hasMore: true }, { items: [1] }]);
		await expect(paginate(fetchPage)).resolves.toEqual([]);
		expect(fetchPage).toHaveBeenCalledTimes(1);
	});

	it('honours the limit mid-page and does not fetch further pages', async () => {
		const fetchPage = pagesFrom([{ items: [1, 2, 3], hasMore: true }, { items: [4, 5] }]);
		await expect(paginate(fetchPage, { limit: 2 })).resolves.toEqual([1, 2]);
		expect(fetchPage).toHaveBeenCalledTimes(1);
	});

	it('stops exactly at the limit when it coincides with a page boundary', async () => {
		const fetchPage = pagesFrom([{ items: [1, 2], hasMore: true }, { items: [3, 4] }]);
		await expect(paginate(fetchPage, { limit: 2 })).resolves.toEqual([1, 2]);
		expect(fetchPage).toHaveBeenCalledTimes(1);
	});

	it('applies the filter BEFORE counting toward the limit', async () => {
		const fetchPage = pagesFrom([
			{ items: [1, 2, 3, 4], hasMore: true },
			{ items: [5, 6, 7, 8], hasMore: true },
			{ items: [9, 10] },
		]);
		const result = await paginate(fetchPage, { limit: 3, filter: (n) => n % 2 === 0 });
		expect(result).toEqual([2, 4, 6]);
		expect(fetchPage).toHaveBeenCalledTimes(2);
	});

	it('keeps paging when a page has items but none pass the filter', async () => {
		const fetchPage = pagesFrom([
			{ items: [1, 3], hasMore: true },
			{ items: [5, 7], hasMore: true },
			{ items: [8], hasMore: false },
		]);
		await expect(paginate(fetchPage, { filter: (n) => n === 8 })).resolves.toEqual([8]);
		expect(fetchPage).toHaveBeenCalledTimes(3);
	});

	it('throws instead of truncating when maxPages is hit with pages remaining', async () => {
		const fetchPage = jest.fn(async (page: number) => ({ items: [page], hasMore: true }));
		const p = paginate(fetchPage, { maxPages: 3 });
		await expect(p).rejects.toThrow(ValidationError);
		await expect(p).rejects.toThrow(/Reached the safety limit of 3 pages/);
		expect(fetchPage).toHaveBeenCalledTimes(3);
	});

	it('does not throw when the last allowed page is also the last page, or the limit is met', async () => {
		const last = jest.fn(async (page: number) => ({ items: [page], hasMore: page < 3 }));
		await expect(paginate(last, { maxPages: 3 })).resolves.toEqual([1, 2, 3]);
		const limited = jest.fn(async (page: number) => ({ items: [page], hasMore: true }));
		await expect(paginate(limited, { maxPages: 3, limit: 3 })).resolves.toEqual([1, 2, 3]);
		const empty = jest.fn(async (page: number) => ({ items: page < 3 ? [page] : [] }));
		await expect(paginate(empty, { maxPages: 3 })).resolves.toEqual([1, 2]);
	});

	it('sleeps pageDelayMs before every page except the first', async () => {
		const events: string[] = [];
		const sleep = jest.fn(async (ms: number) => {
			events.push(`sleep${ms}`);
		});
		const fetchPage = async (page: number): Promise<Page<number>> => {
			events.push(`page${page}`);
			return { items: [page], hasMore: page < 3 };
		};
		await paginate(fetchPage, { pageDelayMs: 25, sleep });
		expect(events).toEqual(['page1', 'sleep25', 'page2', 'sleep25', 'page3']);
	});

	it('does not sleep when pageDelayMs is 0, and uses the real default sleep otherwise', async () => {
		const sleep = jest.fn(async () => undefined);
		await paginate(async (p) => ({ items: [p], hasMore: p < 3 }), { pageDelayMs: 0, sleep });
		expect(sleep).not.toHaveBeenCalled();

		jest.useFakeTimers();
		try {
			const fetchPage = jest.fn(async (p: number) => ({ items: [p], hasMore: p < 2 }));
			const promise = paginate(fetchPage);
			await jest.advanceTimersByTimeAsync(PAGE_DELAY_MS);
			await expect(promise).resolves.toEqual([1, 2]);
		} finally {
			jest.useRealTimers();
		}
	});

	it('returns [] without fetching for limit <= 0 or maxPages <= 0', async () => {
		const fetchPage = jest.fn(async () => ({ items: [1] }));
		await expect(paginate(fetchPage, { limit: 0 })).resolves.toEqual([]);
		await expect(paginate(fetchPage, { limit: -5 })).resolves.toEqual([]);
		await expect(paginate(fetchPage, { maxPages: 0 })).resolves.toEqual([]);
		await expect(paginate(fetchPage, { maxPages: -1 })).resolves.toEqual([]);
		expect(fetchPage).not.toHaveBeenCalled();
	});

	it('propagates fetch errors', async () => {
		const fetchPage = jest.fn(async (page: number) => {
			if (page === 2) throw new Error('boom');
			return { items: [1], hasMore: true };
		});
		await expect(paginate(fetchPage)).rejects.toThrow('boom');
	});

	it('requests pages sequentially starting at 1', async () => {
		const order: number[] = [];
		const fetchPage = async (page: number): Promise<Page<number>> => {
			order.push(page);
			await Promise.resolve();
			return { items: [page], hasMore: page < 3 };
		};
		await paginate(fetchPage);
		expect(order).toEqual([1, 2, 3]);
	});
});
