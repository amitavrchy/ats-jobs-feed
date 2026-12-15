import type { AtsName, CompanyTarget } from '../types.js';

/** Rule-based detection of ATS + board slug from careers / job / API URLs (pure). */

type Rule = { ats: AtsName; re: RegExp; region?: 'eu' };

const URL_RULES: Rule[] = [
    { ats: 'greenhouse', re: /boards-api\.greenhouse\.io\/v1\/boards\/([\w-]+)/i },
    { ats: 'greenhouse', re: /greenhouse\.io\/embed\/job_(?:board|app)(?:\/js)?\?(?:[^"'\s<>]*?&(?:amp;)?)?for=([\w-]+)/i },
    { ats: 'greenhouse', re: /(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/([\w-]+)/i },
    { ats: 'lever', re: /api\.eu\.lever\.co\/v0\/postings\/([\w.-]+)/i, region: 'eu' },
    { ats: 'lever', re: /jobs\.eu\.lever\.co\/([\w.-]+)/i, region: 'eu' },
    { ats: 'lever', re: /api\.lever\.co\/v0\/postings\/([\w.-]+)/i },
    { ats: 'lever', re: /jobs\.lever\.co\/([\w.-]+)/i },
    { ats: 'ashby', re: /api\.ashbyhq\.com\/posting-api\/job-board\/([\w.%-]+)/i },
    { ats: 'ashby', re: /jobs\.ashbyhq\.com\/([\w.%-]+)/i },
    { ats: 'smartrecruiters', re: /api\.smartrecruiters\.com\/v1\/companies\/([\w-]+)/i },
    { ats: 'smartrecruiters', re: /(?:jobs|careers)\.smartrecruiters\.com\/(?:oneclick-ui\/company\/)?([\w-]+)/i },
    { ats: 'workable', re: /apply\.workable\.com\/(?:api\/v\d\/(?:widget\/)?accounts\/)?([\w-]+)/i },
    { ats: 'workable', re: /\/\/(?!www\.|apply\.|jobs\.|careers-page\.|resources\.|help\.)([\w-]+)\.workable\.com/i },
    { ats: 'recruitee', re: /\/\/(?!www\.|api\.|app\.|blog\.|help\.|support\.|careers\.|status\.)([\w-]+)\.recruitee\.com/i },
];

/** Path segments that are never board slugs. */
const NOT_SLUGS = new Set(['embed', 'api', 'v1', 'v0', 'j', 'js', 'jobs', 'assets', 'static', 'widget', 'oneclick-ui', 'careers', 'static-files', 'favicon.ico', 'robots.txt']);

/** Detect ATS + board slug from a careers/job URL. Returns null for unknown URLs. */
export function detectAtsFromUrl(url: string): CompanyTarget | null {
    for (const { ats, re, region } of URL_RULES) {
        const m = url.match(re);
        if (!m?.[1] || NOT_SLUGS.has(m[1].toLowerCase())) continue;
        let slug: string;
        try {
            slug = decodeURIComponent(m[1]);
        } catch {
            slug = m[1];
        }
        return region ? { ats, slug, region } : { ats, slug };
    }
    return null;
}
