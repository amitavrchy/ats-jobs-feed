import { readFile } from 'node:fs/promises';
import { ATS_NAMES, type AtsName } from '../types.js';

/**
 * Company → ATS discovery.
 *
 * This is the real moat of the product (see docs/BUSINESS.md "Risks"):
 *  - the curated seed list (data/seed-companies.json), extendable by `discover` mode / `npm run seed:extend`
 *  - rule-based detection of ATS + slug from any careers/job URL (this file)
 *  - careers-page sniffing for links / iframes / script embeds (sniff.ts)
 *  - probing the 6 public endpoints for a company name or domain (probe.ts)
 *
 * TODO: grow the seed list from public sources (sitemaps, Common Crawl) in a separate offline job.
 */

export type SeedList = Partial<Record<AtsName, string[]>>;

const SEED_PATH = new URL('../../data/seed-companies.json', import.meta.url);

/** Normalise any JSON-ish seed object into a SeedList (unknown keys and non-strings dropped). */
export function toSeedList(json: unknown): SeedList {
    const r = json && typeof json === 'object' ? (json as Record<string, unknown>) : {};
    const out: SeedList = {};
    for (const ats of ATS_NAMES) {
        const list = r[ats];
        if (Array.isArray(list)) out[ats] = list.filter((s): s is string => typeof s === 'string' && s.trim() !== '').map((s) => s.trim());
    }
    return out;
}

export async function loadSeedCompanies(path: URL | string = SEED_PATH): Promise<SeedList> {
    return toSeedList(JSON.parse(await readFile(path, 'utf8')));
}

export const SEED_FILE_URL = SEED_PATH;

/** Union of seed lists per ATS; keeps first-seen order, case-insensitive dedupe. */
export function mergeSeedLists(...lists: (SeedList | null | undefined)[]): SeedList {
    const out: SeedList = {};
    for (const ats of ATS_NAMES) {
        const seen = new Set<string>();
        const merged: string[] = [];
        for (const l of lists) {
            for (const slug of l?.[ats] ?? []) {
                const k = slug.toLowerCase();
                if (seen.has(k)) continue;
                seen.add(k);
                merged.push(slug);
            }
        }
        if (merged.length) out[ats] = merged;
    }
    return out;
}

/** Count of slugs in a seed list. */
export const seedSize = (s: SeedList): number => ATS_NAMES.reduce((n, a) => n + (s[a]?.length ?? 0), 0);

export { detectAtsFromUrl } from './detect.js';
export { sniffCareersPage, type SniffResult } from './sniff.js';
