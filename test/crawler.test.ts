import { describe, expect, it } from 'vitest';
import { crawlTargets, type CrawlOptions } from '../src/crawler.js';
import { fakeHttp, type Reply } from './fakes.js';
import { fixture } from './helpers.js';

const base = (http: CrawlOptions['http']): CrawlOptions => ({ http, maxConcurrency: 2, detailConcurrency: 2, fetchDetails: true, maxJobsPerCompany: 0 });
const lever = [{ id: 'a1', text: 'Dev', hostedUrl: 'https://jobs.lever.co/x/a1', categories: { location: 'Berlin, Germany' } }];

describe('crawlTargets', () => {
    it('falls back from Lever US 404 to EU', async () => {
        const { http, calls } = fakeHttp([['api.eu.lever.co', { body: lever }]]);
        const r = await crawlTargets([{ ats: 'lever', slug: 'x' }], base(http));
        expect(r.boards[0]).toMatchObject({ status: 'ok', region: 'eu', jobs: 1 });
        expect(calls[0]).toContain('api.lever.co');
        expect(r.succeeded.has('lever:x')).toBe(true);
    });
    it('does not try EU when region is pinned to us', async () => {
        const { http, calls } = fakeHttp([]);
        const r = await crawlTargets([{ ats: 'lever', slug: 'x', region: 'us' }], base(http));
        expect(r.boards[0]?.status).toBe('not_found');
        expect(calls).toHaveLength(1);
        expect(r.succeeded.size).toBe(0);
    });
    it('treats an empty board as success with zero jobs', async () => {
        const { http } = fakeHttp([['api.lever.co', { body: [] }]]);
        const r = await crawlTargets([{ ats: 'lever', slug: 'x' }], base(http));
        expect(r.boards[0]?.status).toBe('empty');
        expect(r.succeeded.has('lever:x')).toBe(true);
    });
    it('marks 5xx boards failed (no expiry) and keeps going with other boards', async () => {
        const { http } = fakeHttp([
            ['boards-api.greenhouse.io/v1/boards/bad', { status: 500 }],
            ['api.lever.co', { body: lever }],
        ], { maxRetries: 1 });
        const r = await crawlTargets([{ ats: 'greenhouse', slug: 'bad' }, { ats: 'lever', slug: 'x' }], base(http));
        expect(r.boards.map((b) => b.status)).toEqual(['failed', 'ok']);
        expect(r.failed.has('greenhouse:bad')).toBe(true);
        expect(r.drafts).toHaveLength(1);
    });
    it('paginates SmartRecruiters and merges detail descriptions', async () => {
        const item = (id: string) => ({ id, name: `Job ${id}`, location: { city: 'Berlin', country: 'de' }, releasedDate: '2026-01-01T00:00:00Z' });
        const page = (offset: number, ids: string[]): Reply => ({ body: { offset, limit: 2, totalFound: 3, content: ids.map(item) } });
        const detail: Reply = { body: { jobAd: { sections: { jobDescription: { title: 'Desc', text: '<p>Hello world</p>' } } } } };
        const { http, calls } = fakeHttp([
            ['offset=2', page(2, ['3'])],
            ['postings?limit', page(0, ['1', '2'])],
            ['/postings/', detail],
        ]);
        const r = await crawlTargets([{ ats: 'smartrecruiters', slug: 'Acme' }], base(http));
        expect(r.boards[0]).toMatchObject({ status: 'ok', jobs: 3, pages: 2 });
        expect(r.drafts.every((d) => d.description?.includes('Hello world'))).toBe(true);
        expect(calls.filter((c) => /postings\/\d/.test(c))).toHaveLength(3);
    });
    it('detail failures mark jobs incomplete but keep the board', async () => {
        const list: Reply = { body: { offset: 0, limit: 100, totalFound: 1, content: [{ id: '9', name: 'J', location: {} }] } };
        const { http } = fakeHttp([['/postings/9', { status: 500 }], ['postings?limit', list]], { maxRetries: 0 });
        const r = await crawlTargets([{ ats: 'smartrecruiters', slug: 'Acme' }], base(http));
        expect(r.boards[0]?.status).toBe('ok');
        expect(r.incomplete.has('smartrecruiters:acme:9')).toBe(true);
    });
    it('skips detail calls when fetchDetails=false and caps jobs (capped boards do not expire)', async () => {
        const list: Reply = { body: { offset: 0, limit: 100, totalFound: 2, content: [{ id: '1', name: 'A', location: {} }, { id: '2', name: 'B', location: {} }] } };
        const { http, calls } = fakeHttp([['postings?limit', list]]);
        const r = await crawlTargets([{ ats: 'smartrecruiters', slug: 'Acme' }], { ...base(http), fetchDetails: false, maxJobsPerCompany: 1 });
        expect(calls).toHaveLength(1);
        expect(r.drafts).toHaveLength(1);
        expect(r.boards[0]?.truncated).toBe(true);
        expect(r.succeeded.size).toBe(0);
    });
    it('supports Recruitee custom domains', async () => {
        const { http, calls } = fakeHttp([['jobs.acme.com/api/offers', { body: fixture('recruitee') }]]);
        const r = await crawlTargets([{ ats: 'recruitee', slug: 'jobs.acme.com' }], base(http));
        expect(calls[0]).toBe('https://jobs.acme.com/api/offers/');
        expect(r.boards[0]?.status).toBe('ok');
    });
    it('reports invalid JSON as failure', async () => {
        const { http } = fakeHttp([['api.ashbyhq.com', { body: '<html>oops' }]]);
        const r = await crawlTargets([{ ats: 'ashby', slug: 'x' }], base(http));
        expect(r.boards[0]?.status).toBe('failed');
    });
});
