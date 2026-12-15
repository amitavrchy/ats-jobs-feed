import { describe, expect, it } from 'vitest';
import { diffJobs } from '../src/core/diff.js';
import { makeJob, NOW } from './helpers.js';

const scraped = new Set(['greenhouse:acme']);

describe('diffJobs', () => {
    it('marks everything new on the first run', () => {
        const res = diffJobs([makeJob(), makeJob({ sourceId: '2' })], null, { now: NOW, scrapedCompanies: scraped });
        expect(res.jobs.every((j) => j.changeType === 'new' && j.firstSeenAt === NOW)).toBe(true);
        expect(Object.keys(res.state.jobs)).toHaveLength(2);
        expect(res.stats).toEqual({ new: 2, changed: 0, unchanged: 0, expired: 0 });
    });

    it('detects new, changed, unchanged and expired between runs', () => {
        const run1 = diffJobs(
            [makeJob({ sourceId: '1' }), makeJob({ sourceId: '2' }), makeJob({ sourceId: '3' })],
            null,
            { now: '2026-11-01T00:00:00.000Z', scrapedCompanies: scraped },
        );
        const run2 = diffJobs(
            [makeJob({ sourceId: '1' }), makeJob({ sourceId: '2', title: 'Staff Engineer' }), makeJob({ sourceId: '4' })],
            run1.state,
            { now: NOW, scrapedCompanies: scraped },
        );
        const byId = Object.fromEntries(run2.jobs.map((j) => [j.sourceId, j]));
        expect(byId['1']?.changeType).toBe('unchanged');
        expect(byId['1']?.firstSeenAt).toBe('2026-11-01T00:00:00.000Z');
        expect(byId['2']?.changeType).toBe('changed');
        expect(byId['4']?.changeType).toBe('new');
        expect(run2.expired.map((j) => j.sourceId)).toEqual(['3']);
        expect(run2.expired[0]?.changeType).toBe('expired');
        expect(run2.state.jobs['greenhouse:acme:3']).toBeUndefined();
        expect(run2.stats).toEqual({ new: 1, changed: 1, unchanged: 1, expired: 1 });
    });

    it('does not expire jobs of companies that failed to scrape this run', () => {
        const run1 = diffJobs([makeJob({ company: 'other' })], null, { now: NOW, scrapedCompanies: new Set(['greenhouse:other']) });
        const run2 = diffJobs([], run1.state, { now: NOW, scrapedCompanies: new Set() });
        expect(run2.expired).toHaveLength(0);
        expect(Object.keys(run2.state.jobs)).toEqual(['greenhouse:other:1']);
    });

    it('ignores timestamp-only changes (hash excludes timestamps)', () => {
        const run1 = diffJobs([makeJob({ updatedAt: '2026-01-01T00:00:00Z' })], null, { now: NOW, scrapedCompanies: scraped });
        const run2 = diffJobs([makeJob({ updatedAt: '2026-02-01T00:00:00Z' })], run1.state, { now: NOW, scrapedCompanies: scraped });
        expect(run2.jobs[0]?.changeType).toBe('unchanged');
    });
});
