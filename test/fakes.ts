import { HttpClient, type FetchLike } from '../src/http.js';

export type Reply = { status?: number; body?: unknown; headers?: Record<string, string>; url?: string } | Error;

/** Route-table fetch: first matching `[substring, reply | reply[]]` wins; arrays are consumed in order. */
export function fakeFetch(routes: [string, Reply | Reply[]][]): { fetch: FetchLike; calls: string[] } {
    const calls: string[] = [];
    const fetch: FetchLike = async (url) => {
        calls.push(url);
        const route = routes.find(([k]) => url.includes(k));
        let reply: Reply = { status: 404, body: { ok: false } };
        if (route) {
            const r = route[1];
            reply = Array.isArray(r) ? (r.length > 1 ? (r.shift() as Reply) : (r[0] as Reply)) : r;
        }
        if (reply instanceof Error) throw reply;
        const text = typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body ?? null);
        const headers = reply.headers ?? {};
        return { status: reply.status ?? 200, url: reply.url ?? url, headers: { get: (n) => headers[n.toLowerCase()] ?? null }, text: async () => text };
    };
    return { fetch, calls };
}

export function fakeHttp(routes: [string, Reply | Reply[]][], opts: ConstructorParameters<typeof HttpClient>[0] = {}) {
    const f = fakeFetch(routes);
    const sleeps: number[] = [];
    const http = new HttpClient({ fetch: f.fetch, sleep: async (ms) => void sleeps.push(ms), requestsPerSecondPerHost: 0, random: () => 0.5, ...opts });
    return { http, calls: f.calls, sleeps };
}
