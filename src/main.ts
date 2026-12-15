import { Actor, log } from 'apify';
import type { RunState } from './core/diff.js';
import { crawlTargets } from './crawler.js';
import { loadSeedCompanies } from './discovery/index.js';
import { buildTargets, resolveInput } from './input.js';
import { runPipeline } from './pipeline.js';

await Actor.main(async () => {
    const input = resolveInput(await Actor.getInput());

    let seed = input.useSeedList ? await loadSeedCompanies() : null;
    let { targets, unknownUrls } = buildTargets(input, seed);
    if (unknownUrls.length) log.warning(`Could not detect ATS for ${unknownUrls.length} URL(s)`, { unknownUrls });
    if (targets.length === 0) {
        log.warning('No companies in input — falling back to the bundled seed list (data/seed-companies.json).');
        seed = await loadSeedCompanies();
        ({ targets } = buildTargets(input, seed));
    }
    log.info(`Fetching ${targets.length} job boards`);

    const now = new Date().toISOString();
    const { drafts, succeeded, failed } = await crawlTargets(targets, { maxConcurrency: input.maxConcurrency });
    if (failed.size) log.warning(`${failed.size} board(s) failed`, Object.fromEntries(failed));

    // Change-detection state lives in a NAMED store so it persists across runs
    // (the default store is per-run and is purged locally on start).
    const stateStore = input.changeDetection ? await Actor.openKeyValueStore({ name: input.stateStoreName }) : null;
    const previous = stateStore ? await stateStore.getValue<RunState>(input.stateKey) : null;

    const result = runPipeline(drafts, previous, input, { now, scrapedCompanies: succeeded });

    if (input.outputFormat !== 'xml') {
        // Pay-per-result: each dataset item is a billable result.
        await Actor.pushData(result.items);
    }
    // TODO: xml-only runs are not billed per job yet — add pay-per-event charging (Actor.charge) for feed jobs.
    if (result.xml) {
        await Actor.setValue('feed.xml', result.xml, { contentType: 'application/xml; charset=utf-8' });
        // Stable URL for job-board owners to poll: same key across runs in the named store.
        if (stateStore) await stateStore.setValue(`${input.stateKey}-feed.xml`, result.xml, { contentType: 'application/xml; charset=utf-8' });
    }
    if (stateStore && result.state) await stateStore.setValue(input.stateKey, result.state);

    const summary = { ...result.stats, boards: targets.length, boardsFailed: failed.size, pushed: input.outputFormat === 'xml' ? 0 : result.items.length };
    await Actor.setValue('RUN_SUMMARY', summary);
    log.info('Done', summary);
});
