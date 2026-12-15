import { decodeEntities, htmlToText, parseLocations, str, toIsoDate } from '../normalize/index.js';
import type { AtsAdapter, JobDraft } from '../types.js';
import { asArray, asRecord, finishDraft } from './common.js';

/**
 * Greenhouse Job Board API — https://developers.greenhouse.io/job-board.html
 * GET https://boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=true  (no pagination)
 * TODO: pay ranges are only on the per-job endpoint (?pay_transparency=true); optional detail fetch.
 */
export const greenhouse: AtsAdapter = {
    ats: 'greenhouse',
    listUrl: (slug) => `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs?content=true`,
    parse(body, slug) {
        return asArray(asRecord(body).jobs).map((j): JobDraft => {
            const html = typeof j.content === 'string' ? decodeEntities(j.content) : null;
            const offices = asArray(j.offices).map((o) => str(o.location) ?? str(o.name));
            const locations = parseLocations([str(asRecord(j.location).name), ...offices]);
            return finishDraft({
                ats: 'greenhouse',
                company: slug,
                sourceId: String(j.id),
                title: str(j.title) ?? '',
                location: str(asRecord(j.location).name),
                locations,
                remote: false,
                workplaceType: null,
                department: str(asArray(j.departments)[0]?.name),
                employmentType: null, // TODO: map from j.metadata when boards expose it
                salary: null,
                url: str(j.absolute_url) ?? `https://job-boards.greenhouse.io/${slug}/jobs/${j.id}`,
                applyUrl: str(j.absolute_url),
                postedAt: toIsoDate(j.first_published),
                updatedAt: toIsoDate(j.updated_at),
                description: htmlToText(html),
                descriptionHtml: html,
            });
        });
    },
};
