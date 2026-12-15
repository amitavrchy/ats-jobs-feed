# Live verification

Last run: 2026-12-15 via `npm run verify:live -- --write` (src/cli/live-verify.ts).
Every board goes through the production crawler (fallbacks, pagination, detail calls, custom domains).
SmartRecruiters boards are capped at 25 jobs to bound the number of detail calls.

Percentages are field coverage among fetched jobs (description, salary min/max, ISO country of
the primary location, employment type, workplace type).

| ATS | Board | Result | Jobs | Pages | Description | Salary | Country | Employment | Workplace | Notes |
|---|---|---|---|---|---|---|---|---|---|---|
| greenhouse | `discord` | ✅ | 27 | 1 | 100% | 100% | 19% | 0% | 19% | pay_input_ranges via pay_transparency=true |
| greenhouse | `airbnb` | ✅ | 177 | 1 | 100% | 84% | 95% | 0% | 100% | metadata Workplace Type |
| lever | `zoox` | ✅ | 260 | 1 | 100% | 99% | 100% | 96% | 100% | US data centre, salaryRange |
| lever | `leverdemo` (eu) | ✅ | 324 | 1 | 100% | 1% | 68% | 82% | 0% | EU data centre (api.eu.lever.co) |
| ashby | `ramp` | ✅ | 187 | 1 | 100% | 96% | 100% | 100% | 100% | compensation tiers |
| smartrecruiters | `BoschGroup` | ✅ | 25 (capped at 25) | 1 | 100% | 0% | 100% | 100% | 28% | paginated list + detail calls (capped) |
| smartrecruiters | `Equinox` | ✅ | 25 (capped at 25) | 1 | 100% | 64% | 100% | 100% | 4% | paginated list + detail calls (capped) |
| workable | `huggingface` | ✅ | 7 | 1 | 100% | 0% | 100% | 100% | 100% | widget API |
| recruitee | `bunq` | ✅ | 20 | 1 | 100% | 100% | 100% | 100% | 100% | subdomain, multi-location |
| recruitee | `jobs.channable.com` | ✅ | 9 | 1 | 100% | 56% | 100% | 100% | 100% | custom careers domain |

HTTP requests: 60, retries: 0.
