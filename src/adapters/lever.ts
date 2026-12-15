import { htmlToText, normalizeEmploymentType, normalizeSalary, normalizeWorkplaceType, parseLocations, str, toIsoDate } from '../normalize/index.js';
import type { AtsAdapter, JobDraft, LeverRegion } from '../types.js';
import { asArray, asRecord, finishDraft } from './common.js';

/**
 * Lever Postings API — https://github.com/lever/postings-api
 * GET https://api.lever.co/v0/postings/{slug}?mode=json      (US data centre, returns all postings)
 * GET https://api.eu.lever.co/v0/postings/{slug}?mode=json   (EU data centre)
 *
 * Unknown boards return 404 `{"ok":false,"error":"Document not found"}`, an existing board
 * with no openings returns `[]`. Without an explicit region we try US first and fall back
 * to EU on 404 (see `fallbackListUrls`).
 */
const HOSTS: Record<LeverRegion, string> = { us: 'https://api.lever.co', eu: 'https://api.eu.lever.co' };

export const leverListUrl = (slug: string, region: LeverRegion = 'us') =>
    `${HOSTS[region]}/v0/postings/${encodeURIComponent(slug)}?mode=json`;

export const lever: AtsAdapter = {
    ats: 'lever',
    listUrl: (slug, target) => leverListUrl(slug, target?.region ?? 'us'),
    fallbackListUrls: (slug, target) => (target?.region ? [] : [leverListUrl(slug, 'eu')]),
    parse(body, slug) {
        return asArray(body).map((j): JobDraft => {
            const cat = asRecord(j.categories);
            const allLocations = Array.isArray(cat.allLocations) ? (cat.allLocations as unknown[]).map(str) : [];
            const lists = asArray(j.lists);
            const html = [
                str(j.description),
                ...lists.map((l) => `<h3>${l.text ?? ''}</h3><ul>${l.content ?? ''}</ul>`),
                str(j.salaryDescription),
                str(j.additional),
            ].filter(Boolean).join('\n') || null;
            const sr = j.salaryRange ? asRecord(j.salaryRange) : null;
            const locations = parseLocations(allLocations.length ? allLocations : [str(cat.location)]);
            // Lever gives the primary posting country as ISO2; use it when the string parser could not.
            const country = str(j.country)?.toUpperCase() ?? null;
            if (country && /^[A-Z]{2}$/.test(country) && locations[0] && !locations[0].country) {
                locations[0] = { ...locations[0], country };
            }
            return finishDraft({
                ats: 'lever',
                company: slug,
                sourceId: String(j.id),
                title: str(j.text) ?? '',
                location: str(cat.location),
                locations,
                remote: false,
                workplaceType: normalizeWorkplaceType(j.workplaceType),
                department: str(cat.department) ?? str(cat.team),
                employmentType: normalizeEmploymentType(cat.commitment),
                salary: sr
                    ? normalizeSalary({ min: sr.min, max: sr.max, currency: sr.currency, period: sr.interval, raw: str(j.salaryDescriptionPlain)?.slice(0, 500) ?? null })
                    : null,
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
