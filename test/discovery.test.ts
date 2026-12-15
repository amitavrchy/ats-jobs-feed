import { describe, expect, it } from 'vitest';
import { detectAtsFromUrl, mergeSeedLists, seedSize, sniffCareersPage, toSeedList } from '../src/discovery/index.js';
import { candidateSlugs, careersPageCandidates, discoverCompany, judgeProbe, nameKey, parseCompanyInput, probeBoard, registrableLabel, seedFromDiscovery } from '../src/discovery/probe.js';
import { parseSlugEntry } from '../src/input.js';
import { fakeHttp } from './fakes.js';

describe('detectAtsFromUrl (extra)', () => {
    it('handles Lever EU, API URLs and script embeds', () => {
        expect(detectAtsFromUrl('https://jobs.eu.lever.co/acme/1')).toEqual({ ats: 'lever', slug: 'acme', region: 'eu' });
        expect(detectAtsFromUrl('https://api.eu.lever.co/v0/postings/acme?mode=json')).toEqual({ ats: 'lever', slug: 'acme', region: 'eu' });
        expect(detectAtsFromUrl('https://boards.greenhouse.io/embed/job_board/js?for=acme')).toEqual({ ats: 'greenhouse', slug: 'acme' });
        expect(detectAtsFromUrl('https://boards-api.greenhouse.io/v1/boards/acme/jobs')).toEqual({ ats: 'greenhouse', slug: 'acme' });
        expect(detectAtsFromUrl('https://apply.workable.com/api/v1/widget/accounts/acme')).toEqual({ ats: 'workable', slug: 'acme' });
    });
    it('ignores non-slug paths', () => {
        expect(detectAtsFromUrl('https://boards.greenhouse.io/embed/job_board/js')).toBeNull();
        expect(detectAtsFromUrl('https://www.recruitee.com/pricing')).toBeNull();
    });
});

describe('sniffCareersPage', () => {
    it('finds links, iframes, script embeds and escaped JSON URLs', () => {
        const html = `
          <a href="https://jobs.lever.co/acme/123">Job</a><a href="https://jobs.lever.co/acme/456">Job</a>
          <iframe src="https://boards.greenhouse.io/embed/job_board?for=acme&amp;b=x"></iframe>
          <script src="https://boards.greenhouse.io/embed/job_board/js?for=acme2"></script>
          <script>var u = "https:\\/\\/jobs.ashbyhq.com\\/acme3";</script>`;
        const r = sniffCareersPage(html);
        expect(r.targets.map((t) => `${t.ats}/${t.slug}`)).toEqual(['lever/acme', 'greenhouse/acme', 'greenhouse/acme2', 'ashby/acme3']);
        expect(r.targets[0]?.hits).toBe(2);
    });
    it('is safe on empty input and flags Recruitee-hosted sites', () => {
        expect(sniffCareersPage(null)).toEqual({ targets: [], recruiteeHosted: false });
        expect(sniffCareersPage('<script src="https://d1.recruiteecdn.com/x.js"></script>').recruiteeHosted).toBe(true);
    });
});

describe('name helpers', () => {
    it('candidateSlugs / nameKey / registrableLabel / parseCompanyInput', () => {
        expect(candidateSlugs('Acme Corp, Inc.')[0]).toBe('acme');
        expect(candidateSlugs('Hugging Face')).toContain('huggingface');
        expect(candidateSlugs('Hugging Face')).toContain('hugging-face');
        expect(nameKey('Acme, Inc.')).toBe('acme');
        expect(registrableLabel('careers.acme.co.uk')).toBe('acme');
        expect(registrableLabel('www.ramp.com')).toBe('ramp');
        expect(parseCompanyInput('ramp.com')).toMatchObject({ host: 'ramp.com', name: 'ramp' });
        expect(parseCompanyInput('Hugging Face')).toEqual({ host: null, url: null, name: 'Hugging Face' });
        expect(careersPageCandidates('acme.com', 'https://acme.com/c')[0]).toBe('https://acme.com/c');
    });
});

describe('judgeProbe', () => {
    it('recognises existing boards per ATS and rejects empties', () => {
        expect(judgeProbe('greenhouse', { jobs: [{ company_name: 'Acme' }] }, '').exists).toBe(true);
        expect(judgeProbe('greenhouse', { error: 'x' }, '').exists).toBe(false);
        expect(judgeProbe('lever', [], 'https://api.eu.lever.co/v0/postings/x')).toMatchObject({ exists: true, region: 'eu' });
        expect(judgeProbe('lever', { ok: false }, '').exists).toBe(false);
        expect(judgeProbe('smartrecruiters', { totalFound: 0, content: [] }, '').exists).toBe(false);
        expect(judgeProbe('smartrecruiters', { totalFound: 5, content: [{ company: { name: 'Bosch', identifier: 'BoschGroup' } }] }, '')).toMatchObject({ exists: true, canonicalSlug: 'BoschGroup' });
        expect(judgeProbe('workable', { name: 'HF', jobs: [] }, '')).toMatchObject({ exists: true, companyName: 'HF' });
        expect(judgeProbe('recruitee', { offers: [{ mailbox_email: 'job.x@bunq.recruitee.com' }] }, '').canonicalSlug).toBe('bunq');
        expect(judgeProbe('ashby', null, '').exists).toBe(false);
    });
});

