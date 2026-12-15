import { htmlToText, locationFromParts, normalizeEmploymentType, str, toIsoDate } from '../normalize/index.js';
import type { AtsAdapter, JobDraft, Location } from '../types.js';
import { asArray, asRecord, finishDraft } from './common.js';

/**
 * Workable public widget API (no auth).
 * GET https://apply.workable.com/api/v1/widget/accounts/{slug}?details=true
 * TODO: the v3 careers-page API (POST apply.workable.com/api/v3/accounts/{slug}/jobs) is richer; evaluate.
 */
export const workable: AtsAdapter = {
    ats: 'workable',
    listUrl: (slug) => `https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(slug)}?details=true`,
    parse(body, slug) {
        return asArray(asRecord(body).jobs).map((j): JobDraft => {
            const remote = j.telecommuting === true;
            const locs = asArray(j.locations)
                .filter((l) => l.hidden !== true)
                .map((l) => locationFromParts({ city: l.city, region: l.region, country: l.countryCode ?? l.country, remote }))
                .filter((l): l is Location => l !== null);
            if (!locs.length) {
                const l = locationFromParts({ city: j.city, region: j.state, country: j.country, remote });
                if (l) locs.push(l);
            }
            const html = str(j.description);
            const shortcode = String(j.shortcode ?? j.code ?? j.id);
            return finishDraft({
                ats: 'workable',
                company: slug,
                sourceId: shortcode,
                title: str(j.title) ?? '',
                location: locs[0]?.raw ?? null,
                locations: locs,
                remote,
                workplaceType: null,
                department: str(j.department),
                employmentType: normalizeEmploymentType(j.employment_type),
                salary: null,
                url: str(j.url) ?? str(j.shortlink) ?? `https://apply.workable.com/${slug}/j/${shortcode}/`,
                applyUrl: str(j.application_url),
                postedAt: toIsoDate(j.published_on ?? j.created_at),
                updatedAt: null,
                description: htmlToText(html),
                descriptionHtml: html,
            });
        });
    },
};
