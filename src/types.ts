/**
 * Shared domain types. Every ATS adapter maps its raw payload into `JobDraft`;
 * `finalizeJob` (src/core/job.ts) turns a draft into a `Job` (id + contentHash).
 */

export const ATS_NAMES = ['greenhouse', 'lever', 'ashby', 'smartrecruiters', 'workable', 'recruitee'] as const;
export type AtsName = (typeof ATS_NAMES)[number];

export type ChangeType = 'new' | 'changed' | 'unchanged' | 'expired';

export type SalaryPeriod = 'hour' | 'day' | 'week' | 'month' | 'year';

export interface Salary {
    min: number | null;
    max: number | null;
    /** ISO 4217 code, e.g. USD */
    currency: string | null;
    period: SalaryPeriod | null;
    /** Original text / structured summary the salary was derived from. */
    raw: string | null;
}

export interface Location {
    raw: string;
    city: string | null;
    region: string | null;
    /** ISO 3166-1 alpha-2 code, e.g. US */
    country: string | null;
    remote: boolean;
}

export type EmploymentType = 'full_time' | 'part_time' | 'contract' | 'temporary' | 'internship' | 'volunteer' | 'other';

export type WorkplaceType = 'remote' | 'hybrid' | 'onsite';

export interface Job {
    /** Stable id: `${ats}:${company}:${sourceId}` */
    id: string;
    ats: AtsName;
    /** Company slug as used by the ATS board. */
    company: string;
    /** Job id inside the ATS. */
    sourceId: string;
    title: string;
    /** Primary location string as shown by the ATS. */
    location: string | null;
    locations: Location[];
    remote: boolean;
    workplaceType: WorkplaceType | null;
    department: string | null;
    employmentType: EmploymentType | null;
    salary: Salary | null;
    url: string;
    applyUrl: string | null;
    postedAt: string | null;
    updatedAt: string | null;
    /** Plain-text description. */
    description: string | null;
    descriptionHtml: string | null;
    /** sha256 of the content fields; used for change detection. */
    contentHash: string;
    changeType: ChangeType;
    firstSeenAt: string | null;
    scrapedAt: string;
}

export type JobDraft = Omit<Job, 'id' | 'contentHash' | 'changeType' | 'firstSeenAt' | 'scrapedAt'>;

/** Lever hosts boards in two data centres: api.lever.co (US, default) and api.eu.lever.co. */
export type LeverRegion = 'us' | 'eu';

/** One ATS board to fetch. */
export interface CompanyTarget {
    ats: AtsName;
    /**
     * Board identifier. For Recruitee this may also be a custom careers domain
     * (e.g. `jobs.example.com`), which serves the same `/api/offers/` endpoint.
     */
    slug: string;
    /** Lever only: force a data-centre region. Unset = try US first, then EU on 404. */
    region?: LeverRegion;
}

export const companyKey = (t: { ats: AtsName; company?: string; slug?: string }): string =>
    `${t.ats}:${(t.company ?? t.slug ?? '').toLowerCase()}`;

/**
 * Contract every ATS adapter implements. Adapters are pure (no I/O) so they can
 * be unit-tested against fixtures; the crawler does the HTTP.
 */
export interface AtsAdapter {
    ats: AtsName;
    /** First page URL of the public JSON endpoint for this company slug. */
    listUrl(slug: string, target?: Pick<CompanyTarget, 'region'>): string;
    /**
     * Ordered alternative first-page URLs to try when the previous one returns 404
     * (e.g. Lever US → Lever EU). Excludes `listUrl` itself.
     */
    fallbackListUrls?(slug: string, target?: Pick<CompanyTarget, 'region'>): string[];
    /** Next page URL if the endpoint is paginated, otherwise null. */
    nextPageUrl?(body: unknown, currentUrl: string): string | null;
    /** Map a raw response body into job drafts. */
    parse(body: unknown, slug: string): JobDraft[];
    /**
     * Optional per-job detail call (e.g. SmartRecruiters descriptions).
     * Returns null when the draft needs no detail fetch.
     */
    detailUrl?(draft: JobDraft, slug: string): string | null;
    /** Merge a detail response into the draft. Must tolerate garbage input (return the draft unchanged). */
    mergeDetail?(draft: JobDraft, body: unknown): JobDraft;
}
