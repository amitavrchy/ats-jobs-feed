import { readFileSync } from 'node:fs';
import { finalizeJob } from '../src/core/job.js';
import type { Job, JobDraft } from '../src/types.js';

export const fixture = (name: string): unknown =>
    JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));

export const NOW = '2026-12-01T00:00:00.000Z';

export function makeJob(overrides: Partial<JobDraft> = {}): Job {
    const draft: JobDraft = {
        ats: 'greenhouse',
        company: 'acme',
        sourceId: '1',
        title: 'Engineer',
        location: 'Berlin, Germany',
        locations: [{ raw: 'Berlin, Germany', city: 'Berlin', region: null, country: 'DE', remote: false }],
        remote: false,
        workplaceType: null,
        department: 'Engineering',
        employmentType: 'full_time',
        salary: null,
        url: 'https://example.com/jobs/1',
        applyUrl: null,
        postedAt: '2026-11-01T00:00:00.000Z',
        updatedAt: null,
        description: 'Do things.',
        descriptionHtml: '<p>Do things.</p>',
        ...overrides,
    };
    return finalizeJob(draft, NOW);
}
