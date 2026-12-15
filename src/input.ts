import { detectAtsFromUrl, type SeedList } from './discovery/index.js';
import { ATS_NAMES, companyKey, type AtsName, type CompanyTarget } from './types.js';

export type OutputFormat = 'json' | 'xml' | 'both';
export type RunMode = 'scrape' | 'discover';
export type ConfidenceLevel = 'high' | 'medium' | 'low';

export interface ActorInput {
    mode: RunMode;
    greenhouse: string[];
    lever: string[];
    ashby: string[];
    smartrecruiters: string[];
    workable: string[];
    recruitee: string[];
    companyUrls: string[];
    /** Company names / domains / careers URLs: discovered, then scraped (scrape mode) or reported (discover mode). */
    companies: string[];
    useSeedList: boolean;
    outputFormat: OutputFormat;
    changeDetection: boolean;
    includeUnchanged: boolean;
    includeExpired: boolean;
    stateKey: string;
    stateStoreName: string;
    stateRetentionDays: number;
    dedupeAcrossBoards: boolean;
    includeDescription: boolean;
    fetchDetails: boolean;
    leverEuFallback: boolean;
    maxJobsPerCompany: number;
    maxConcurrency: number;
    detailConcurrency: number;
    requestsPerSecondPerHost: number;
    maxRetries: number;
    requestTimeoutSecs: number;
    discoverProbeByName: boolean;
    discoveryMinConfidence: ConfidenceLevel;
    saveDiscoveredToSeed: boolean;
    feedPublisher: string;
    feedPublisherUrl: string | null;
}

export const DEFAULT_INPUT: ActorInput = {
    mode: 'scrape',
    greenhouse: [], lever: [], ashby: [], smartrecruiters: [], workable: [], recruitee: [],
    companyUrls: [],
    companies: [],
    useSeedList: false,
    outputFormat: 'both',
    changeDetection: true,
    includeUnchanged: true,
    includeExpired: true,
    stateKey: 'default',
    stateStoreName: 'ats-jobs-feed-state',
    stateRetentionDays: 30,
    dedupeAcrossBoards: false,
    includeDescription: true,
    fetchDetails: true,
    leverEuFallback: true,
    maxJobsPerCompany: 0,
    maxConcurrency: 10,
    detailConcurrency: 5,
    requestsPerSecondPerHost: 5,
    maxRetries: 3,
    requestTimeoutSecs: 30,
    discoverProbeByName: true,
    discoveryMinConfidence: 'medium',
    saveDiscoveredToSeed: true,
    feedPublisher: 'ats-jobs-feed',
    feedPublisherUrl: null,
};

const strings = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string').map((s) => s.trim()).filter(Boolean) : [];

const int = (v: unknown, def: number, min: number, max: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.floor(v))) : def;

