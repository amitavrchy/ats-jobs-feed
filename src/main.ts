import { Actor, log, type KeyValueStore } from 'apify';
import { DISCOVERY_EVENT, JOB_EVENT, deliver, planDelivery } from './billing.js';
import { crawlTargets } from './crawler.js';
import { restoreUndelivered, type RunState } from './core/diff.js';
import { loadSeedCompanies, mergeSeedLists, seedSize, toSeedList, type SeedList } from './discovery/index.js';
import { discoverCompany, seedFromDiscovery, type DiscoveryResult } from './discovery/probe.js';
import { HttpClient, mapWithConcurrency } from './http.js';
import { addTargets, buildTargets, resolveInput, type ActorInput } from './input.js';
import { buildXmlFeed } from './output/xml.js';
import { runPipeline, xmlOptions } from './pipeline.js';
import { scrapeStatusMessage } from './status.js';
import type { CompanyTarget } from './types.js';

/** Key (in the named state store) of company boards found by discovery runs. */
const DISCOVERED_SEED_KEY = 'discovered-seed';
const XML_CONTENT_TYPE = 'application/xml; charset=utf-8';
const CONFIDENCE_RANK = { high: 0, medium: 1, low: 2 } as const;

function pricing(): { payPerEvent: boolean; limit: (event: string) => number } {
    const cm = Actor.getChargingManager();
    const payPerEvent = cm.getPricingInfo().isPayPerEvent;
    return { payPerEvent, limit: (event) => (payPerEvent ? cm.calculateMaxEventChargeCountWithinLimit(event) : Infinity) };
}

async function loadDiscoveredSeed(store: KeyValueStore): Promise<SeedList> {
    return toSeedList(await store.getValue(DISCOVERED_SEED_KEY));
}

async function runDiscovery(inputs: string[], input: ActorInput, http: HttpClient): Promise<DiscoveryResult[]> {
    let done = 0;
    return mapWithConcurrency(inputs, Math.min(input.maxConcurrency, 5), async (company) => {
        const r = await discoverCompany(http, company, { probeByName: input.discoverProbeByName });
        done++;
        const found = r.status === 'found' ? `${r.ats}/${r.slug} (${r.confidence}, ${r.jobCount ?? '?'} jobs)` : r.status;
        log.info(`[${done}/${inputs.length}] ${company} → ${found}`);
        return r;
    });
}

/** Targets worth scraping from discovery results (best match at/above the confidence threshold). */
function targetsFromDiscovery(results: DiscoveryResult[], min: ActorInput['discoveryMinConfidence']): CompanyTarget[] {
    const out: CompanyTarget[] = [];
    for (const r of results) {
        for (const m of r.matches) {
            if (CONFIDENCE_RANK[m.confidence] > CONFIDENCE_RANK[min]) continue;
            out.push(m.region ? { ats: m.ats, slug: m.slug, region: m.region } : { ats: m.ats, slug: m.slug });
        }
    }
    return out;
}

async function saveDiscovered(store: KeyValueStore, results: DiscoveryResult[], input: ActorInput): Promise<SeedList> {
    const found = toSeedList(seedFromDiscovery(results, input.discoveryMinConfidence));
    if (input.saveDiscoveredToSeed && seedSize(found)) {
        await store.setValue(DISCOVERED_SEED_KEY, mergeSeedLists(await loadDiscoveredSeed(store), found));
    }
    return found;
}

