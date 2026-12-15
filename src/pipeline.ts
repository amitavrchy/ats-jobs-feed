import { dedupeJobs } from './core/dedupe.js';
import { diffJobs, type RunState } from './core/diff.js';
import { finalizeJob } from './core/job.js';
import type { ActorInput } from './input.js';
import { buildXmlFeed } from './output/xml.js';
import type { Job, JobDraft } from './types.js';

export interface PipelineResult {
    /** Items to push to the dataset (respecting include* options). */
    items: Job[];
    /** XML feed of all live jobs, or null if outputFormat = json. */
    xml: string | null;
    /** New state to persist, or null if change detection is off. */
    state: RunState | null;
    stats: { fetched: number; duplicatesRemoved: number; new: number; changed: number; unchanged: number; expired: number };
}

/** Pure post-processing: finalize → dedupe → diff → filter → render. No I/O. */
export function runPipeline(
    drafts: JobDraft[],
    previous: RunState | null,
    input: ActorInput,
    ctx: { now: string; scrapedCompanies: Set<string> },
): PipelineResult {
    const finalized = drafts.filter((d) => d.title && d.sourceId).map((d) => finalizeJob(d, ctx.now));
    const { jobs: unique, removed } = dedupeJobs(finalized, { byFingerprint: input.dedupeAcrossBoards });

    let live: Job[] = unique;
    let expired: Job[] = [];
    let state: RunState | null = null;
    let counts = { new: unique.length, changed: 0, unchanged: 0, expired: 0 };
    if (input.changeDetection) {
        const diff = diffJobs(unique, previous, ctx);
        live = diff.jobs;
        expired = diff.expired;
        state = diff.state;
        counts = diff.stats;
    }

    let items = [...live.filter((j) => input.includeUnchanged || j.changeType !== 'unchanged'), ...(input.includeExpired ? expired : [])];
    if (!input.includeDescription) items = items.map((j) => ({ ...j, description: null, descriptionHtml: null }));

    const xml = input.outputFormat === 'json'
        ? null
        : buildXmlFeed(live, { publisher: input.feedPublisher, publisherUrl: input.feedPublisherUrl ?? undefined, lastBuildDate: ctx.now });

    return { items, xml, state, stats: { fetched: finalized.length, duplicatesRemoved: removed, ...counts } };
}
