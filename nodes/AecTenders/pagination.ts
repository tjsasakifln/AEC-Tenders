import { MAX_PAGES, PAGE_DELAY_MS } from './constants';
import { ValidationError } from './validation';

export const defaultSleep = (ms: number): Promise<void> =>
	new Promise((resolve) => {
		setTimeout(resolve, ms);
	});

export interface Page<T> {
	items: T[];
	/** `false` when the API says this was the last page; `undefined` when unknown. */
	hasMore?: boolean;
}

export interface PaginateOptions<T> {
	/** Max number of items (after `filter`) to return. Default: unlimited. */
	limit?: number;
	/** Keep only items for which this returns true. Applied before counting towards `limit`. */
	filter?: (item: T) => boolean;
	/** Safety cap on the number of pages requested. */
	maxPages?: number;
	/** Pause before every page after the first (throttle). Default PAGE_DELAY_MS; use 0 in tests. */
	pageDelayMs?: number;
	/** Injectable sleep. */
	sleep?: (ms: number) => Promise<void>;
}

/**
 * Generic, iterative page collector used by every list operation.
 * Stops when the limit of (filtered) items is reached, a page is empty,
 * or the API reports no more pages. Hitting `maxPages` with more pages
 * available throws instead of returning a truncated result.
 */
export async function paginate<T>(
	fetchPage: (page: number) => Promise<Page<T>>,
	options: PaginateOptions<T> = {},
): Promise<T[]> {
	const {
		limit = Infinity,
		filter,
		maxPages = MAX_PAGES,
		pageDelayMs = PAGE_DELAY_MS,
		sleep = defaultSleep,
	} = options;
	const results: T[] = [];
	if (limit <= 0 || maxPages <= 0) return results;

	for (let page = 1; page <= maxPages; page++) {
		if (page > 1 && pageDelayMs > 0) await sleep(pageDelayMs);
		const { items, hasMore } = await fetchPage(page);

		for (const item of items) {
			if (filter && !filter(item)) continue;
			results.push(item);
			if (results.length >= limit) return results;
		}

		if (items.length === 0 || hasMore === false) return results;
	}

	// Never truncate silently: the caller must narrow the query.
	throw new ValidationError(
		`Reached the safety limit of ${maxPages} pages before the results ended. Reduce the date range or set a Limit`,
	);
}
