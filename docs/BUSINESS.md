# Business brief (internal, not part of the Store page)


Owner: Arafat Mannan.

## Demand (proven)
- **Fantastic.jobs "Career Site Job Listing API"** on Apify: **3.7K total users, 755 monthly active users, 4.7★**, priced at **$4 / 1k jobs**.
  <https://apify.com/fantastic-jobs/career-site-job-listing-api>
- Their feed actor is currently **"Under maintenance"** ($2.90 / 1k).
- They say that **above 5,000 jobs/month their own API is a better deal**, so small and mid-size buyers on Apify are underserved.

## Pricing
- The old $12/1k reference price no longer holds. The current market rate is **$3–4 / 1k**.
- **Target: pay-per-result at $2.00–2.50 per 1,000 jobs.**
- Because there is no proxy cost and the payloads are plain JSON, compute cost per 1k jobs is tiny, so margin is high even at this price.

## Wedge / differentiation
We don't compete on breadth. We go deep on 6 ATSs and do the work buyers would otherwise do themselves:
1. **Change detection:** each job is tagged `new | changed | unchanged | expired` compared with the previous run. State is kept in an Apify key-value store. Incremental syncs only pay for what changed (`includeUnchanged: false`).
2. **Dedupe:** by stable job ID, with optional cross-board fingerprint dedupe.
3. **Rule-based normalisation:** salary min/max/currency/period (including pay-transparency text found in descriptions), location into city/region/ISO country/remote, and employment type.
4. **XML feed output** (Indeed-style `<source><job>`) for job-board owners, plus the JSON dataset.

## Risks
- **The real work is the company → ATS discovery list.** Fantastic.jobs covers **275k+ career sites and 60 ATSs**. Don't try to match that coverage. Go deep on the 6 ATSs, make the input easy (paste any careers URL and the ATS is auto-detected), and grow the seed list over time.
- ATS endpoints can change without notice. Adapters are isolated and fixture-tested, so a breakage stays contained to one file.
- Per-job detail calls (SmartRecruiters descriptions) multiply request counts; they are rate limited and optional (`fetchDetails`).

## Revenue scenario (owner's assumption)
30 active users × 30k jobs/month × $2.4 / 1k ≈ **$2.2k gross / month** → **~$1.7k after Apify's 20%**.
