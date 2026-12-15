import { describe, expect, it } from 'vitest';
import { HostRateLimiter, HttpError, mapWithConcurrency, parseRetryAfter } from '../src/http.js';
import { fakeHttp } from './fakes.js';

describe('parseRetryAfter', () => {
    it('parses seconds and dates', () => {
        expect(parseRetryAfter('3', 0)).toBe(3000);
        expect(parseRetryAfter(new Date(10_000).toUTCString(), 4000)).toBe(6000);
        expect(parseRetryAfter('garbage', 0)).toBeNull();
        expect(parseRetryAfter(null, 0)).toBeNull();
    });
});

describe('HttpClient', () => {
    it('returns 404 without retrying', async () => {
        const { http, calls } = fakeHttp([['x.test', { status: 404 }]]);
        expect((await http.get('https://x.test/a')).status).toBe(404);
        expect(calls).toHaveLength(1);
    });
    it('retries 5xx with backoff then succeeds', async () => {
        const { http, calls, sleeps } = fakeHttp([['x.test', [{ status: 503 }, { status: 502 }, { status: 200, body: { ok: 1 } }]]]);
        const res = await http.getJson('https://x.test/a');
        expect(res.body).toEqual({ ok: 1 });
        expect(calls).toHaveLength(3);
        expect(sleeps).toHaveLength(2);
        expect(sleeps[1]).toBeGreaterThan(sleeps[0] as number);
        expect(http.retries).toBe(2);
    });
    it('honours Retry-After on 429', async () => {
        const { http, sleeps } = fakeHttp([['x.test', [{ status: 429, headers: { 'retry-after': '7' } }, { status: 200, body: [] }]]]);
        await http.get('https://x.test/a');
        expect(sleeps).toContain(7000);
    });
    it('retries network errors and finally throws HttpError', async () => {
        const { http, calls } = fakeHttp([['x.test', new Error('ECONNRESET')]], { maxRetries: 2 });
        await expect(http.get('https://x.test/a')).rejects.toBeInstanceOf(HttpError);
        expect(calls).toHaveLength(3);
    });
    it('reports invalid JSON as parseError', async () => {
        const { http } = fakeHttp([['x.test', { body: '<html>' }]]);
        const res = await http.getJson('https://x.test/a');
        expect(res.parseError).toMatch(/Invalid JSON/);
    });
});

describe('HostRateLimiter', () => {
    it('spaces requests per host', async () => {
        let t = 0;
        const sleeps: number[] = [];
        const rl = new HostRateLimiter(2, {}, () => t, async (ms) => void sleeps.push(ms));
        await rl.acquire('a');
        await rl.acquire('a');
        await rl.acquire('b');
        expect(sleeps).toEqual([500]);
        rl.coolDown('a', 5000);
        await rl.acquire('a');
        expect(sleeps.at(-1)).toBe(5000);
    });
    it('applies host overrides and disables at 0', async () => {
        const rl = new HostRateLimiter(0, { '.slow.test': 1 });
        expect(rl.rateFor('a.slow.test')).toBe(1);
        expect(rl.rateFor('other')).toBe(0);
    });
});

describe('mapWithConcurrency', () => {
    it('keeps order and caps concurrency', async () => {
        let active = 0, peak = 0;
        const out = await mapWithConcurrency([1, 2, 3, 4, 5, 6], 2, async (n) => {
            active++; peak = Math.max(peak, active);
            await new Promise((r) => setTimeout(r, 2));
            active--;
            return n * 2;
        });
        expect(out).toEqual([2, 4, 6, 8, 10, 12]);
        expect(peak).toBe(2);
    });
});
