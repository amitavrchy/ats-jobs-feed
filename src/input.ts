import { detectAtsFromUrl, type SeedList } from './discovery/index.js';
import { ATS_NAMES, companyKey, type AtsName, type CompanyTarget } from './types.js';

export type OutputFormat = 'json' | 'xml' | 'both';

export interface ActorInput {
    greenhouse: string[];
    lever: string[];
    ashby: string[];
    smartrecruiters: string[];
    workable: string[];
    recruitee: string[];
    companyUrls: string[];
    useSeedList: boolean;
    outputFormat: OutputFormat;
    changeDetection: boolean;
    includeUnchanged: boolean;
    includeExpired: boolean;
    stateKey: string;
    stateStoreName: string;
    dedupeAcrossBoards: boolean;
    includeDescription: boolean;
    maxConcurrency: number;
    feedPublisher: string;
    feedPublisherUrl: string | null;
}

export const DEFAULT_INPUT: ActorInput = {
    greenhouse: [], lever: [], ashby: [], smartrecruiters: [], workable: [], recruitee: [],
    companyUrls: [],
    useSeedList: false,
    outputFormat: 'both',
    changeDetection: true,
    includeUnchanged: true,
    includeExpired: true,
    stateKey: 'default',
    stateStoreName: 'ats-jobs-feed-state',
    dedupeAcrossBoards: false,
    includeDescription: true,
    maxConcurrency: 10,
    feedPublisher: 'ats-jobs-feed',
    feedPublisherUrl: null,
};

const strings = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string').map((s) => s.trim()).filter(Boolean) : [];

/** Merge raw actor input with defaults; tolerant of missing/invalid fields. */
export function resolveInput(raw: unknown): ActorInput {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const bool = (k: keyof ActorInput) => (typeof r[k] === 'boolean' ? (r[k] as boolean) : (DEFAULT_INPUT[k] as boolean));
    const text = (k: keyof ActorInput) => (typeof r[k] === 'string' && (r[k] as string).trim() ? (r[k] as string).trim() : DEFAULT_INPUT[k]);
    const fmt = r.outputFormat;
    return {
        greenhouse: strings(r.greenhouse),
        lever: strings(r.lever),
        ashby: strings(r.ashby),
        smartrecruiters: strings(r.smartrecruiters),
        workable: strings(r.workable),
        recruitee: strings(r.recruitee),
        companyUrls: strings(r.companyUrls),
        useSeedList: bool('useSeedList'),
        outputFormat: fmt === 'json' || fmt === 'xml' || fmt === 'both' ? fmt : DEFAULT_INPUT.outputFormat,
        changeDetection: bool('changeDetection'),
        includeUnchanged: bool('includeUnchanged'),
        includeExpired: bool('includeExpired'),
        stateKey: text('stateKey') as string,
        stateStoreName: text('stateStoreName') as string,
        dedupeAcrossBoards: bool('dedupeAcrossBoards'),
        includeDescription: bool('includeDescription'),
        maxConcurrency: typeof r.maxConcurrency === 'number' && r.maxConcurrency > 0 ? Math.floor(r.maxConcurrency) : DEFAULT_INPUT.maxConcurrency,
        feedPublisher: text('feedPublisher') as string,
        feedPublisherUrl: (text('feedPublisherUrl') as string | null) ?? null,
    };
}

/** Flatten per-ATS slugs, company URLs and (optionally) the seed list into unique targets. */
export function buildTargets(input: ActorInput, seed: SeedList | null = null): { targets: CompanyTarget[]; unknownUrls: string[] } {
    const seen = new Set<string>();
    const targets: CompanyTarget[] = [];
    const add = (ats: AtsName, slug: string) => {
        const key = companyKey({ ats, slug });
        if (!seen.has(key)) {
            seen.add(key);
            targets.push({ ats, slug });
        }
    };
    for (const ats of ATS_NAMES) {
        for (const slug of input[ats]) add(ats, slug);
        for (const slug of seed?.[ats] ?? []) add(ats, slug);
    }
    const unknownUrls: string[] = [];
    for (const url of input.companyUrls) {
        const t = detectAtsFromUrl(url);
        if (t) add(t.ats, t.slug);
        else unknownUrls.push(url);
    }
    return { targets, unknownUrls };
}
