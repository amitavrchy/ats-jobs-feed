import { createHash } from 'node:crypto';
import type { Job, JobDraft } from '../types.js';

/** Fields that define "the content" of a job. Timestamps are excluded on purpose (noisy). */
export function contentHash(d: JobDraft): string {
    const payload = {
        title: d.title,
        locations: d.locations.map((l) => l.raw).sort(),
        remote: d.remote,
        workplaceType: d.workplaceType,
        department: d.department,
        employmentType: d.employmentType,
        salary: d.salary ? [d.salary.min, d.salary.max, d.salary.currency, d.salary.period] : null,
        url: d.url,
        description: d.description,
    };
    return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export const jobId = (d: Pick<JobDraft, 'ats' | 'company' | 'sourceId'>): string =>
    `${d.ats}:${d.company.toLowerCase()}:${d.sourceId}`;

export function finalizeJob(draft: JobDraft, scrapedAt: string): Job {
    return {
        id: jobId(draft),
        ...draft,
        company: draft.company.toLowerCase(),
        contentHash: contentHash(draft),
        changeType: 'new',
        firstSeenAt: null,
        scrapedAt,
    };
}