const num = (v: unknown, def: number, min: number, max: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def;

/** Merge raw actor input with defaults; tolerant of missing/invalid fields. */
export function resolveInput(raw: unknown): ActorInput {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const bool = (k: keyof ActorInput) => (typeof r[k] === 'boolean' ? (r[k] as boolean) : (DEFAULT_INPUT[k] as boolean));
    const text = (k: keyof ActorInput) => (typeof r[k] === 'string' && (r[k] as string).trim() ? (r[k] as string).trim() : DEFAULT_INPUT[k]);
    const fmt = r.outputFormat;
    const conf = r.discoveryMinConfidence;
    return {
        mode: r.mode === 'discover' ? 'discover' : 'scrape',
        greenhouse: strings(r.greenhouse),
        lever: strings(r.lever),
        ashby: strings(r.ashby),
        smartrecruiters: strings(r.smartrecruiters),
        workable: strings(r.workable),
        recruitee: strings(r.recruitee),
        companyUrls: strings(r.companyUrls),
        companies: strings(r.companies),
        useSeedList: bool('useSeedList'),
        outputFormat: fmt === 'json' || fmt === 'xml' || fmt === 'both' ? fmt : DEFAULT_INPUT.outputFormat,
        changeDetection: bool('changeDetection'),
        includeUnchanged: bool('includeUnchanged'),
        includeExpired: bool('includeExpired'),
        stateKey: text('stateKey') as string,
        stateStoreName: text('stateStoreName') as string,
        stateRetentionDays: int(r.stateRetentionDays, DEFAULT_INPUT.stateRetentionDays, 0, 3650),
        dedupeAcrossBoards: bool('dedupeAcrossBoards'),
        includeDescription: bool('includeDescription'),
        fetchDetails: bool('fetchDetails'),
        leverEuFallback: bool('leverEuFallback'),
        maxJobsPerCompany: int(r.maxJobsPerCompany, DEFAULT_INPUT.maxJobsPerCompany, 0, 1_000_000),
        maxConcurrency: int(r.maxConcurrency, DEFAULT_INPUT.maxConcurrency, 1, 100),
        detailConcurrency: int(r.detailConcurrency, DEFAULT_INPUT.detailConcurrency, 1, 50),
        requestsPerSecondPerHost: num(r.requestsPerSecondPerHost, DEFAULT_INPUT.requestsPerSecondPerHost, 0, 100),
        maxRetries: int(r.maxRetries, DEFAULT_INPUT.maxRetries, 0, 10),
        requestTimeoutSecs: int(r.requestTimeoutSecs, DEFAULT_INPUT.requestTimeoutSecs, 5, 300),
        discoverProbeByName: bool('discoverProbeByName'),
        discoveryMinConfidence: conf === 'high' || conf === 'medium' || conf === 'low' ? conf : DEFAULT_INPUT.discoveryMinConfidence,
        saveDiscoveredToSeed: bool('saveDiscoveredToSeed'),
        feedPublisher: text('feedPublisher') as string,
        feedPublisherUrl: (text('feedPublisherUrl') as string | null) ?? null,
    };
}

/**
 * Parse one per-ATS slug entry. Accepts a bare slug, a full board URL, `eu:slug` for Lever EU,
 * and a custom careers domain for Recruitee (`jobs.example.com`).
 */
export function parseSlugEntry(ats: AtsName, entry: string): CompanyTarget | null {
    const s = entry.trim();
    if (!s) return null;
    if (/^https?:\/\//i.test(s) || /\.(greenhouse\.io|lever\.co|ashbyhq\.com|smartrecruiters\.com|workable\.com|recruitee\.com)\b/i.test(s)) {
        const t = detectAtsFromUrl(/^https?:\/\//i.test(s) ? s : `https://${s}`);
        if (t) return t;
        if (ats === 'recruitee') return { ats, slug: s.replace(/^https?:\/\//i, '').replace(/[/?#].*$/, '').toLowerCase() };
        return null;
    }
    if (ats === 'lever') {
        const m = s.match(/^(eu|us):(.+)$/i);
        if (m?.[2]) return { ats, slug: m[2].trim(), region: m[1]?.toLowerCase() as 'eu' | 'us' };
    }
    if (ats === 'recruitee' && s.includes('.')) return { ats, slug: s.replace(/[/?#].*$/, '').toLowerCase() };
    return { ats, slug: s };
}

/** Flatten per-ATS slugs, company URLs and (optionally) the seed list into unique targets. */
export function buildTargets(input: ActorInput, seed: SeedList | null = null): { targets: CompanyTarget[]; unknownUrls: string[] } {
    const seen = new Set<string>();
    const targets: CompanyTarget[] = [];
    const add = (t: CompanyTarget | null) => {
        if (!t) return;
        const key = companyKey(t);
        if (seen.has(key)) return;
        seen.add(key);
        // Without EU fallback, pin Lever boards to the US data centre (single request).
        if (t.ats === 'lever' && !t.region && !input.leverEuFallback) targets.push({ ...t, region: 'us' });
        else targets.push(t);
    };
    for (const ats of ATS_NAMES) {
        for (const slug of input[ats]) add(parseSlugEntry(ats, slug));
        for (const slug of seed?.[ats] ?? []) add(parseSlugEntry(ats, slug));
    }
    const unknownUrls: string[] = [];
    for (const url of input.companyUrls) {
        const t = detectAtsFromUrl(url);
        if (t) add(t);
        else unknownUrls.push(url);
    }
    return { targets, unknownUrls };
}

/** Add more targets (e.g. from discovery) to an existing list, skipping duplicates. */
export function addTargets(targets: CompanyTarget[], extra: CompanyTarget[]): CompanyTarget[] {
    const seen = new Set(targets.map((t) => companyKey(t)));
    const out = [...targets];
    for (const t of extra) {
        const k = companyKey(t);
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(t);
    }
    return out;
}
