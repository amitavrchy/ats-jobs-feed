# ATS Jobs Feed — Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee

Pull live job listings straight from the **public career-site APIs of 6 applicant tracking systems**, get them **normalised**, **deduplicated** and **tagged as new / changed / expired** since your last run, and receive a **job-board-ready XML feed**. No proxies, no logins, no scraping of rendered pages.

## What you get

- **6 ATSs:** Greenhouse, Lever (US and EU data centres), Ashby, SmartRecruiters, Workable, Recruitee (including custom careers domains).
- **Change detection:** every job is `new`, `changed`, `unchanged` or `expired` compared with the previous run. Run on a schedule and pay only for what you need (`includeUnchanged: false`).
- **Normalised data:** salary (min / max / currency / period, from structured pay fields and from pay-transparency text), location (city, region, ISO country, remote flag), workplace type (`remote` / `hybrid` / `onsite`) and employment type.
- **Company → ATS discovery:** give a company name, domain or careers URL. The actor scans the careers page for embedded boards and probes all 6 APIs. Or run `mode: discover` to just build a list of boards.
- **XML feed** (`feed.xml`, Indeed-style `<source><job>`) for job-board owners, saved under a stable key in a named store.
- **Polite and robust:** per-host rate limiting, retries with exponential backoff and `Retry-After`, graceful handling of 404 / 429 / 5xx and empty boards. A board that fails never expires its jobs.

## Quick start

```json
{
  "greenhouse": ["discord"],
  "lever": ["zoox"],
  "ashby": ["ramp"],
  "workable": ["huggingface"],
  "recruitee": ["bunq"],
  "outputFormat": "both"
}
```

Don't know the ATS? Use `companyUrls` (any ATS or careers URL) or `companies` (names / domains):

```json
{ "companies": ["Hugging Face", "ramp.com", "https://careers.example.com"], "outputFormat": "json" }
```

## Input

| Field | Description |
|---|---|
| `mode` | `scrape` (default) fetches jobs. `discover` only resolves `companies` to ATS boards. |
| `greenhouse`, `lever`, `ashby`, `smartrecruiters`, `workable`, `recruitee` | Board slugs or full board URLs. Lever: `eu:slug` forces the EU data centre. Recruitee: a custom domain like `jobs.example.com` works. |
| `companyUrls` | ATS or careers URLs; the ATS is detected automatically. |
| `companies` | Names, domains or careers URLs, resolved by discovery. |
| `outputFormat` | `json`, `xml` or `both`. |
| `changeDetection`, `includeUnchanged`, `includeExpired`, `stateKey`, `stateStoreName`, `stateRetentionDays` | Change-detection controls. State lives in a **named** key-value store so it persists between runs. |
| `fetchDetails` | Per-job detail calls (SmartRecruiters descriptions). |
| `leverEuFallback` | Retry Lever boards on `api.eu.lever.co` after a 404. |
| `maxJobsPerCompany` | Cap per board. A capped board never expires jobs. |
| `discoverProbeByName`, `discoveryMinConfidence`, `saveDiscoveredToSeed` | Discovery behaviour. |
| `maxConcurrency`, `detailConcurrency`, `requestsPerSecondPerHost`, `maxRetries`, `requestTimeoutSecs` | Performance and politeness. |

Full descriptions are in the input form (`.actor/input_schema.json`).

## Output

**Dataset** (one item per job):

```json
{
  "id": "greenhouse:discord:8945798002",
  "ats": "greenhouse",
  "company": "discord",
  "title": "Account Executive, Media & Entertainment",
  "location": "Los Angeles Metropolitan Area or New York City Metropolitan Area",
  "locations": [{ "raw": "...", "city": null, "region": null, "country": "US", "remote": false }],
  "remote": false,
  "workplaceType": null,
  "department": "Sales",
  "employmentType": "full_time",
  "salary": { "min": 272000, "max": 306000, "currency": "USD", "period": "year", "raw": "On Target Earnings: ..." },
  "url": "https://job-boards.greenhouse.io/discord/jobs/8945798002",
  "postedAt": "2026-11-01T14:00:00.000Z",
  "description": "...",
  "contentHash": "…",
  "changeType": "new",
  "firstSeenAt": "2026-12-15T10:00:00.000Z"
}
```

- **`feed.xml`** in the run's key-value store. A copy named `{stateKey}-feed.xml` is kept in the named state store for a stable URL. Expired jobs are never in the feed.
- **`RUN_SUMMARY`**: counts (new / changed / unchanged / expired), per-board status, HTTP requests / retries, billing details.
- **Discover mode:** one dataset row per input (`status`, `ats`, `slug`, `jobCount`, `confidence`, `method`, all `matches`), plus `SEED_LIST` and `DISCOVERED_SEED` records.

`contentHash` ignores timestamps: only real content changes produce `changed`.

## Pricing

Pay-per-event:

| Event | Price | When |
|---|---|---|
| `job` | **$0.0022** (≈ $2.20 / 1,000 jobs) | One unique job delivered in the dataset and/or `feed.xml`. A job in both is charged once, so XML-only runs are billed too. |
| `company-discovery` | $0.002 | One company looked up in `discover` mode. |

Your max-charge budget is respected: if it would be exceeded the run stops delivering and the remaining jobs arrive in the next run. Pricing config: `.actor/pay_per_event.json`. If the actor is switched to plain pay-per-result, XML-only runs push one compact index row per job so they stay billable.

## FAQ

**How do I find a company's slug?** Open its careers page. `jobs.lever.co/acme` → slug `acme`. Or just give the company name in `companies`.

**Lever says not found.** Boards on the EU data centre are retried automatically on `api.eu.lever.co`; or write `eu:slug`.

**How do I get only changes?** Set `includeUnchanged: false` and schedule the actor with the same `stateKey`.

**Do I need proxies?** No. All endpoints are public JSON APIs.

**Can I run several independent feeds?** Yes, use a different `stateKey` per feed.

## Limitations

- Only the 6 ATSs above; a company on another ATS (Workday, iCIMS, …) is reported as not found.
- Discovery by name is heuristic. `low` confidence matches may be a different company with the same slug, so check `confidence`.
- SmartRecruiters descriptions need one request per job, which is slower on big boards. SmartRecruiters has no structured salary; Workable's widget API has none either (salary only if stated in the text).
- Names/slugs that the ATS answers with an empty board (SmartRecruiters returns `200` with 0 jobs for unknown identifiers) cannot be told apart from empty boards.
- Respect each employer's terms and applicable data laws when reusing listings.

## Development

Requires Node ≥ 20. See `CLAUDE.md` for architecture and conventions.

```bash
npm install
npm run build          # TypeScript → dist/
npm test               # vitest, fixtures only, no network
npm run typecheck
npm start              # local run; input from storage/key_value_stores/default/INPUT.json (sample: sample-input.json)
npm run verify:live    # hits real boards; add -- --write to refresh docs/LIVE_VERIFICATION.md
npm run seed:extend -- "Hugging Face" ramp.com   # grow data/seed-companies.json
```

Live verification record: `docs/LIVE_VERIFICATION.md`. Business notes: `docs/BUSINESS.md`.
