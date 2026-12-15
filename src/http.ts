/**
 * Small HTTP layer for the public ATS APIs:
 *  - per-host rate limiting (requests/second, with built-in stricter defaults for touchy hosts)
 *  - retries with exponential backoff + full jitter on network errors, 408/425/429 and 5xx
 *  - honours `Retry-After` (seconds or HTTP date) and cools the whole host down on 429
 *  - per-request timeout
 *
 * `fetch`, `sleep` and `now` are injectable so the client is unit-tested without network.
 */

export type FetchLike = (url: string, init: { headers: Record<string, string>; signal: AbortSignal; redirect: 'follow' }) => Promise<{
    status: number;
    url?: string;
    headers: { get(name: string): string | null };
    text(): Promise<string>;
}>;

export interface HttpClientOptions {
    fetch?: FetchLike;
    /** Retries after the first attempt (so maxRetries = 3 → up to 4 attempts). */
    maxRetries?: number;
    baseDelayMs?: number;
    maxDelayMs?: number;
    timeoutMs?: number;
    /** Default per-host rate. 0 disables rate limiting. */
    requestsPerSecondPerHost?: number;
    /** Per-host overrides, matched by exact host or `.suffix`. */
    hostRateOverrides?: Record<string, number>;
    userAgent?: string;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
    random?: () => number;
    onRetry?: (info: { url: string; attempt: number; delayMs: number; reason: string }) => void;
}

export interface HttpResult {
    status: number;
    /** Final URL after redirects. */
    url: string;
    body: string;
    contentType: string | null;
}

/** Thrown when all attempts failed with a transient error (network, timeout, 429, 5xx). */
export class HttpError extends Error {
    constructor(message: string, readonly status: number | null, readonly url: string) {
        super(message);
        this.name = 'HttpError';
    }
}

/** Workable rate-limits its widget API aggressively. Every other host uses the default rate. */
export const DEFAULT_HOST_RATES: Record<string, number> = {
    'apply.workable.com': 2,
};

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524]);

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Parse a Retry-After header (delta-seconds or HTTP-date) into milliseconds. */
export function parseRetryAfter(value: string | null, now: number): number | null {
    if (!value) return null;
    const secs = Number(value.trim());
    if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
    const date = Date.parse(value);
    return Number.isNaN(date) ? null : Math.max(0, date - now);
}

/**
 * Per-host slot scheduler: each host gets one request every `1000 / rps` ms.
 * Slots are reserved synchronously, so concurrent callers queue up fairly.
 */
export class HostRateLimiter {
    private readonly next = new Map<string, number>();

    constructor(
        private readonly defaultRps: number,
        private readonly overrides: Record<string, number> = {},
        private readonly now: () => number = Date.now,
        private readonly sleep: (ms: number) => Promise<void> = realSleep,
    ) {}

    rateFor(host: string): number {
        for (const [pattern, rps] of Object.entries(this.overrides)) {
            if (host === pattern || (pattern.startsWith('.') && host.endsWith(pattern))) return rps;
        }
        return this.defaultRps;
    }

    async acquire(host: string): Promise<void> {
        const rps = this.rateFor(host);
        if (!(rps > 0)) return;
        const interval = 1000 / rps;
        const now = this.now();
        const slot = Math.max(now, this.next.get(host) ?? 0);
        this.next.set(host, slot + interval);
        if (slot > now) await this.sleep(slot - now);
    }

    /** Push the host's next free slot out (used after a 429). */
    coolDown(host: string, ms: number): void {
        const until = this.now() + ms;
        if ((this.next.get(host) ?? 0) < until) this.next.set(host, until);
    }
}

export class HttpClient {
    readonly limiter: HostRateLimiter;
    private readonly fetchImpl: FetchLike;
    private readonly o: Required<Omit<HttpClientOptions, 'fetch' | 'onRetry' | 'hostRateOverrides'>> & Pick<HttpClientOptions, 'onRetry'>;
    /** Count of HTTP attempts made (for run statistics). */
    requests = 0;
    retries = 0;

