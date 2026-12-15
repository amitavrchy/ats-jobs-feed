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
        expect(ADAPTERS.greenhouse.listUrl('acme')).toBe('https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true&pay_transparency=true');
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

import { greenhousePayFromContent, greenhousePayRanges } from '../src/adapters/greenhouse.js';
import { leverListUrl } from '../src/adapters/lever.js';
import { isRecruiteeCustomDomain, recruiteeBaseUrl, recruiteeSubdomainFromOffers } from '../src/adapters/recruitee.js';
import { smartRecruitersSectionsHtml, smartrecruiters } from '../src/adapters/smartrecruiters.js';

describe('adapter features', () => {
    it('greenhouse: structured pay_input_ranges → salary', () => {
        const s = greenhousePayRanges([{ min_cents: 15000000, max_cents: 20000000, currency_type: 'USD', title: 'Annual salary', blurb: null }]);
        expect(s).toMatchObject({ min: 150000, max: 200000, currency: 'USD', period: 'year' });
        expect(greenhousePayRanges(undefined)).toBeNull();
        expect(greenhousePayRanges([])).toBeNull();
    });
    it('greenhouse: pay range parsed from rendered content, and used by parse()', () => {
        const html = '<div class="pay-input"><div class="title">Zone A</div><div class="pay-range"><span>$120,000</span><span class="divider">&mdash;</span><span>$160,000 USD</span></div></div>';
        expect(greenhousePayFromContent(html)).toMatchObject({ min: 120000, max: 160000, currency: 'USD' });
        expect(greenhousePayFromContent('<p>none</p>')).toBeNull();
        const jobs = ADAPTERS.greenhouse.parse({ jobs: [{ id: 1, title: 'T', absolute_url: 'https://x/1', content: html.replace(/</g, '&lt;').replace(/>/g, '&gt;'), pay_input_ranges: [{ min_cents: 100000, max_cents: 200000, currency_type: 'EUR', title: 'Annual' }] }] }, 'acme');
        expect(jobs[0]?.salary).toMatchObject({ min: 1000, max: 2000, currency: 'EUR' });
    });
    it('lever: EU url and fallback behaviour', () => {
        expect(leverListUrl('acme', 'eu')).toBe('https://api.eu.lever.co/v0/postings/acme?mode=json');
        expect(ADAPTERS.lever.listUrl('acme', { region: 'eu' })).toContain('api.eu.lever.co');
        expect(ADAPTERS.lever.fallbackListUrls?.('acme', {})).toEqual([leverListUrl('acme', 'eu')]);
        expect(ADAPTERS.lever.fallbackListUrls?.('acme', { region: 'us' })).toEqual([]);
    });
    it('recruitee: custom domains', () => {
        expect(isRecruiteeCustomDomain('jobs.acme.com')).toBe(true);
        expect(recruiteeBaseUrl('bunq')).toBe('https://bunq.recruitee.com');
        expect(recruiteeBaseUrl('https://Jobs.Acme.com/x')).toBe('https://jobs.acme.com');
        expect(ADAPTERS.recruitee.listUrl('jobs.acme.com')).toBe('https://jobs.acme.com/api/offers/');
        expect(recruiteeSubdomainFromOffers({ offers: [{ mailbox_email: 'job.1@bunq.recruitee.com' }] })).toBe('bunq');
        expect(recruiteeSubdomainFromOffers({})).toBeNull();
    });
    it('smartrecruiters: detail sections merge', () => {
        const detail = { applyUrl: 'https://apply', jobAd: { sections: { companyDescription: { title: 'Us', text: '<p>About</p>' }, jobDescription: { title: 'Role', text: '<p>Build</p>' } } } };
        expect(smartRecruitersSectionsHtml(detail)).toContain('<h3>Role</h3>');
        expect(smartRecruitersSectionsHtml({})).toBeNull();
        const [draft] = smartrecruiters.parse({ content: [{ id: '1', name: 'X', location: { city: 'Rome', country: 'it' } }] }, 'Acme');
        const merged = smartrecruiters.mergeDetail?.(draft!, detail);
        expect(merged?.description).toContain('Build');
        expect(merged?.url).toBe(draft?.url);
        expect(smartrecruiters.mergeDetail?.(draft!, null)).toEqual(draft);
    });
    it('all adapters tolerate garbage', () => {
        for (const a of Object.values(ADAPTERS)) {
            expect(a.parse(null, 'x')).toEqual([]);
            expect(a.parse('str', 'x')).toEqual([]);
            expect(a.parse({ jobs: 5, offers: 5, content: 5 }, 'x')).toEqual([]);
        }
    });
});
