/**
 * Build / extend the bundled seed list (data/seed-companies.json) from a list of companies.
 *
 *   npm run seed:extend -- "Hugging Face" ramp.com https://jobs.lever.co/zoox
 *   npm run seed:extend -- --file companies.txt --min-confidence high --dry-run
 *
 * Each entry may be a company name, a domain or a careers / ATS URL. Results at or above
 * --min-confidence (default: medium) are merged into the seed file; a full report is printed.
 * Uses the live public endpoints (network required) — this is a dev tool, not part of the actor run.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { SEED_FILE_URL, loadSeedCompanies, mergeSeedLists, seedSize, toSeedList } from '../discovery/index.js';
import { discoverCompany, seedFromDiscovery, type Confidence } from '../discovery/probe.js';
import { HttpClient, mapWithConcurrency } from '../http.js';

async function main() {
    const args = process.argv.slice(2);
    let minConfidence: Confidence = 'medium';
    let dryRun = false;
    let file: string | null = null;
    let seedPath: string | URL = SEED_FILE_URL;
    const companies: string[] = [];
    for (let i = 0; i < args.length; i++) {
        const a = args[i] as string;
        if (a === '--dry-run') dryRun = true;
        else if (a === '--file') file = args[++i] ?? null;
        else if (a === '--seed') seedPath = args[++i] ?? seedPath;
        else if (a === '--min-confidence') minConfidence = (args[++i] as Confidence) ?? 'medium';
        else companies.push(a);
    }
    if (file) companies.push(...(await readFile(file, 'utf8')).split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim()).filter(Boolean));
    if (!companies.length) {
        console.error('Usage: npm run seed:extend -- [--file list.txt] [--min-confidence high|medium|low] [--dry-run] <company|domain|url> ...');
        process.exit(1);
    }

    const http = new HttpClient({ requestsPerSecondPerHost: 4, maxRetries: 2 });
    const results = await mapWithConcurrency(companies, 4, async (c) => {
        const r = await discoverCompany(http, c);
        const line = r.matches.map((m) => `${m.ats}/${m.slug}${m.region === 'eu' ? ' (EU)' : ''} [${m.confidence}, ${m.method}, ${m.jobCount ?? '?'} jobs]`).join('; ');
        console.log(`${c.padEnd(40)} ${r.status === 'found' ? line : r.status}`);
        return r;
    });

    const found = toSeedList(seedFromDiscovery(results, minConfidence));
    const raw = JSON.parse(await readFile(seedPath, 'utf8')) as Record<string, unknown>;
    const before = await loadSeedCompanies(seedPath);
    const merged = mergeSeedLists(before, found);
    const added = seedSize(merged) - seedSize(before);
    console.log(`\n${results.filter((r) => r.status === 'found').length}/${results.length} companies found; ${added} new slug(s) at >= ${minConfidence} confidence.`);
    if (dryRun || added === 0) {
        if (dryRun) console.log('Dry run — seed file not modified.');
        return;
    }
    await writeFile(seedPath, `${JSON.stringify({ _comment: raw._comment, ...merged }, null, 2)}\n`);
    console.log(`Updated ${seedPath instanceof URL ? seedPath.pathname : seedPath}`);
}

await main();
