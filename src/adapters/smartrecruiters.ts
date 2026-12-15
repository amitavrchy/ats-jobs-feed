import { locationFromParts, normalizeEmploymentType, parseLocation, str, toIsoDate } from '../normalize/index.js';
import type { AtsAdapter, JobDraft } from '../types.js';
import { asArray, asRecord, finishDraft } from './common.js';

/**
 * SmartRecruiters Posting API — https://developers.smartrecruiters.com/docs/posting-api
 * GET https://api.smartrecruiters.com/v1/companies/{slug}/postings?limit=100&offset=N  (paginated)
 * TODO: descriptions require GET /v1/companies/{slug}/postings/{id} per job — add opt-in detail fetch.
 */
const PAGE = 100;

export const smartrecruiters: AtsAdapter = {
    ats: 'smartrecruiters',
    listUrl: (slug) => `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(slug)}/postings?limit=${PAGE}&offset=0`,
    nextPageUrl(body, currentUrl) {
        const b = asRecord(body);
        const offset = Number(b.offset ?? 0);
        const limit = Number(b.limit ?? PAGE);
        const total = Number(b.totalFound ?? 0);
        if (!asArray(b.content).length || offset + limit >= total) return null;
        const u = new URL(currentUrl);
        u.searchParams.set('offset', String(offset + limit));
        u.searchParams.set('limit', String(limit));
        return u.toString();
    },
    parse(body, slug) {
        return asArray(asRecord(body).content).map((j): JobDraft => {
            const loc = asRecord(j.location);
            const full = str(loc.fullLocation);
            const location = full
                ? { ...parseLocation(full), country: str(loc.country)?.toUpperCase() ?? parseLocation(full).country, remote: loc.remote === true }
                : locationFromParts({ city: loc.city, region: loc.region, country: loc.country, remote: loc.remote === true });
            const companyId = str(asRecord(j.company).identifier) ?? slug;
            return finishDraft({
                ats: 'smartrecruiters',
                company: slug,
                sourceId: String(j.id),
                title: str(j.name) ?? '',
                location: location?.raw ?? null,
                locations: location ? [location] : [],
                remote: loc.remote === true,
                workplaceType: loc.hybrid === true ? 'hybrid' : null,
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
};
