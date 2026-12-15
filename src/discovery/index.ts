import { readFile } from 'node:fs/promises';
import { ATS_NAMES, type AtsName, type CompanyTarget } from '../types.js';

/**
 * Company → ATS discovery.
 *
 * This is the real moat of the product (see README "Risks"). MVP scope:
 *  - load the curated seed list (data/seed-companies.json)
 *  - detect ATS + slug from a known careers-page URL (rule-based)
 *
 * TODO: probe endpoints for a company name across all 6 ATSs (HEAD/GET the list URL, accept 200 + non-empty).
 * TODO: fetch a company's careers page and look for embedded ATS iframes/scripts (boards.greenhouse.io/embed, jobs.lever.co, ...).
 * TODO: grow the seed list from public sources (sitemaps, Common Crawl) in a separate offline job; store in a named dataset.
 */

export type SeedList = Partial<Record<AtsName, string[]>>;

const SEED_PATH = new URL('../../data/seed-companies.json', import.meta.url);

export async function loadSeedCompanies(path: URL | string = SEED_PATH): Promise<SeedList> {
    const json = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
    const out: SeedList = {};
    for (const ats of ATS_NAMES) {
        const list = json[ats];
        if (Array.isArray(list)) out[ats] = list.filter((s): s is string => typeof s === 'string' && s.trim() !== '');
    }
    return out;
}

const URL_RULES: [AtsName, RegExp][] = [
    ['greenhouse', /boards-api\.greenhouse\.io\/v1\/boards\/([\w-]+)/i],
    ['greenhouse', /(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/embed\/job_board(?:\/js)?\?for=([\w-]+)/i],
    ['greenhouse', /(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/([\w-]+)/i],
    ['lever', /api(?:\.eu)?\.lever\.co\/v0\/postings\/([\w.-]+)/i],
    ['lever', /jobs(?:\.eu)?\.lever\.co\/([\w.-]+)/i],
    ['ashby', /api\.ashbyhq\.com\/posting-api\/job-board\/([\w.%-]+)/i],
    ['ashby', /jobs\.ashbyhq\.com\/([\w.%-]+)/i],
    ['smartrecruiters', /api\.smartrecruiters\.com\/v1\/companies\/([\w-]+)/i],
    ['smartrecruiters', /(?:jobs|careers)\.smartrecruiters\.com\/([\w-]+)/i],
    ['workable', /apply\.workable\.com\/(?:api\/v\d\/(?:widget\/)?accounts\/)?([\w-]+)/i],
    ['workable', /\/\/(?!www\.|apply\.|jobs\.)([\w-]+)\.workable\.com/i],
    ['recruitee', /\/\/(?!www\.|api\.)([\w-]+)\.recruitee\.com/i],
];

/** Detect ATS + board slug from a careers/job URL. Returns null for unknown URLs. */
export function detectAtsFromUrl(url: string): CompanyTarget | null {
    for (const [ats, re] of URL_RULES) {
        const m = url.match(re);
        if (m?.[1] && !['embed', 'api', 'v1', 'j'].includes(m[1].toLowerCase())) {
            return { ats, slug: decodeURIComponent(m[1]) };
        }
    }
    return null;
}
