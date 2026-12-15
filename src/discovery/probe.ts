import { recruiteeSubdomainFromOffers } from '../adapters/recruitee.js';
import { leverListUrl } from '../adapters/lever.js';
import { asArray, asRecord } from '../adapters/common.js';
import { mapWithConcurrency, type HttpClient } from '../http.js';
import { str } from '../normalize/text.js';
import { ATS_NAMES, companyKey, type AtsName, type CompanyTarget, type LeverRegion } from '../types.js';
import { detectAtsFromUrl } from './detect.js';
import { sniffCareersPage } from './sniff.js';

/**
 * Company → ATS discovery against the live endpoints.
 *
 *  1. Input is an ATS URL → verify that board.
 *  2. Input is a domain / careers URL → fetch the careers page(s), sniff ATS links/iframes/
 *     script embeds (and Recruitee-hosted custom domains), verify each candidate board.
 *  3. Nothing found (or input is a plain name) → probe candidate slugs on all 6 public APIs.
 *
 * Each verified board is a `DiscoveryMatch`. Confidence: `high` (found on the company's own
 * page / given as an ATS URL), `medium` (probe hit whose board company name matches),
 * `low` (probe hit on a generic slug without a name match — may be a different company).
 */

export type DiscoveryMethod = 'url' | 'careers-page' | 'probe';
export type Confidence = 'high' | 'medium' | 'low';

export interface ProbeResult {
    exists: boolean;
    jobCount: number | null;
    companyName: string | null;
    region?: LeverRegion;
    /** Canonical slug if the API told us a better one (Recruitee custom domain → subdomain). */
    canonicalSlug?: string;
    error?: string;
}

export interface DiscoveryMatch {
    ats: AtsName;
    slug: string;
    region?: LeverRegion;
    jobCount: number | null;
    companyName: string | null;
    method: DiscoveryMethod;
    confidence: Confidence;
    /** Where the reference was found (careers page URL) or the API that confirmed it. */
    source: string;
}

export interface DiscoveryResult {
    input: string;
    status: 'found' | 'not_found' | 'error';
    /** Best match, flattened for table views. */
    ats: AtsName | null;
    slug: string | null;
    region: LeverRegion | null;
    jobCount: number | null;
    confidence: Confidence | null;
    method: DiscoveryMethod | null;
    matches: DiscoveryMatch[];
    pagesChecked: string[];
    error: string | null;
    discoveredAt: string;
}

export interface DiscoveryOptions {
    /** Probe candidate slugs on all 6 APIs when the careers page gives nothing (default true). */
    probeByName?: boolean;
    /** Which ATSs to probe (default: all). */
    atsList?: readonly AtsName[];
    /** Max candidate slugs probed per company (default 3). */
    maxCandidates?: number;
    now?: () => string;
}

const isOk = (s: number) => s >= 200 && s < 300;

/** Lightweight URL used to check a board exists (no descriptions where the API allows it). */
function probeUrls(t: CompanyTarget): string[] {
    const s = encodeURIComponent(t.slug);
    switch (t.ats) {
        case 'greenhouse': return [`https://boards-api.greenhouse.io/v1/boards/${s}/jobs`];
        case 'lever': return t.region ? [leverListUrl(t.slug, t.region)] : [leverListUrl(t.slug, 'us'), leverListUrl(t.slug, 'eu')];
        case 'ashby': return [`https://api.ashbyhq.com/posting-api/job-board/${s}`];
        case 'smartrecruiters': return [`https://api.smartrecruiters.com/v1/companies/${s}/postings?limit=1`];
        case 'workable': return [`https://apply.workable.com/api/v1/widget/accounts/${s}`];
        case 'recruitee': return [t.slug.includes('.') ? `https://${t.slug.replace(/^https?:\/\//, '').replace(/\/.*$/, '')}/api/offers/` : `https://${s}.recruitee.com/api/offers/`];
    }
}

