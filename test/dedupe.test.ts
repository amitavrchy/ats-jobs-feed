import { describe, expect, it } from 'vitest';
import { dedupeJobs } from '../src/core/dedupe.js';
import { makeJob } from './helpers.js';

describe('dedupeJobs', () => {
    it('removes exact id duplicates, keeping the most recently updated copy', () => {
        const older = makeJob({ updatedAt: '2026-11-01T00:00:00Z', title: 'Old title' });
        const newer = makeJob({ updatedAt: '2026-11-05T00:00:00Z', title: 'New title' });
        const other = makeJob({ sourceId: '2' });
        const { jobs, removed } = dedupeJobs([older, other, newer]);
        expect(removed).toBe(1);
        expect(jobs.map((j) => j.title)).toEqual(['New title', 'Engineer']);
    });

    it('only collapses cross-board lookalikes when byFingerprint is on', () => {
        const a = makeJob({ ats: 'greenhouse', sourceId: '1' });
        const b = makeJob({ ats: 'lever', sourceId: 'x-1' });
        expect(dedupeJobs([a, b]).jobs).toHaveLength(2);
        expect(dedupeJobs([a, b], { byFingerprint: true }).jobs).toHaveLength(1);
    });
});
