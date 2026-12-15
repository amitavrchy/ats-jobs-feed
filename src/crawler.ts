import { getAdapter } from './adapters/index.js';
import { jobId } from './core/job.js';
import { HttpError, mapWithConcurrency, type HttpClient } from './http.js';
import { companyKey, type AtsName, type CompanyTarget, type JobDraft, type LeverRegion } from './types.js';

/**
 * Fetches every target board's public JSON endpoint: list URL (+ 404 fallbacks such as
 * Lever EU) → pagination → optional per-job detail calls. All HTTP goes through
 * `HttpClient` (per-host rate limiting, retries with backoff), so this module only
 * orchestrates and classifies outcomes. Adapters stay pure.
 */

export interface CrawlLogger {
    info(msg: string, data?: Record<string, unknown>): void;
    warning(msg: string, data?: Record<string, unknown>): void;
    debug?(msg: string, data?: Record<string, unknown>): void;
}

export interface CrawlOptions {
    http: HttpClient;
    /** Boards fetched in parallel. */
    maxConcurrency: number;
    /** Detail calls in parallel per board (still subject to the per-host rate limit). */
    detailConcurrency: number;
    /** Make per-job detail calls where an adapter supports them (SmartRecruiters descriptions). */
    fetchDetails: boolean;
    /** Cap jobs per board (0 = unlimited). A capped board never expires jobs. */
    maxJobsPerCompany: number;
    /** Safety stop for runaway pagination. */
    maxPagesPerBoard?: number;
    log?: CrawlLogger;
}

export type BoardStatus = 'ok' | 'empty' | 'partial' | 'not_found' | 'failed';

export interface BoardReport {
    ats: AtsName;
    slug: string;
    status: BoardStatus;
    jobs: number;
    pages: number;
    /** URL of the first page that answered. */
    url: string | null;
    /** Lever data centre that served the board. */
    region?: LeverRegion;
    truncated?: boolean;
    detailFailures?: number;
    error?: string;
}

export interface CrawlResult {
    drafts: JobDraft[];
    /** `ats:company` keys fetched completely (all pages OK, not truncated) — only these may expire jobs. */
    succeeded: Set<string>;
    /** `ats:company` → error message for boards that failed, were not found or are only partially fetched. */
    failed: Map<string, string>;
    /** Job ids whose detail call failed (description missing this run). */
    incomplete: Set<string>;
    boards: BoardReport[];
}

const silent: CrawlLogger = { info: () => {}, warning: () => {} };

const isOk = (status: number) => status >= 200 && status < 300;

async function crawlBoard(t: CompanyTarget, opts: CrawlOptions, incomplete: Set<string>): Promise<{ report: BoardReport; drafts: JobDraft[] }> {
    const adapter = getAdapter(t.ats);
    const log = opts.log ?? silent;
    const report: BoardReport = { ats: t.ats, slug: t.slug, status: 'failed', jobs: 0, pages: 0, url: null };
    let drafts: JobDraft[] = [];
    try {
        // 1. First page, trying fallbacks on 404 (Lever US → EU).
        const candidates = [adapter.listUrl(t.slug, t), ...(adapter.fallbackListUrls?.(t.slug, t) ?? [])];
        let first: Awaited<ReturnType<HttpClient['getJson']>> | null = null;
        for (const url of candidates) {
            const res = await opts.http.getJson(url);
            if (res.status === 404 || res.status === 410) continue;
            first = res;
            report.url = url;
            break;
        }
        if (!first) {
            report.status = 'not_found';
            report.error = `Board not found (404): ${t.ats}/${t.slug}`;
            return { report, drafts };
        }
        if (!isOk(first.status)) throw new Error(`HTTP ${first.status} for ${report.url}`);
        if (first.parseError) throw new Error(first.parseError);
        if (t.ats === 'lever') report.region = report.url?.includes('.eu.lever.co') ? 'eu' : 'us';

        // 2. Pagination.
        let body = first.body;
        let url = report.url as string;
        const seen = new Set([url]);
        drafts = adapter.parse(body, t.slug);
        report.pages = 1;
        const cap = opts.maxJobsPerCompany > 0 ? opts.maxJobsPerCompany : Infinity;
        const maxPages = opts.maxPagesPerBoard ?? 500;
        for (;;) {
            if (drafts.length >= cap) break;
            const next = adapter.nextPageUrl?.(body, url) ?? null;
            if (!next || seen.has(next)) break;
            if (report.pages >= maxPages) {
                report.status = 'partial';
                report.error = `Stopped after ${maxPages} pages`;
                break;
            }
            seen.add(next);
            const res = await opts.http.getJson(next);
            if (!isOk(res.status) || res.parseError) {
                report.status = 'partial';
                report.error = res.parseError ?? `HTTP ${res.status} for ${next}`;
                break;
            }
            body = res.body;
            url = next;
            drafts.push(...adapter.parse(body, t.slug));
            report.pages++;
        }
        if (drafts.length > cap) {
            drafts = drafts.slice(0, cap);
            report.truncated = true;
        }

        // 3. Detail calls (e.g. SmartRecruiters descriptions), concurrency-limited.
        if (opts.fetchDetails && adapter.detailUrl && adapter.mergeDetail && drafts.length) {
            let failures = 0;
            drafts = await mapWithConcurrency(drafts, opts.detailConcurrency, async (d) => {
                const detailUrl = adapter.detailUrl?.(d, t.slug);
                if (!detailUrl) return d;
                try {
                    const res = await opts.http.getJson(detailUrl);
                    if (isOk(res.status) && res.body !== null) return adapter.mergeDetail?.(d, res.body) ?? d;
                    // 404 on a detail = posting was just unpublished; anything else = transient.
                    if (res.status !== 404) {
                        failures++;
                        incomplete.add(jobId(d));
                    }
                    return d;
                } catch (err) {
                    failures++;
                    incomplete.add(jobId(d));
                    log.debug?.(`Detail failed: ${(err as Error).message}`);
                    return d;
                }
            });
            if (failures) {
                report.detailFailures = failures;
                log.warning(`${t.ats}/${t.slug}: ${failures} detail call(s) failed — those jobs keep their previous state`);
            }
        }

        report.jobs = drafts.length;
        if (report.status !== 'partial') report.status = drafts.length ? 'ok' : 'empty';
        log.info(`${t.ats}/${t.slug}: ${drafts.length} jobs (${report.pages} page(s)${report.truncated ? ', capped' : ''}${report.region === 'eu' ? ', EU' : ''})`);
        return { report, drafts };
    } catch (err) {
        report.status = drafts.length ? 'partial' : 'failed';
        report.error = err instanceof HttpError || err instanceof Error ? err.message : String(err);
        report.jobs = drafts.length;
        return { report, drafts };
    }
}

export async function crawlTargets(targets: CompanyTarget[], opts: CrawlOptions): Promise<CrawlResult> {
    const incomplete = new Set<string>();
    const results = await mapWithConcurrency(targets, opts.maxConcurrency, (t) => crawlBoard(t, opts, incomplete));

    const drafts: JobDraft[] = [];
    const succeeded = new Set<string>();
    const failed = new Map<string, string>();
    for (const { report, drafts: d } of results) {
        drafts.push(...d);
        const key = companyKey(report);
        if ((report.status === 'ok' || report.status === 'empty') && !report.truncated) succeeded.add(key);
        else if (report.status !== 'ok' && report.status !== 'empty') failed.set(key, report.error ?? report.status);
    }
    return { drafts, succeeded, failed, incomplete, boards: results.map((r) => r.report) };
}
