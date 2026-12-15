import { BasicCrawler, NonRetryableError } from '@crawlee/basic';
import { getAdapter } from './adapters/index.js';
import { companyKey, type AtsName, type CompanyTarget, type JobDraft } from './types.js';

export interface CrawlResult {
    drafts: JobDraft[];
    /** `ats:company` keys fetched completely (all pages OK). */
    succeeded: Set<string>;
    failed: Map<string, string>;
}

interface UserData {
    ats: AtsName;
    slug: string;
}

/**
 * Fetch every target's public JSON endpoint (following pagination) and parse
 * with the matching adapter. No proxy needed: these are public, unauthenticated APIs.
 */
export async function crawlTargets(targets: CompanyTarget[], opts: { maxConcurrency: number }): Promise<CrawlResult> {
    const drafts: JobDraft[] = [];
    const attempted = new Set<string>();
    const failed = new Map<string, string>();

    const crawler = new BasicCrawler({
        maxConcurrency: opts.maxConcurrency,
        maxRequestRetries: 2,
        requestHandlerTimeoutSecs: 60,
        async requestHandler({ request, sendRequest, addRequests, log }) {
            const { ats, slug } = request.userData as unknown as UserData;
            const adapter = getAdapter(ats);
            attempted.add(companyKey({ ats, slug }));

            const res = await sendRequest({ headers: { accept: 'application/json' } });
            if (res.status === 404) throw new NonRetryableError(`Board not found (404): ${ats}/${slug}`);
            if (res.status >= 400) throw new Error(`HTTP ${res.status} for ${request.url}`);
            const body: unknown = JSON.parse(await res.text());

            const jobs = adapter.parse(body, slug);
            drafts.push(...jobs);
            log.info(`${ats}/${slug}: ${jobs.length} jobs (${request.url})`);

            const next = adapter.nextPageUrl?.(body, request.url);
            if (next) await addRequests([{ url: next, userData: { ats, slug } }]);
        },
        failedRequestHandler({ request }, error) {
            const { ats, slug } = request.userData as unknown as UserData;
            failed.set(companyKey({ ats, slug }), error.message);
        },
    });

    await crawler.run(
        targets.map((t) => ({
            url: getAdapter(t.ats).listUrl(t.slug),
            uniqueKey: `${t.ats}:${t.slug}:${getAdapter(t.ats).listUrl(t.slug)}`,
            userData: { ats: t.ats, slug: t.slug },
        })),
    );

    const succeeded = new Set([...attempted].filter((k) => !failed.has(k)));
    return { drafts, succeeded, failed };
}