    constructor(opts: HttpClientOptions = {}) {
        this.fetchImpl = opts.fetch ?? (globalThis.fetch as unknown as FetchLike);
        this.o = {
            maxRetries: opts.maxRetries ?? 3,
            baseDelayMs: opts.baseDelayMs ?? 1000,
            maxDelayMs: opts.maxDelayMs ?? 60_000,
            timeoutMs: opts.timeoutMs ?? 30_000,
            requestsPerSecondPerHost: opts.requestsPerSecondPerHost ?? 5,
            userAgent: opts.userAgent ?? 'Mozilla/5.0 (compatible; ats-jobs-feed/1.0; +https://apify.com)',
            sleep: opts.sleep ?? realSleep,
            now: opts.now ?? Date.now,
            random: opts.random ?? Math.random,
            onRetry: opts.onRetry,
        };
        this.limiter = new HostRateLimiter(
            this.o.requestsPerSecondPerHost,
            { ...DEFAULT_HOST_RATES, ...(opts.hostRateOverrides ?? {}) },
            this.o.now,
            this.o.sleep,
        );
    }

    /** Exponential backoff with full jitter, capped. */
    backoff(attempt: number): number {
        const exp = Math.min(this.o.maxDelayMs, this.o.baseDelayMs * 2 ** attempt);
        return Math.round(exp / 2 + (this.o.random() * exp) / 2);
    }

    /**
     * GET a URL. Resolves with the final response for any non-retryable status
     * (including 404 and other 4xx: callers decide what they mean). Rejects with
     * HttpError only when retries are exhausted on transient failures.
     */
    async get(url: string, accept = 'application/json'): Promise<HttpResult> {
        const host = new URL(url).host;
        let lastReason = 'unknown error';
        let lastStatus: number | null = null;
        for (let attempt = 0; attempt <= this.o.maxRetries; attempt++) {
            await this.limiter.acquire(host);
            this.requests++;
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), this.o.timeoutMs);
            let retryAfterMs: number | null = null;
            try {
                const res = await this.fetchImpl(url, {
                    headers: { accept, 'user-agent': this.o.userAgent, 'accept-language': 'en' },
                    signal: ctrl.signal,
                    redirect: 'follow',
                });
                if (!RETRYABLE_STATUS.has(res.status)) {
                    const body = await res.text();
                    return { status: res.status, url: res.url || url, body, contentType: res.headers.get('content-type') };
                }
                // Drain the body so the connection can be reused.
                await res.text().catch(() => '');
                lastStatus = res.status;
                lastReason = `HTTP ${res.status}`;
                retryAfterMs = parseRetryAfter(res.headers.get('retry-after'), this.o.now());
                if (res.status === 429) this.limiter.coolDown(host, retryAfterMs ?? this.backoff(attempt));
            } catch (err) {
                lastStatus = null;
                lastReason = ctrl.signal.aborted ? `timeout after ${this.o.timeoutMs} ms` : (err as Error)?.message ?? String(err);
            } finally {
                clearTimeout(timer);
            }
            if (attempt === this.o.maxRetries) break;
            const delayMs = Math.min(this.o.maxDelayMs, retryAfterMs ?? this.backoff(attempt));
            this.retries++;
            this.o.onRetry?.({ url, attempt: attempt + 1, delayMs, reason: lastReason });
            await this.o.sleep(delayMs);
        }
        throw new HttpError(`${lastReason} for ${url} (after ${this.o.maxRetries + 1} attempts)`, lastStatus, url);
    }

    /** GET + JSON.parse. Non-JSON bodies on a 2xx are reported as an error result. */
    async getJson(url: string): Promise<{ status: number; url: string; body: unknown; parseError?: string }> {
        const res = await this.get(url, 'application/json');
        if (res.status < 200 || res.status >= 300) return { status: res.status, url: res.url, body: null };
        try {
            return { status: res.status, url: res.url, body: JSON.parse(res.body) as unknown };
        } catch (err) {
            return { status: res.status, url: res.url, body: null, parseError: `Invalid JSON from ${url}: ${(err as Error).message}` };
        }
    }
}

/** Run `fn` over `items` with at most `concurrency` in flight. Preserves result order. */
export async function mapWithConcurrency<T, R>(items: readonly T[], concurrency: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
    const results = new Array<R>(items.length);
    let next = 0;
    const worker = async () => {
        while (next < items.length) {
            const i = next++;
            results[i] = await fn(items[i] as T, i);
        }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, worker));
    return results;
}
