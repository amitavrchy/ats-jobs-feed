import { describe, expect, it } from 'vitest';
import { detectAtsFromUrl, loadSeedCompanies } from '../src/discovery/index.js';
import { buildTargets, resolveInput } from '../src/input.js';
import { runPipeline } from '../src/pipeline.js';
import { ADAPTERS } from '../src/adapters/index.js';
import { fixture, NOW } from './helpers.js';

describe('detectAtsFromUrl', () => {
    it.each([
        ['https://boards.greenhouse.io/airbnb', 'greenhouse', 'airbnb'],
        ['https://job-boards.greenhouse.io/stripe/jobs/123', 'greenhouse', 'stripe'],
        ['https://boards.greenhouse.io/embed/job_board?for=figma', 'greenhouse', 'figma'],
        ['https://jobs.lever.co/spotify/abc-123', 'lever', 'spotify'],
        ['https://jobs.ashbyhq.com/ramp', 'ashby', 'ramp'],
        ['https://jobs.smartrecruiters.com/Visa/7440001', 'smartrecruiters', 'Visa'],
        ['https://apply.workable.com/huggingface/', 'workable', 'huggingface'],
        ['https://bunq.recruitee.com/o/some-job', 'recruitee', 'bunq'],
    ])('%s', (url, ats, slug) => {
        expect(detectAtsFromUrl(url)).toEqual({ ats, slug });
    });
    it('returns null for unknown URLs', () => {
        expect(detectAtsFromUrl('https://example.com/careers')).toBeNull();
    });
});

describe('input + seed list', () => {
    it('loads the bundled seed list', async () => {
        const seed = await loadSeedCompanies();
        expect(seed.greenhouse?.length).toBeGreaterThan(0);
        expect(Object.keys(seed).sort()).toEqual(['ashby', 'greenhouse', 'lever', 'recruitee', 'smartrecruiters', 'workable']);
    });
    it('applies defaults and builds unique targets', () => {
        const input = resolveInput({ greenhouse: ['Acme', 'acme', ' '], companyUrls: ['https://jobs.lever.co/acme', 'https://nope.example'], outputFormat: 'bogus' });
        expect(input.outputFormat).toBe('both');
        expect(input.changeDetection).toBe(true);
        const { targets, unknownUrls } = buildTargets(input);
        expect(targets).toEqual([{ ats: 'greenhouse', slug: 'Acme' }, { ats: 'lever', slug: 'acme' }]);
        expect(unknownUrls).toEqual(['https://nope.example']);
    });
});

describe('runPipeline (end-to-end on fixtures)', () => {
    it('produces dataset items, XML and state; second run reports only changes', () => {
        const drafts = ADAPTERS.greenhouse.parse(fixture('greenhouse'), 'acme');
        const input = resolveInput({ includeUnchanged: false });
        const scrapedCompanies = new Set(['greenhouse:acme']);
        const r1 = runPipeline(drafts, null, input, { now: NOW, scrapedCompanies });
        expect(r1.items).toHaveLength(2);
        expect(r1.xml?.match(/<job>/g)).toHaveLength(2);
        const r2 = runPipeline(drafts.slice(0, 1), r1.state, input, { now: NOW, scrapedCompanies });
        expect(r2.items.map((j) => j.changeType)).toEqual(['expired']);
        expect(r2.stats).toMatchObject({ unchanged: 1, expired: 1 });
    });
});
