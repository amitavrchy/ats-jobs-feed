import { decodeEntities } from '../normalize/text.js';
import { companyKey, type CompanyTarget } from '../types.js';
import { detectAtsFromUrl } from './detect.js';

/**
 * Careers-page sniffing (pure): find ATS boards referenced by a page's HTML through
 * links, iframes, script embeds (e.g. `boards.greenhouse.io/embed/job_board/js?for=acme`)
 * or JSON blobs with escaped URLs. Also flags Recruitee-hosted custom domains, which
 * serve `/api/offers/` on the page's own host.
 */

export interface SniffResult {
    /** Unique boards, most-referenced first. */
    targets: (CompanyTarget & { hits: number })[];
    /** The page itself looks like a Recruitee-hosted careers site (custom domain). */
    recruiteeHosted: boolean;
}

const ATS_URL_RE = /(?:https?:)?\/\/[a-z0-9.-]*(?:greenhouse\.io|lever\.co|ashbyhq\.com|smartrecruiters\.com|workable\.com|recruitee\.com)[^\s"'<>)\\`]*/gi;
const RECRUITEE_HOSTED_RE = /recruiteecdn\.com|recruitee-main|data-recruitee|window\.recruitee|"recruitee":/i;

export function sniffCareersPage(html: string | null | undefined): SniffResult {
    if (!html) return { targets: [], recruiteeHosted: false };
    // Unescape JSON-embedded URLs (`https:\/\/jobs.lever.co\/acme`) and HTML entities (&amp;).
    const text = decodeEntities(html.replace(/\\\//g, '/').replace(/\\u002F/gi, '/'));
    const counts = new Map<string, CompanyTarget & { hits: number }>();
    for (const m of text.matchAll(ATS_URL_RE)) {
        const raw = m[0].startsWith('//') ? `https:${m[0]}` : m[0];
        const t = detectAtsFromUrl(raw);
        if (!t) continue;
        // Lever/Workable slugs are lowercase; normalise so "Acme" and "acme" count together.
        const key = companyKey(t) + (t.region ?? '');
        const prev = counts.get(key);
        if (prev) prev.hits++;
        else counts.set(key, { ...t, hits: 1 });
    }
    const targets = [...counts.values()].sort((a, b) => b.hits - a.hits);
    return { targets, recruiteeHosted: RECRUITEE_HOSTED_RE.test(text) };
}
