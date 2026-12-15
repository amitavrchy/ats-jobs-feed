import { htmlToText, locationFromParts, normalizeEmploymentType, str, toIsoDate } from '../normalize/index.js';
import type { AtsAdapter, JobDraft } from '../types.js';
import { asArray, asRecord, finishDraft } from './common.js';

/**
 * SmartRecruiters Posting API — https://developers.smartrecruiters.com/docs/posting-api
 * List:   GET https://api.smartrecruiters.com/v1/companies/{slug}/postings?limit=100&offset=N  (paginated)
 * Detail: GET https://api.smartrecruiters.com/v1/companies/{slug}/postings/{id}  → jobAd.sections.* (HTML)
 *
 * The list has no descriptions; the crawler calls `detailUrl` per job (rate-limited) and
 * merges the sections via `mergeDetail`. NB: unknown company identifiers return
 * `200 {"totalFound":0,"content":[]}`, not 404 — indistinguishable from an empty board.
 */
const PAGE = 100;
const API = 'https://api.smartrecruiters.com/v1/companies';
const SECTION_ORDER = ['companyDescription', 'jobDescription', 'qualifications', 'additionalInformation'];

/** Build description HTML from `jobAd.sections`. */
export function smartRecruitersSectionsHtml(body: unknown): string | null {
    const sections = asRecord(asRecord(asRecord(body).jobAd).sections);
    const parts: string[] = [];
    for (const key of SECTION_ORDER) {
        const s = asRecord(sections[key]);
        const text = str(s.text);
        if (!text) continue;
        const title = str(s.title);
        parts.push(title ? `<h3>${title}</h3>\n${text}` : text);
    }
    return parts.length ? parts.join('\n') : null;
}

export const smartrecruiters: AtsAdapter = {
    ats: 'smartrecruiters',
    listUrl: (slug) => `${API}/${encodeURIComponent(slug)}/postings?limit=${PAGE}&offset=0`,
    nextPageUrl(body, currentUrl) {
        const b = asRecord(body);
        const offset = Number(b.offset ?? 0);
        const limit = Number(b.limit ?? PAGE);
        const total = Number(b.totalFound ?? 0);
        if (!asArray(b.content).length || !(limit > 0) || offset + limit >= total) return null;
        const u = new URL(currentUrl);
        u.searchParams.set('offset', String(offset + limit));
        u.searchParams.set('limit', String(limit));
        return u.toString();
    },
    parse(body, slug) {
        return asArray(asRecord(body).content).map((j): JobDraft => {
            const loc = asRecord(j.location);
            const remote = loc.remote === true;
            const structured = locationFromParts({ city: str(loc.city), region: str(loc.region), country: str(loc.country), remote });
            // fullLocation looks like "Vecsés, , Hungary" — keep it as the display string, minus empty parts.
            const full = str(loc.fullLocation)?.split(',').map((p) => p.trim()).filter(Boolean).join(', ') || null;
            const location = structured ? { ...structured, raw: full ?? structured.raw } : null;
            const companyId = str(asRecord(j.company).identifier) ?? slug;
            return finishDraft({
                ats: 'smartrecruiters',
                company: slug,
                sourceId: String(j.id),
                title: str(j.name) ?? '',
                location: location?.raw ?? null,
                locations: location ? [location] : [],
                remote,
                workplaceType: remote ? 'remote' : loc.hybrid === true ? 'hybrid' : null,
                department: str(asRecord(j.department).label) ?? str(asRecord(j.function).label),
                employmentType: normalizeEmploymentType(asRecord(j.typeOfEmployment).label),
                salary: null,
                url: `https://jobs.smartrecruiters.com/${companyId}/${j.id}`,
                applyUrl: null,
                postedAt: toIsoDate(j.releasedDate),
                updatedAt: null,
                description: null,
                descriptionHtml: null,
            });
        });
    },
    detailUrl: (draft, slug) => `${API}/${encodeURIComponent(slug)}/postings/${encodeURIComponent(draft.sourceId)}`,
    mergeDetail(draft, body) {
        const html = smartRecruitersSectionsHtml(body);
        if (!html) return draft;
        // `url` is deliberately kept from the list (it is part of the content hash and must stay stable).
        return finishDraft({
            ...draft,
            description: htmlToText(html),
            descriptionHtml: html,
            applyUrl: str(asRecord(body).applyUrl) ?? draft.applyUrl,
        });
    },
};