/** mode = discover: company names/domains/URLs → ATS + slug rows, plus an extended seed list. */
async function discoverMode(input: ActorInput, http: HttpClient): Promise<void> {
    let inputs = [...new Set([...input.companies, ...input.companyUrls])];
    if (!inputs.length) throw new Error('Discover mode needs at least one entry in "companies" (names, domains or careers URLs).');
    const { payPerEvent, limit } = pricing();
    const max = limit(DISCOVERY_EVENT);
    if (inputs.length > max) {
        log.warning(`Max charge budget covers ${max} of ${inputs.length} company lookups; the rest are skipped.`);
        inputs = inputs.slice(0, max);
    }
    await Actor.setStatusMessage(`Discovering ${inputs.length} companies`);
    const results = await runDiscovery(inputs, input, http);
    await Actor.pushData(results);
    if (payPerEvent && results.length) await Actor.charge({ eventName: DISCOVERY_EVENT, count: results.length });

    const store = await Actor.openKeyValueStore({ name: input.stateStoreName });
    const found = await saveDiscovered(store, results, input);
    const merged = mergeSeedLists(await loadSeedCompanies(), await loadDiscoveredSeed(store), found);
    await Actor.setValue('DISCOVERED_SEED', found);
    await Actor.setValue('SEED_LIST', { _comment: 'Bundled seed + everything discovered so far. Copy to data/seed-companies.json to ship it.', ...merged });

    const summary = {
        mode: 'discover',
        companies: results.length,
        found: results.filter((r) => r.status === 'found').length,
        notFound: results.filter((r) => r.status === 'not_found').length,
        errors: results.filter((r) => r.status === 'error').length,
        addedToSeed: seedSize(found),
        seedListSize: seedSize(merged),
        httpRequests: http.requests,
        httpRetries: http.retries,
    };
    await Actor.setValue('RUN_SUMMARY', summary);
    await Actor.setStatusMessage(`Found ATS for ${summary.found}/${summary.companies} companies`, { isStatusMessageTerminal: true });
    log.info('Done', summary);
}

