import type { OutputFormat } from './input.js';
import type { Job } from './types.js';

/**
 * Monetisation (see .actor/pay_per_event.json and README "Pricing").
 *
 * Recommended model: **pay-per-event**, event `job` ≈ $0.0022 (= $2.20 / 1,000 jobs).
 * One `job` event per *unique job delivered in this run*, whichever output carries it:
 *   - json: dataset items (new/changed/unchanged/expired as selected by the include* options)
 *   - xml:  jobs in feed.xml (live jobs)
 *   - both: union of the two (a job in both outputs is charged once)
 * If the user's max-charge budget would be exceeded, the outputs are truncated to what
 * the budget covers — we never deliver unpaid jobs.
 *
 * Fallback for pay-per-result pricing (platform bills per dataset item): xml-only runs
 * push one compact index item per feed job, so they are billed per job too.
 */

export const JOB_EVENT = 'job';
export const DISCOVERY_EVENT = 'company-discovery';

export interface DeliveryPlan<T extends Pick<Job, 'id'> = Job> {
    datasetItems: T[];
    feedJobs: T[];
    /** Unique jobs delivered = job events to charge. */
    billable: number;
    /** True if the budget forced dropping jobs. */
    truncated: boolean;
}

/** Pure: decide what is delivered for `format`, capped at `limit` billable jobs. */
export function planDelivery<T extends Pick<Job, 'id'>>(items: T[], liveJobs: T[], format: OutputFormat, limit = Infinity): DeliveryPlan<T> {
    const wantDataset = format !== 'xml' ? items : [];
    const wantFeed = format !== 'json' ? liveJobs : [];
    const billed = new Set<string>();
    const cap = Math.max(0, Math.floor(limit));

    const datasetItems: T[] = [];
    for (const j of wantDataset) {
        if (!billed.has(j.id)) {
            if (billed.size >= cap) continue;
            billed.add(j.id);
        }
        datasetItems.push(j);
    }
    const feedJobs: T[] = [];
    for (const j of wantFeed) {
        if (!billed.has(j.id)) {
            if (billed.size >= cap) continue;
            billed.add(j.id);
        }
        feedJobs.push(j);
    }
    const truncated = datasetItems.length < wantDataset.length || feedJobs.length < wantFeed.length;
    return { datasetItems, feedJobs, billable: billed.size, truncated };
}

/** Compact dataset row for xml-only runs under pay-per-result pricing. */
export const feedIndexItem = (j: Job) => ({
    id: j.id, ats: j.ats, company: j.company, title: j.title, location: j.location, url: j.url,
    changeType: j.changeType, feedOnly: true as const,
});

/** The subset of the Apify `Actor` API we use (injectable for tests). */
export interface ChargingActor {
    pushData(items: unknown[]): Promise<unknown>;
    charge(opts: { eventName: string; count: number }): Promise<{ chargedCount: number; eventChargeLimitReached: boolean }>;
}

export interface DeliveryOutcome {
    pushed: number;
    charged: number;
    mode: 'pay-per-event' | 'dataset-items';
}

/** Push dataset items and charge job events according to the plan. */
export async function deliver(actor: ChargingActor, plan: DeliveryPlan, opts: { payPerEvent: boolean; format: OutputFormat }): Promise<DeliveryOutcome> {
    let pushed = 0;
    const push = async (rows: unknown[]) => {
        // Batches keep individual API payloads well below the 9 MB request limit.
        for (let i = 0; i < rows.length; i += 500) await actor.pushData(rows.slice(i, i + 500));
        pushed += rows.length;
    };
    await push(plan.datasetItems);
    if (opts.payPerEvent) {
        const res = plan.billable > 0 ? await actor.charge({ eventName: JOB_EVENT, count: plan.billable }) : { chargedCount: 0 };
        return { pushed, charged: res.chargedCount, mode: 'pay-per-event' };
    }
    // Pay-per-result (or free/local runs): the platform bills dataset items; make xml-only runs billable.
    if (opts.format === 'xml') await push(plan.feedJobs.map(feedIndexItem));
    return { pushed, charged: 0, mode: 'dataset-items' };
}