/** Interpret a probe response per ATS (pure; exported for tests). */
export function judgeProbe(ats: AtsName, body: unknown, url: string): ProbeResult {
    const b = asRecord(body);
    switch (ats) {
        case 'greenhouse': {
            if (!Array.isArray(b.jobs)) return { exists: false, jobCount: null, companyName: null };
            return { exists: true, jobCount: b.jobs.length, companyName: str(asArray(b.jobs)[0]?.company_name) };
        }
        case 'lever': {
            if (!Array.isArray(body)) return { exists: false, jobCount: null, companyName: null };
            return { exists: true, jobCount: body.length, companyName: null, region: url.includes('.eu.lever.co') ? 'eu' : 'us' };
        }
        case 'ashby': {
            if (!Array.isArray(b.jobs)) return { exists: false, jobCount: null, companyName: null };
            return { exists: true, jobCount: b.jobs.length, companyName: null };
        }
        case 'smartrecruiters': {
            // Unknown identifiers return 200 with totalFound 0, so an empty board counts as "not found".
            const total = Number(b.totalFound ?? 0);
            if (!Array.isArray(b.content) || !(total > 0)) return { exists: false, jobCount: null, companyName: null };
            const company = asRecord(asArray(b.content)[0]?.company);
            return { exists: true, jobCount: total, companyName: str(company.name), canonicalSlug: str(company.identifier) ?? undefined };
        }
        case 'workable': {
            if (!Array.isArray(b.jobs)) return { exists: false, jobCount: null, companyName: null };
            return { exists: true, jobCount: b.jobs.length, companyName: str(b.name) };
        }
        case 'recruitee': {
            if (!Array.isArray(b.offers)) return { exists: false, jobCount: null, companyName: null };
            const sub = recruiteeSubdomainFromOffers(body);
            return {
                exists: true,
                jobCount: b.offers.length,
                companyName: str(asArray(b.offers)[0]?.company_name),
                canonicalSlug: sub ?? undefined,
            };
        }
    }
}

/** Check whether a board exists on the live API. Never throws. */
export async function probeBoard(http: HttpClient, t: CompanyTarget): Promise<ProbeResult> {
    let lastError: string | undefined;
    for (const url of probeUrls(t)) {
        try {
            const res = await http.getJson(url);
            if (res.status === 404 || res.status === 410) continue;
            if (!isOk(res.status)) {
                lastError = `HTTP ${res.status}`;
                continue;
            }
            const judged = judgeProbe(t.ats, res.body, url);
            if (judged.exists) return judged;
        } catch (err) {
            lastError = (err as Error).message;
        }
    }
    return { exists: false, jobCount: null, companyName: null, error: lastError };
}

const LEGAL_SUFFIX = /\b(inc|incorporated|llc|ltd|limited|gmbh|ag|sa|sas|bv|nv|plc|corp|corporation|co|company|group|holdings?|technologies|labs?)\b\.?/gi;

/** Normalised comparison key for company names ("Acme, Inc." → "acme"). */
export const nameKey = (s: string | null | undefined): string =>
    (s ?? '').toLowerCase().replace(LEGAL_SUFFIX, ' ').replace(/[^a-z0-9]+/g, '');

/** Parse the input into a hostname (if it looks like a URL/domain) and a display name. */
export function parseCompanyInput(input: string): { host: string | null; url: string | null; name: string } {
    const s = input.trim();
    const looksLikeUrl = /^https?:\/\//i.test(s) || (/^[\w-]+(\.[\w-]+)+(\/.*)?$/.test(s) && !/\s/.test(s));
    if (!looksLikeUrl) return { host: null, url: null, name: s };
    try {
        const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
        return { host: u.hostname.toLowerCase(), url: u.toString(), name: registrableLabel(u.hostname) };
    } catch {
        return { host: null, url: null, name: s };
    }
}

/** "careers.acme.co.uk" → "acme". */
export function registrableLabel(host: string): string {
    const parts = host.toLowerCase().replace(/^www\./, '').split('.').filter(Boolean);
    const sld = new Set(['co', 'com', 'org', 'net', 'ac', 'gov', 'edu']);
    if (parts.length >= 3 && sld.has(parts.at(-2) ?? '') && (parts.at(-1)?.length ?? 0) === 2) return parts.at(-3) ?? parts[0] ?? host;
    return parts.length >= 2 ? (parts.at(-2) ?? host) : (parts[0] ?? host);
}

/** Candidate board slugs for a company name: "Acme Corp, Inc." → ["acmecorp", "acme-corp", "acme"]. */
export function candidateSlugs(name: string, max = 3): string[] {
    const words = name.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter(Boolean);
    const core = words.filter((w) => !new RegExp(`^${LEGAL_SUFFIX.source}$`, 'i').test(w));
    const base = core.length ? core : words;
    const out = [base.join(''), base.join('-'), words.join(''), base[0] ?? ''];
    return [...new Set(out.filter((s) => s.length >= 2))].slice(0, max);
}

/** Pages worth fetching for a domain: the given URL first, then common careers locations. */
export function careersPageCandidates(host: string, url: string | null): string[] {
    const bare = host.replace(/^www\./, '');
    const list = [
        url,
        `https://${host}/careers`,
        `https://${host}/jobs`,
        `https://careers.${bare}/`,
        `https://jobs.${bare}/`,
        `https://${host}/`,
    ].filter((u): u is string => Boolean(u));
    return [...new Set(list)];
}

