# CLAUDE.md — ats-jobs-feed

Apify actor (TypeScript, ESM, Apify SDK v4 + Crawlee v4 `@crawlee/basic`). It scrapes the public JSON job APIs of
Greenhouse, Lever, Ashby, SmartRecruiters, Workable and Recruitee, then normalises, dedupes and diffs the jobs
against the previous run, and outputs a dataset plus an XML feed. The business context is in README.md: target price
$2–2.5 / 1k jobs, wedge = change detection + normalisation + XML, don't chase breadth.

## Commands
- `npm run build`: compile `src/` → `dist/` (tsc; TypeScript 7)
- `npm test`: vitest, fixtures only. **Tests must never hit the network.**
- `npm run typecheck`: also typechecks `test/` (via `tsconfig.test.json`)
- `npm start`: run `src/main.ts` with tsx. Input comes from `storage/key_value_stores/default/INPUT.json`.
- `npm run start:prod`: run `dist/main.js` (this is what the Docker image runs)

## Architecture (data flow)
```
input.ts (resolveInput, buildTargets) ← discovery/ (seed list, URL→ATS detection)
  → crawler.ts (BasicCrawler + sendRequest; pagination via adapter.nextPageUrl)
    → adapters/{ats}.ts  parse(body, slug) → JobDraft[]      (pure, no I/O)
  → pipeline.ts runPipeline (pure):
      core/job.ts finalizeJob (id, contentHash) → core/dedupe.ts → core/diff.ts (vs RunState)
      → output/xml.ts buildXmlFeed
  → main.ts: Actor.pushData, feed.xml to KV, state to the NAMED KV store
```
- `src/types.ts`: `Job`, `JobDraft`, `AtsAdapter`, `AtsName`, `companyKey`. This is the single source of truth for the output shape.
- `src/normalize/`: rule-based `salary.ts`, `location.ts` (ISO2 countries, US states / CA provinces), `employment.ts`, `text.ts` (HTML → text, dates).
- `src/adapters/common.ts`: `finishDraft` derives the remote flag and workplaceType, and falls back to extracting salary from the description.
- `data/seed-companies.json`: example slugs per ATS. It is loaded relative to the module (`../../data`), so it works from both `src/` and `dist/`.

## Key invariants
- Job `id` = `${ats}:${company lowercased}:${sourceId}`. Changing this resets everyone's change-detection history.
- `contentHash` deliberately **excludes timestamps**. Only content changes count as `changed`.
- Jobs of a company expire **only if that company was fetched successfully this run** (`scrapedCompanies`).
- State lives in a **named** KV store (`stateStoreName`, default `ats-jobs-feed-state`). Default stores are per-run and are purged locally.
- The XML feed never contains expired jobs.
- Adapters must tolerate garbage input (`parse(null)` → `[]`).

## Conventions
- ESM with NodeNext: relative imports **must** end in `.js`.
- 4-space indent, single quotes, strict TS with `noUncheckedIndexedAccess`.
- Keep adapters and pipeline pure. Put I/O only in `crawler.ts` and `main.ts`.
- Adding an ATS: add the name to `ATS_NAMES` (types.ts), create `src/adapters/<ats>.ts`, register it in `adapters/index.ts`, add an input field in `.actor/input_schema.json`, add a URL rule in `discovery/index.ts`, and add a fixture plus test in `test/adapters.test.ts`.
- Mark unfinished work with `TODO:` comments.
- Do not publish to Apify or push anywhere without explicit approval from the owner.

## Open TODOs (high value first)
1. Discovery: probe a company name across the 6 ATS endpoints, and sniff careers pages for ATS embeds.
2. Detail calls: SmartRecruiters descriptions, Greenhouse `pay_input_ranges`.
3. Lever EU fallback; Recruitee custom domains.
4. Pay-per-event charging for xml-only output; state pruning by `lastSeenAt`.
