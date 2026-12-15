import { describe, expect, it } from 'vitest';
import { ADAPTERS } from '../src/adapters/index.js';
import { fixture } from './helpers.js';

describe('adapters (fixtures, no network)', () => {
    it('greenhouse', () => {
        const jobs = ADAPTERS.greenhouse.parse(fixture('greenhouse'), 'acme');
        expect(jobs).toHaveLength(2);
        expect(jobs[0]).toMatchObject({
            ats: 'greenhouse', company: 'acme', sourceId: '4012345', title: 'Senior Backend Engineer',
            department: 'Engineering', url: 'https://job-boards.greenhouse.io/acme/jobs/4012345',
            postedAt: '2026-11-01T14:00:00.000Z',
            salary: { min: 150000, max: 190000, currency: 'USD', period: 'year' },
        });
        expect(jobs[0]?.locations[0]).toMatchObject({ city: 'San Francisco', region: 'CA', country: 'US' });
        expect(jobs[0]?.description).toContain('Build APIs.');
        expect(jobs[1]).toMatchObject({ remote: true, workplaceType: 'remote', salary: null });
        expect(ADAPTERS.greenhouse.listUrl('acme')).toBe('https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true');
    });

    it('lever', () => {
        const [job] = ADAPTERS.lever.parse(fixture('lever'), 'acme');
        expect(job).toMatchObject({
            title: 'Product Designer', employmentType: 'full_time', workplaceType: 'hybrid', department: 'Design',
            salary: { min: 70000, max: 85000, currency: 'GBP', period: 'year' }, postedAt: new Date(1764000000000).toISOString(),
        });
        expect(job?.locations.map((l) => l.country)).toEqual(['GB', 'DE']);
        expect(job?.description).toContain('5 years experience');
        expect(ADAPTERS.lever.listUrl('acme')).toBe('https://api.lever.co/v0/postings/acme?mode=json');
    });

    it('ashby (skips unlisted)', () => {
        const jobs = ADAPTERS.ashby.parse(fixture('ashby'), 'acme');
        expect(jobs).toHaveLength(1);
        expect(jobs[0]).toMatchObject({
            employmentType: 'full_time', workplaceType: 'hybrid', department: 'Data',
            salary: { min: 140000, max: 175000, currency: 'USD', period: 'year' },
        });
        expect(jobs[0]?.locations).toHaveLength(2);
        expect(jobs[0]?.locations[1]).toMatchObject({ remote: true, country: 'US' });
    });

    it('smartrecruiters (with pagination)', () => {
        const body = fixture('smartrecruiters');
        const [job] = ADAPTERS.smartrecruiters.parse(body, 'AcmeCorp');
        expect(job).toMatchObject({
            sourceId: '744000012345678', title: 'Warehouse Associate', department: 'Logistics', employmentType: 'full_time',
            url: 'https://jobs.smartrecruiters.com/AcmeCorp/744000012345678',
        });
        expect(job?.locations[0]).toMatchObject({ city: 'Munich', country: 'DE' });
        const first = ADAPTERS.smartrecruiters.listUrl('AcmeCorp');
        const next = ADAPTERS.smartrecruiters.nextPageUrl?.(body, first);
        expect(next).toContain('offset=100');
        expect(ADAPTERS.smartrecruiters.nextPageUrl?.({ offset: 200, limit: 100, totalFound: 250, content: [{}] }, first)).toBeNull();
    });

    it('workable', () => {
        const [job] = ADAPTERS.workable.parse(fixture('workable'), 'acme');
        expect(job).toMatchObject({
            sourceId: 'AB12CD34EF', remote: true, workplaceType: 'remote', employmentType: 'full_time',
            postedAt: '2026-11-15T00:00:00.000Z', salary: { min: 40000, max: 50000, currency: 'EUR', period: 'year' },
        });
        expect(job?.locations[0]).toMatchObject({ city: 'Athens', country: 'GR' });
    });

    it('recruitee', () => {
        const [job] = ADAPTERS.recruitee.parse(fixture('recruitee'), 'acme');
        expect(job).toMatchObject({
            sourceId: '1500001', workplaceType: 'hybrid', employmentType: 'full_time',
            postedAt: '2026-11-12T09:30:00.000Z', salary: { min: 4500, max: 6000, currency: 'EUR', period: 'month' },
            location: 'Amsterdam, Netherlands',
        });
        expect(job?.locations[0]?.country).toBe('NL');
        expect(ADAPTERS.recruitee.listUrl('acme')).toBe('https://acme.recruitee.com/api/offers/');
    });

    it('tolerates garbage payloads', () => {
        for (const adapter of Object.values(ADAPTERS)) {
            expect(adapter.parse(null, 'x')).toEqual([]);
            expect(adapter.parse({ unexpected: true }, 'x')).toEqual([]);
        }
    });
});
