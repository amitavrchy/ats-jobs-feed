import { htmlToText, locationFromParts, normalizeEmploymentType, normalizeSalary, parseLocations, str, toIsoDate } from '../normalize/index.js';
import type { AtsAdapter, JobDraft } from '../types.js';
import { asArray, asRecord, finishDraft } from './common.js';

/**
 * Recruitee Careers Site API — https://docs.recruitee.com/reference/offers
 * GET https://{slug}.recruitee.com/api/offers/
 * TODO: companies on custom domains (careers.example.com) — resolve slug via discovery.
 */
export const recruitee: AtsAdapter = {
    ats: 'recruitee',
    listUrl: (slug) => `https://${encodeURIComponent(slug)}.recruitee.com/api/offers/`,
    parse(body, slug) {
        return asArray(asRecord(body).offers)
            .filter((o) => !o.status || o.status === 'published')
            .map((o): JobDraft => {
                const remote = o.remote === true;
                const structured = locationFromParts({ city: o.city, region: o.state_name, country: o.country_code ?? o.country, remote });
                const locations = structured ? [structured] : parseLocations([str(o.location)]);
                const html = [str(o.description), str(o.requirements)].filter(Boolean).join('\n') || null;
                const s = o.salary ? asRecord(o.salary) : null;
                return finishDraft({
                    ats: 'recruitee',
                    company: slug,
                    sourceId: String(o.id),
                    title: str(o.title) ?? '',
                    location: str(o.location) ?? structured?.raw ?? null,
                    locations,
                    remote,
                    workplaceType: remote ? 'remote' : o.hybrid === true ? 'hybrid' : o.on_site === true ? 'onsite' : null,
                    department: str(o.department),
                    employmentType: normalizeEmploymentType(o.employment_type_code),
                    salary: s ? normalizeSalary({ min: s.min, max: s.max, currency: s.currency, period: s.period }) : null,
                    url: str(o.careers_url) ?? `https://${slug}.recruitee.com/o/${o.slug ?? o.id}`,
                    applyUrl: str(o.careers_apply_url),
                    postedAt: toIsoDate(o.published_at ?? o.created_at),
                    updatedAt: toIsoDate(o.updated_at),
                    description: htmlToText(html),
                    descriptionHtml: html,
                });
            });
    },
};
