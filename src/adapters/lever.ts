import { htmlToText, normalizeEmploymentType, normalizeSalary, normalizeWorkplaceType, parseLocations, str, toIsoDate } from '../normalize/index.js';
import type { AtsAdapter, JobDraft } from '../types.js';
import { asArray, asRecord, finishDraft } from './common.js';

/**
 * Lever Postings API — https://github.com/lever/postings-api
 * GET https://api.lever.co/v0/postings/{slug}?mode=json  (returns all postings)
 * TODO: EU-hosted boards live at api.eu.lever.co — detect & fall back on 404.
 */
export const lever: AtsAdapter = {
    ats: 'lever',
    listUrl: (slug) => `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`,
    parse(body, slug) {
        return asArray(body).map((j): JobDraft => {
            const cat = asRecord(j.categories);
            const allLocations = Array.isArray(cat.allLocations) ? (cat.allLocations as unknown[]).map(str) : [];
            const lists = asArray(j.lists);
            const html = [
                str(j.description),
                ...lists.map((l) => `<h3>${l.text ?? ''}</h3><ul>${l.content ?? ''}</ul>`),
                str(j.additional),
            ].filter(Boolean).join('\n') || null;
            const sr = j.salaryRange ? asRecord(j.salaryRange) : null;
            return finishDraft({
                ats: 'lever',
                company: slug,
                sourceId: String(j.id),
                title: str(j.text) ?? '',
                location: str(cat.location),
                locations: parseLocations(allLocations.length ? allLocations : [str(cat.location)]),
                remote: false,
                workplaceType: normalizeWorkplaceType(j.workplaceType),
                department: str(cat.department) ?? str(cat.team),
                employmentType: normalizeEmploymentType(cat.commitment),
                salary: sr ? normalizeSalary({ min: sr.min, max: sr.max, currency: sr.currency, period: sr.interval }) : null,
                url: str(j.hostedUrl) ?? `https://jobs.lever.co/${slug}/${j.id}`,
                applyUrl: str(j.applyUrl),
                postedAt: toIsoDate(j.createdAt),
                updatedAt: toIsoDate(j.updatedAt),
                description: htmlToText(html),
                descriptionHtml: html,
            });
        });
    },
};
