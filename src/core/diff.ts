import type { AtsName, Job } from '../types.js';
import { companyKey } from '../types.js';

/**
 * Change detection. The previous run's state (id → contentHash + a small
 * snapshot) lives in a *named* Apify key-value store so it survives between runs.
 */

export interface StateEntry {
    hash: string;
    ats: AtsName;
    company: string;
    sourceId: string;
    title: string;
    url: string;
    location: string | null;
    firstSeenAt: string;
    lastSeenAt: string;
}

export interface RunState {
    version: 1;
    updatedAt: string;
    jobs: Record<string, StateEntry>;
}

export interface DiffOptions {
    now: string;
    /**
     * `ats:company` keys that were fetched successfully this run. Only jobs of
     * these companies can expire — a failed fetch must not expire a whole board.
     */
    scrapedCompanies: Set<string>;
    /**
     * Job ids whose data is known to be incomplete this run (e.g. a failed detail call
     * left the description empty). If such a job existed before, it is reported as
     * `unchanged` and keeps its previous hash, instead of flapping to `changed`.
     */
    incomplete?: Set<string>;
    /**
     * Drop state entries of companies that were *not* fetched this run once their
     * `lastSeenAt` is older than this many days (companies removed from the input,
     * boards that keep failing). 0 / undefined = keep forever.
     */
    retentionDays?: number;
}

export interface DiffResult {
    /** Current jobs annotated with changeType + firstSeenAt. */
    jobs: Job[];
    /** Jobs present last run but gone now (changeType = expired). */
    expired: Job[];
    state: RunState;
    stats: Record<'new' | 'changed' | 'unchanged' | 'expired', number>;
    /** State entries dropped by `retentionDays`. */
    pruned: number;
}

export const emptyState = (now: string): RunState => ({ version: 1, updatedAt: now, jobs: {} });

export function expiredJobFromState(id: string, e: StateEntry, now: string): Job {
    return {
        id,
        ats: e.ats,
        company: e.company,
        sourceId: e.sourceId,
        title: e.title,
        location: e.location,
        locations: [],
        remote: false,
        workplaceType: null,
        department: null,
        employmentType: null,
        salary: null,
        url: e.url,
        applyUrl: null,
        postedAt: null,
        updatedAt: null,
        description: null,
        descriptionHtml: null,
        contentHash: e.hash,
        changeType: 'expired',
        firstSeenAt: e.firstSeenAt,
        scrapedAt: now,
    };
}

export function diffJobs(current: Job[], previous: RunState | null, opts: DiffOptions): DiffResult {
    const prev = previous?.jobs ?? {};
    const next: Record<string, StateEntry> = {};
    const stats = { new: 0, changed: 0, unchanged: 0, expired: 0 };

    const jobs = current.map((job): Job => {
        const old = prev[job.id];
        const keepOld = Boolean(old && opts.incomplete?.has(job.id));
        const changeType = !old ? 'new' : keepOld || old.hash === job.contentHash ? 'unchanged' : 'changed';
        stats[changeType]++;
        const firstSeenAt = old?.firstSeenAt ?? opts.now;
        next[job.id] = {
            hash: keepOld && old ? old.hash : job.contentHash,
            ats: job.ats,
            company: job.company,
            sourceId: job.sourceId,
            title: job.title,
            url: job.url,
            location: job.location,
            firstSeenAt,
            lastSeenAt: opts.now,
        };
        return { ...job, changeType, firstSeenAt };
    });

    const expired: Job[] = [];
    let pruned = 0;
    const cutoff = opts.retentionDays && opts.retentionDays > 0
        ? new Date(new Date(opts.now).getTime() - opts.retentionDays * 86_400_000).toISOString()
        : null;
    for (const [id, entry] of Object.entries(prev)) {
        if (next[id]) continue;
        if (opts.scrapedCompanies.has(companyKey(entry))) {
            expired.push(expiredJobFromState(id, entry, opts.now));
            stats.expired++;
        } else if (cutoff && entry.lastSeenAt < cutoff) {
            // Company not fetched for longer than the retention window → forget it silently.
            pruned++;
        } else {
            // Company not fetched this run (error or removed from input) → keep as-is.
            next[id] = entry;
        }
    }

    return { jobs, expired, state: { version: 1, updatedAt: opts.now, jobs: next }, stats, pruned };
}

/**
 * Undo state changes for jobs that were not delivered (e.g. the user's max-charge budget
 * ran out): a new job is forgotten, a changed/expired job reverts to its previous entry.
 * The next run then reports them again instead of silently treating them as seen.
 */
export function restoreUndelivered(state: RunState, previous: RunState | null, undeliveredIds: Iterable<string>): RunState {
    const jobs = { ...state.jobs };
    for (const id of undeliveredIds) {
        const old = previous?.jobs[id];
        if (old) jobs[id] = old;
        else delete jobs[id];
    }
    return { ...state, jobs };
}
