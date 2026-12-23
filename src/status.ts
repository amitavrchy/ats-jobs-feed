import type { BoardReport } from './crawler.js';

/**
 * Boards that actually answered this run. `crawl.succeeded` is the stricter
 * change-detection set (complete, non-truncated fetches only), so a capped
 * board (`maxJobsPerCompany`) is omitted there even though it delivered jobs.
 */
export function boardsFetchedCount(boards: BoardReport[]): number {
    return boards.filter((b) => b.status === 'ok' || b.status === 'empty' || b.status === 'partial').length;
}

export function scrapeStatusMessage(opts: {
    billable: number;
    newCount: number;
    changed: number;
    expired: number;
    boards: BoardReport[];
    totalBoards: number;
}): string {
    const fetched = boardsFetchedCount(opts.boards);
    return `${opts.billable} jobs delivered (${opts.newCount} new, ${opts.changed} changed, ${opts.expired} expired) from ${fetched}/${opts.totalBoards} boards`;
}