/** Discover the ATS board(s) of one company (name, domain or URL). Never throws. */
export async function discoverCompany(http: HttpClient, input: string, opts: DiscoveryOptions = {}): Promise<DiscoveryResult> {
    const now = opts.now ?? (() => new Date().toISOString());
    const atsList = opts.atsList ?? ATS_NAMES;
    const matches: DiscoveryMatch[] = [];
    const pagesChecked: string[] = [];
    const seen = new Set<string>();
    const { host, url, name } = parseCompanyInput(input);

    const verify = async (t: CompanyTarget, method: DiscoveryMethod, source: string): Promise<boolean> => {
        const key = companyKey(t);
        if (seen.has(key)) return true;
        seen.add(key);
        const p = await probeBoard(http, t);
        if (!p.exists) return false;
        const slug = p.canonicalSlug && t.ats === 'recruitee' ? p.canonicalSlug : t.slug;
        seen.add(companyKey({ ats: t.ats, slug }));
        // A board name from the API must match; without one (Lever/Ashby) the slug must equal the full name.
        const nameMatch = p.companyName ? nameKey(p.companyName) === nameKey(name) : nameKey(slug) === nameKey(name) && nameKey(name).length > 0;
        matches.push({
            ats: t.ats,
            slug,
            ...(p.region === 'eu' ? { region: 'eu' as const } : {}),
            jobCount: p.jobCount,
            companyName: p.companyName,
            method,
            confidence: method === 'probe' ? (nameMatch ? 'medium' : 'low') : 'high',
            source,
        });
        return true;
    };

    try {
        // 1. The input itself is an ATS URL.
        const direct = url ? detectAtsFromUrl(url) : null;
        if (direct && url) await verify(direct, 'url', url);

        // 2. Careers-page sniffing.
        if (!direct && host) {
            for (const pageUrl of careersPageCandidates(host, url)) {
                let page;
                try {
                    page = await http.get(pageUrl, 'text/html,application/xhtml+xml');
                } catch {
                    continue; // DNS failure / timeout on a guessed URL is expected
                }
                pagesChecked.push(pageUrl);
                if (!isOk(page.status)) continue;
                // Redirected straight onto an ATS board (careers.acme.com → jobs.lever.co/acme)?
                const redirected = page.url !== pageUrl ? detectAtsFromUrl(page.url) : null;
                if (redirected) await verify(redirected, 'careers-page', page.url);
                const sniff = sniffCareersPage(page.body);
                for (const t of sniff.targets.slice(0, 5)) await verify({ ats: t.ats, slug: t.slug, ...(t.region ? { region: t.region } : {}) }, 'careers-page', page.url);
                if (sniff.recruiteeHosted) {
                    const pageHost = new URL(page.url).hostname;
                    if (!pageHost.endsWith('.recruitee.com')) await verify({ ats: 'recruitee', slug: pageHost }, 'careers-page', page.url);
                }
                if (matches.length) break;
            }
        }

        // 3. Probe candidate slugs on every ATS.
        if (!matches.length && opts.probeByName !== false && name) {
            const candidates = candidateSlugs(name, opts.maxCandidates ?? 3);
            const jobs = candidates.flatMap((slug) => atsList.map((ats) => ({ ats, slug })));
            await mapWithConcurrency(jobs, 6, (t) => verify(t, 'probe', 'api'));
        }
    } catch (err) {
        return finish('error', (err as Error).message);
    }
    return finish(matches.length ? 'found' : 'not_found', null);

    function finish(status: DiscoveryResult['status'], error: string | null): DiscoveryResult {
        const rank: Record<Confidence, number> = { high: 0, medium: 1, low: 2 };
        matches.sort((a, b) => rank[a.confidence] - rank[b.confidence] || (b.jobCount ?? -1) - (a.jobCount ?? -1));
        const best = matches[0];
        return {
            input,
            status,
            ats: best?.ats ?? null,
            slug: best?.slug ?? null,
            region: best?.region ?? null,
            jobCount: best?.jobCount ?? null,
            confidence: best?.confidence ?? null,
            method: best?.method ?? null,
            matches,
            pagesChecked,
            error,
            discoveredAt: now(),
        };
    }
}

/** Matches at or above `minConfidence`, as a seed list. */
export function seedFromDiscovery(results: DiscoveryResult[], minConfidence: Confidence = 'medium'): Partial<Record<AtsName, string[]>> {
    const rank: Record<Confidence, number> = { high: 0, medium: 1, low: 2 };
    const out: Partial<Record<AtsName, string[]>> = {};
    for (const r of results) {
        for (const m of r.matches) {
            if (rank[m.confidence] > rank[minConfidence]) continue;
            (out[m.ats] ??= []).push(m.slug);
        }
    }
    return out;
}