describe('discoverCompany (fake network)', () => {
    it('probes by name across ATSs and picks the matching board', async () => {
        const { http } = fakeHttp([
            ['boards-api.greenhouse.io/v1/boards/acme/', { body: { jobs: [{ company_name: 'Acme' }] } }],
            ['api.eu.lever.co/v0/postings/acme', { body: [{ id: 1 }] }],
        ]);
        const r = await discoverCompany(http, 'Acme', { now: () => 'T' });
        expect(r.status).toBe('found');
        expect(r.matches.map((m) => `${m.ats}/${m.slug}/${m.region ?? ''}/${m.confidence}`)).toEqual(['greenhouse/acme//medium', 'lever/acme/eu/medium']);
        expect(r.discoveredAt).toBe('T');
    });
    it('reports not_found and honours probeByName=false', async () => {
        const { http, calls } = fakeHttp([]);
        expect((await discoverCompany(http, 'Nope Inc')).status).toBe('not_found');
        const n = calls.length;
        expect((await discoverCompany(http, 'Nope Inc', { probeByName: false })).status).toBe('not_found');
        expect(calls.length).toBe(n);
    });
    it('sniffs a careers page and verifies the board (high confidence)', async () => {
        const { http } = fakeHttp([
            ['https://acme.test/careers', { body: '<a href="https://jobs.lever.co/acme-labs/1">x</a>', headers: { 'content-type': 'text/html' } }],
            ['api.lever.co/v0/postings/acme-labs', { body: [{ id: 1 }, { id: 2 }] }],
        ]);
        const r = await discoverCompany(http, 'https://acme.test/careers');
        expect(r).toMatchObject({ status: 'found', ats: 'lever', slug: 'acme-labs', confidence: 'high', method: 'careers-page', jobCount: 2 });
    });
    it('verifies a direct ATS URL', async () => {
        const { http } = fakeHttp([['api.ashbyhq.com/posting-api/job-board/ramp', { body: { jobs: [{}, {}, {}] } }]]);
        const r = await discoverCompany(http, 'https://jobs.ashbyhq.com/ramp');
        expect(r).toMatchObject({ ats: 'ashby', slug: 'ramp', method: 'url', jobCount: 3 });
    });
    it('never throws on network errors', async () => {
        const { http } = fakeHttp([['', new Error('down')]], { maxRetries: 0 });
        const r = await discoverCompany(http, 'Acme');
        expect(r.status).toBe('not_found');
    });
    it('probeBoard falls back from Lever US to EU', async () => {
        const { http } = fakeHttp([['api.eu.lever.co', { body: [] }]]);
        expect(await probeBoard(http, { ats: 'lever', slug: 'x' })).toMatchObject({ exists: true, region: 'eu', jobCount: 0 });
    });
});

describe('seed list helpers', () => {
    it('merges case-insensitively and builds seeds from discovery', () => {
        const m = mergeSeedLists({ greenhouse: ['Acme', 'b'] }, { greenhouse: ['acme', 'c'], lever: ['x'] });
        expect(m).toEqual({ greenhouse: ['Acme', 'b', 'c'], lever: ['x'] });
        expect(seedSize(m)).toBe(4);
        expect(toSeedList({ greenhouse: ['a', 1, ' '], bogus: ['z'] })).toEqual({ greenhouse: ['a'] });
        const seed = seedFromDiscovery([{ matches: [{ ats: 'ashby', slug: 'a', confidence: 'low' }, { ats: 'lever', slug: 'b', confidence: 'high' }] } as never], 'medium');
        expect(seed).toEqual({ lever: ['b'] });
    });
});

describe('parseSlugEntry', () => {
    it('handles Lever regions, URLs and Recruitee custom domains', () => {
        expect(parseSlugEntry('lever', 'eu:acme')).toEqual({ ats: 'lever', slug: 'acme', region: 'eu' });
        expect(parseSlugEntry('lever', 'https://jobs.eu.lever.co/acme')).toEqual({ ats: 'lever', slug: 'acme', region: 'eu' });
        expect(parseSlugEntry('recruitee', 'https://careers.acme.com/o/x')).toEqual({ ats: 'recruitee', slug: 'careers.acme.com' });
        expect(parseSlugEntry('recruitee', 'jobs.acme.com')).toEqual({ ats: 'recruitee', slug: 'jobs.acme.com' });
        expect(parseSlugEntry('greenhouse', ' ')).toBeNull();
    });
});
