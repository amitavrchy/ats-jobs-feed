import type { Job } from '../types.js';

export interface DedupeOptions {
    /**
     * Also collapse jobs that look identical across boards/ATSs
     * (same company + title + primary location). Off by default because
     * different companies may legitimately share a slug across ATSs.
     */
    byFingerprint?: boolean;
}

export interface DedupeResult {
    jobs: Job[];
    removed: number;
}

const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export const fingerprint = (j: Job): string =>
    [norm(j.company), norm(j.title), norm(j.locations[0]?.raw ?? j.location)].join('|');

const newer = (a: Job, b: Job): Job => ((a.updatedAt ?? a.postedAt ?? '') >= (b.updatedAt ?? b.postedAt ?? '') ? a : b);

/** Remove duplicate jobs. Keeps the most recently updated copy; preserves first-seen order. */
export function dedupeJobs(jobs: Job[], opts: DedupeOptions = {}): DedupeResult {
    const pass = (list: Job[], keyOf: (j: Job) => string): Job[] => {
        const map = new Map<string, Job>();
        for (const j of list) {
            const k = keyOf(j);
            const prev = map.get(k);
            map.set(k, prev ? newer(prev, j) : j);
        }
        return [...map.values()];
    };
    let out = pass(jobs, (j) => j.id);
    if (opts.byFingerprint) out = pass(out, fingerprint);
    return { jobs: out, removed: jobs.length - out.length };
}