/** mode = scrape: fetch boards → normalise → diff → dataset / feed.xml. */
async function scrapeMode(input: ActorInput, http: HttpClient): Promise<void> {
    const needStore = input.changeDetection || input.outputFormat !== 'json' || input.useSeedList || input.companies.length > 0;
    const store = needStore ? await Actor.openKeyValueStore({ name: input.stateStoreName }) : null;

    const seed = input.useSeedList ? mergeSeedLists(await loadSeedCompanies(), store ? await loadDiscoveredSeed(store) : null) : null;
    let { targets, unknownUrls } = buildTargets(input, seed);

    // Company names / non-ATS careers URLs → discovery → more targets.
    const toDiscover = [...new Set([...input.companies, ...unknownUrls])];
    let discovery: DiscoveryResult[] = [];
    if (toDiscover.length) {
        await Actor.setStatusMessage(`Discovering ATS for ${toDiscover.length} companies`);
        discovery = await runDiscovery(toDiscover, input, http);
        targets = addTargets(targets, targetsFromDiscovery(discovery, input.discoveryMinConfidence));
        const missing = discovery.filter((r) => !r.matches.some((m) => CONFIDENCE_RANK[m.confidence] <= CONFIDENCE_RANK[input.discoveryMinConfidence]));
        if (missing.length) log.warning(`No ATS board found for ${missing.length} input(s)`, { inputs: missing.map((r) => r.input) });
        await Actor.setValue('DISCOVERY', discovery);
        if (store) await saveDiscovered(store, discovery, input);
    }

    if (targets.length === 0) {
        log.warning('No companies in input — falling back to the bundled seed list (data/seed-companies.json).');
        ({ targets } = buildTargets(input, await loadSeedCompanies()));
    }
    log.info(`Fetching ${targets.length} job boards`);
    await Actor.setStatusMessage(`Fetching ${targets.length} job boards`);

    const now = new Date().toISOString();
    const crawl = await crawlTargets(targets, {
        http,
        maxConcurrency: input.maxConcurrency,
        detailConcurrency: input.detailConcurrency,
        fetchDetails: input.fetchDetails,
        maxJobsPerCompany: input.maxJobsPerCompany,
        log,
    });
    if (crawl.failed.size) log.warning(`${crawl.failed.size} board(s) failed or incomplete`, Object.fromEntries(crawl.failed));

    // Change-detection state lives in a NAMED store so it persists across runs.
    const previous = input.changeDetection && store ? await store.getValue<RunState>(input.stateKey) : null;
    const result = runPipeline(crawl.drafts, previous, input, { now, scrapedCompanies: crawl.succeeded, incomplete: crawl.incomplete });

    // Billing: one `job` event per unique job delivered, capped by the user's budget.
    const { payPerEvent, limit } = pricing();
    const plan = planDelivery(result.items, result.feedJobs, input.outputFormat, limit(JOB_EVENT));
    if (plan.truncated) log.warning(`Max charge budget reached: delivering ${plan.billable} jobs; the rest will be delivered by the next run.`);
    const outcome = await deliver(Actor, plan, { payPerEvent, format: input.outputFormat });

    if (input.outputFormat !== 'json') {
        const xml = plan.truncated ? buildXmlFeed(plan.feedJobs, xmlOptions(input, now)) : (result.xml ?? buildXmlFeed(plan.feedJobs, xmlOptions(input, now)));
        await Actor.setValue('feed.xml', xml, { contentType: XML_CONTENT_TYPE });
        // Stable URL for job-board owners to poll: same key across runs in the named store.
        if (store) await store.setValue(`${input.stateKey}-feed.xml`, xml, { contentType: XML_CONTENT_TYPE });
    }

    if (store && result.state) {
        let state = result.state;
        if (plan.truncated) {
            const delivered = new Set([...plan.datasetItems, ...plan.feedJobs].map((j) => j.id));
            const wanted = [...(input.outputFormat !== 'xml' ? result.items : []), ...(input.outputFormat !== 'json' ? result.feedJobs : [])];
            state = restoreUndelivered(state, previous, wanted.map((j) => j.id).filter((id) => !delivered.has(id)));
        }
        await store.setValue(input.stateKey, state);
    }

    const statusCount = (s: string) => crawl.boards.filter((b) => b.status === s).length;
    const summary = {
        mode: 'scrape',
        ...result.stats,
        boards: targets.length,
        boardsOk: statusCount('ok'),
        boardsEmpty: statusCount('empty'),
        boardsPartial: statusCount('partial'),
        boardsNotFound: statusCount('not_found'),
        boardsFailed: statusCount('failed'),
        detailFailures: crawl.incomplete.size,
        pushed: outcome.pushed,
        feedJobs: input.outputFormat === 'json' ? 0 : plan.feedJobs.length,
        billableJobs: plan.billable,
        chargedJobEvents: outcome.charged,
        billingMode: outcome.mode,
        budgetTruncated: plan.truncated,
        companiesDiscovered: discovery.filter((r) => r.status === 'found').length,
        httpRequests: http.requests,
        httpRetries: http.retries,
        boardReports: crawl.boards,
    };
    await Actor.setValue('RUN_SUMMARY', summary);
    const { boardReports: _omit, ...logged } = summary;
    log.info('Done', logged);

    if (targets.length > 0 && crawl.succeeded.size === 0 && crawl.drafts.length === 0) {
        await Actor.fail(`All ${targets.length} job boards failed — see RUN_SUMMARY.boardReports`);
        return;
    }
    await Actor.setStatusMessage(
        scrapeStatusMessage({
            billable: plan.billable,
            newCount: result.stats.new,
            changed: result.stats.changed,
            expired: result.stats.expired,
            boards: crawl.boards,
            totalBoards: targets.length,
        }),
        { isStatusMessageTerminal: true },
    );
}

await Actor.main(async () => {
    const input = resolveInput(await Actor.getInput());
    const http = new HttpClient({
        maxRetries: input.maxRetries,
        timeoutMs: input.requestTimeoutSecs * 1000,
        requestsPerSecondPerHost: input.requestsPerSecondPerHost,
        onRetry: ({ url, attempt, delayMs, reason }) => log.debug(`Retry #${attempt} in ${delayMs} ms (${reason}): ${url}`),
    });
    if (input.mode === 'discover') await discoverMode(input, http);
    else await scrapeMode(input, http);
});
