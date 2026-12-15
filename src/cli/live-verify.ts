/**
 * Live verification of all 6 adapters against real public boards (network required).
 *
 *   npm run verify:live            # print a report
 *   npm run verify:live -- --write # also write docs/LIVE_VERIFICATION.md
 *
 * Exercises the real crawler path: fallbacks (Lever EU), pagination, detail calls
 * (SmartRecruiters, capped), custom domains (Recruitee), then reports field coverage.
 */
import { writeFile } from 'node:fs/promises';
import { crawlTargets } from '../crawler.js';
import { HttpClient } from '../http.js';
import { finalizeJob } from '../core/job.js';
import type { CompanyTarget, JobDraft } from '../types.js';

const BOARDS: (CompanyTarget & { note: string })[] = [
    { ats: 'greenhouse', slug: 'discord', note: 'pay_input_ranges via pay_transparency=true' },
    { ats: 'greenhouse', slug: 'airbnb', note: 'metadata Workplace Type' },
    { ats: 'lever', slug: 'zoox', note: 'US data centre, salaryRange' },
    { ats: 'lever', slug: 'leverdemo', region: 'eu', note: 'EU data centre (api.eu.lever.co)' },
    { ats: 'ashby', slug: 'ramp', note: 'compensation tiers' },
    { ats: 'smartrecruiters', slug: 'BoschGroup', note: 'paginated list + detail calls (capped)' },
    { ats: 'smartrecruiters', slug: 'Equinox', note: 'paginated list + detail calls (capped)' },
    { ats: 'workable', slug: 'huggingface', note: 'widget API' },
    { ats: 'recruitee', slug: 'bunq', note: 'subdomain, multi-location' },
    { ats: 'recruitee', slug: 'jobs.channable.com', note: 'custom careers domain' },
];

const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : '–');

function coverage(drafts: JobDraft[]) {
    const n = drafts.length;
    const c = (f: (d: JobDraft) => boolean) => pct(drafts.filter(f).length, n);
    return {
        description: c((d) => Boolean(d.description)),
        country: c((d) => Boolean(d.locations[0]?.country)),
        salary: c((d) => d.salary !== null && (d.salary.min !== null || d.salary.max !== null)),
        employmentType: c((d) => d.employmentType !== null),
        workplaceType: c((d) => d.workplaceType !== null),
    };
}

async function main() {
    const write = process.argv.includes('--write');
    const cap = 25;
    const http = new HttpClient({ requestsPerSecondPerHost: 4, maxRetries: 2 });
    const rows: string[] = [];
    let allOk = true;
    const now = new Date().toISOString();
    for (const b of BOARDS) {
        const r = await crawlTargets([b], { http, maxConcurrency: 1, detailConcurrency: 4, fetchDetails: true, maxJobsPerCompany: b.ats === 'smartrecruiters' ? cap : 0 });
        const report = r.boards[0];
        const ok = report?.status === 'ok' && r.drafts.every((d) => d.title && d.sourceId && d.url);
        if (!ok) allOk = false;
        // finalizeJob must not throw on real data.
        r.drafts.forEach((d) => finalizeJob(d, now));
        const cov = coverage(r.drafts);
        const jobs = `${report?.jobs ?? 0}${report?.truncated ? ` (capped at ${cap})` : ''}`;
        const line = `| ${b.ats} | \`${b.slug}\`${b.region ? ` (${b.region})` : ''} | ${ok ? '✅' : '❌ ' + (report?.error ?? report?.status)} | ${jobs} | ${report?.pages ?? 0} | ${cov.description} | ${cov.salary} | ${cov.country} | ${cov.employmentType} | ${cov.workplaceType} | ${b.note} |`;
        rows.push(line);
        console.log(line);
    }
    const md = `# Live verification

Last run: ${now.slice(0, 10)} via \`npm run verify:live -- --write\` (src/cli/live-verify.ts).
Every board goes through the production crawler (fallbacks, pagination, detail calls, custom domains).
SmartRecruiters boards are capped at ${cap} jobs to bound the number of detail calls.

Percentages are field coverage among fetched jobs (description, salary min/max, ISO country of
the primary location, employment type, workplace type).

| ATS | Board | Result | Jobs | Pages | Description | Salary | Country | Employment | Workplace | Notes |
|---|---|---|---|---|---|---|---|---|---|---|
${rows.join('\n')}

HTTP requests: ${http.requests}, retries: ${http.retries}.
`;
    if (write) {
        await writeFile(new URL('../../docs/LIVE_VERIFICATION.md', import.meta.url), md);
        console.log('Wrote docs/LIVE_VERIFICATION.md');
    }
    if (!allOk) process.exitCode = 1;
}

await main();
