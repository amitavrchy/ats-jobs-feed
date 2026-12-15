# ats-jobs-feed

An Apify actor that pulls job listings from the **public career-site JSON APIs of 6 ATSs**
(Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee), normalises them
(salary, location, employment type), removes duplicates, flags **new / changed / expired** jobs
since the last run, and outputs a **JSON dataset** plus a **job-board-ready XML feed**.

No proxy needed. Every endpoint is public and unauthenticated, so margins are high.

---

## Business brief

Owner: Arafat Mannan.

### Demand (proven)
- **Fantastic.jobs "Career Site Job Listing API"** on Apify: **3.7K total users, 755 monthly active users, 4.7★**, priced at **$4 / 1k jobs**.
  <https://apify.com/fantastic-jobs/career-site-job-listing-api>
- Their feed actor is currently **"Under maintenance"** ($2.90 / 1k).
- They say that **above 5,000 jobs/month their own API is a better deal**, so small and mid-size buyers on Apify are underserved.

### Pricing
- The old $12/1k reference price no longer holds. The current market rate is **$3–4 / 1k**.
- **Target: pay-per-result at $2.00–2.50 per 1,000 jobs.**
- Because there is no proxy cost and the payloads are plain JSON, compute cost per 1k jobs is tiny, so margin is high even at this price.

### Wedge / differentiation
We don't compete on breadth. We go deep on 6 ATSs and do the work buyers would otherwise do themselves:
1. **Change detection:** each job is tagged `new | changed | unchanged | expired` compared with the previous run. State is kept in an Apify key-value store. Incremental syncs only pay for what changed (`includeUnchanged: false`).
2. **Dedupe:** by stable job ID, with optional cross-board fingerprint dedupe.
3. **Rule-based normalisation:** salary min/max/currency/period (including pay-transparency text found in descriptions), location into city/region/ISO country/remote, and employment type.
4. **XML feed output** (Indeed-style `<source><job>`) for job-board owners, plus the JSON dataset.

### Risks
- **The real work is the company → ATS discovery list.** Fantastic.jobs covers **275k+ career sites and 60 ATSs**. Don't try to match that coverage. Go deep on the 6 ATSs, make the input easy (paste any careers URL and the ATS is auto-detected), and grow the seed list over time.
- ATS endpoints can change without notice. Adapters are isolated and fixture-tested, so a breakage stays contained to one file.
- Some data needs per-job detail calls: SmartRecruiters descriptions and Greenhouse structured pay ranges. Those calls are not made yet (TODO).

### Revenue scenario (owner's assumption)
30 active users × 30k jobs/month × $2.4 / 1k ≈ **$2.2k gross / month** → **~$1.7k after Apify's 20%**.

---

## Endpoints used

| ATS | Endpoint | Pagination |
|---|---|---|
| Greenhouse | `https://boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=true` | none |
| Lever | `https://api.lever.co/v0/postings/{slug}?mode=json` | none (returns all) |
| Ashby | `https://api.ashbyhq.com/posting-api/job-board/{slug}?includeCompensation=true` | none |
| SmartRecruiters | `https://api.smartrecruiters.com/v1/companies/{slug}/postings?limit=100&offset=N` | offset/limit |
| Workable | `https://apply.workable.com/api/v1/widget/accounts/{slug}?details=true` | none |
| Recruitee | `https://{slug}.recruitee.com/api/offers/` | none |

## Input (summary)

See `.actor/input_schema.json` for the full schema.

```json
{
  "greenhouse": ["airbnb"],
  "lever": ["spotify"],
  "ashby": ["ramp"],
  "smartrecruiters": ["Visa"],
  "workable": ["huggingface"],
  "recruitee": ["bunq"],
  "companyUrls": ["https://jobs.lever.co/plaid"],
  "outputFormat": "both",
  "changeDetection": true,
  "includeUnchanged": true,
  "includeExpired": true,
  "stateKey": "default"
}
```

## Output
- **Dataset:** one item per job, using the normalised `Job` type in `src/types.ts`: `id, ats, company, title, location(s), remote, workplaceType, department, employmentType, salary{min,max,currency,period}, url, postedAt, updatedAt, description, contentHash, changeType, firstSeenAt`.
- **`feed.xml`** in the run's default key-value store. A copy is also saved as `{stateKey}-feed.xml` in the named state store, which gives feed consumers a stable URL.
- **`RUN_SUMMARY`** in the default key-value store, with counts for new, changed, unchanged, expired and failed boards.
- **State:** stored in the **named** key-value store `ats-jobs-feed-state` under `stateKey`. A named store persists across runs, whereas the default store is per-run.

## Setup & run

Requires Node ≥ 20 (developed on Node 22).

```bash
npm install
npm run build        # TypeScript → dist/
npm test             # vitest unit tests (fixtures only, no network)
npm start            # run locally via tsx (src/main.ts)
npm run start:prod   # run compiled dist/main.js
```

For a local run, put your input in `storage/key_value_stores/default/INPUT.json`. With no input, the actor falls back to the bundled seed list in `data/seed-companies.json`.
To use the Apify CLI instead (`npm i -g apify-cli`), run `apify run` (or `npm run start:apify`).
Copy `.env.example` to `.env` only if you need an `APIFY_TOKEN`. Scraping itself needs no keys.

Deploy (not done yet): `apify login && apify push`.

## MVP status

| Area | Status |
|---|---|
| 6 ATS adapters (list endpoints) | ✅ implemented + fixture tests; Greenhouse & Ashby smoke-tested live |
| Salary / location / employment normalisation | ✅ rule-based, unit-tested |
| Dedupe (id + optional fingerprint) | ✅ |
| Change detection (new/changed/unchanged/expired, KV state) | ✅ failed boards never expire jobs |
| XML feed + JSON dataset | ✅ |
| Discovery: seed list + careers-URL → ATS detection | ✅ basic |
| Discovery: endpoint probing / careers-page sniffing | ⏳ TODO |
| SmartRecruiters descriptions, Greenhouse pay ranges (detail calls) | ⏳ TODO |
| Lever EU (`api.eu.lever.co`) | ⏳ TODO |
| Pay-per-event charging for XML-only runs | ⏳ TODO |
| State pruning for removed companies | ⏳ TODO |
| Apify Store listing / publish | ⏳ not started |
