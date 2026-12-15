import { describe, expect, it, vi } from 'vitest';
import { deliver, planDelivery } from '../src/billing.js';
import { makeJob } from './helpers.js';

const jobs = (n: number) => Array.from({ length: n }, (_, i) => makeJob({ sourceId: String(i) }));

describe('planDelivery', () => {
    it('json: dataset only; xml: feed only; both: union charged once', () => {
        const a = jobs(3);
        expect(planDelivery(a, a, 'json')).toMatchObject({ billable: 3, feedJobs: [] });
        expect(planDelivery(a, a, 'xml')).toMatchObject({ billable: 3, datasetItems: [] });
        expect(planDelivery(a, a, 'both').billable).toBe(3);
        const expired = makeJob({ sourceId: 'gone' });
        expect(planDelivery([...a, expired], a, 'both').billable).toBe(4);
    });
    it('truncates at the budget', () => {
        const a = jobs(5);
        const p = planDelivery(a, a, 'both', 2);
        expect(p.truncated).toBe(true);
        expect(p.billable).toBe(2);
        expect(p.datasetItems).toHaveLength(2);
        expect(p.feedJobs).toHaveLength(2);
    });
});

describe('deliver', () => {
    const actor = () => ({ pushData: vi.fn(async () => undefined), charge: vi.fn(async ({ count }: { count: number }) => ({ chargedCount: count, eventChargeLimitReached: false })) });
    it('pay-per-event: pushes dataset, charges billable jobs', async () => {
        const a = actor(); const j = jobs(3);
        const out = await deliver(a, planDelivery(j, j, 'both'), { payPerEvent: true, format: 'both' });
        expect(out).toEqual({ pushed: 3, charged: 3, mode: 'pay-per-event' });
        expect(a.charge).toHaveBeenCalledWith({ eventName: 'job', count: 3 });
    });
    it('pay-per-event: xml-only charges without dataset rows', async () => {
        const a = actor(); const j = jobs(2);
        const out = await deliver(a, planDelivery(j, j, 'xml'), { payPerEvent: true, format: 'xml' });
        expect(out).toMatchObject({ pushed: 0, charged: 2 });
    });
    it('pay-per-result: xml-only pushes index rows so the run is billable', async () => {
        const a = actor(); const j = jobs(2);
        const out = await deliver(a, planDelivery(j, j, 'xml'), { payPerEvent: false, format: 'xml' });
        expect(out).toEqual({ pushed: 2, charged: 0, mode: 'dataset-items' });
        expect(a.charge).not.toHaveBeenCalled();
        expect((a.pushData.mock.calls as unknown as unknown[][][])[0]?.[0]?.[0]).toMatchObject({ feedOnly: true });
    });
    it('does not charge for zero jobs and batches large pushes', async () => {
        const a = actor();
        await deliver(a, planDelivery([], [], 'both'), { payPerEvent: true, format: 'both' });
        expect(a.charge).not.toHaveBeenCalled();
        const big = jobs(1200);
        await deliver(a, planDelivery(big, big, 'json'), { payPerEvent: false, format: 'json' });
        expect(a.pushData).toHaveBeenCalledTimes(3);
    });
});
