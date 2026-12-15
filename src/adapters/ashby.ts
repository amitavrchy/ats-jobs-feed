import { countryFromName, htmlToText, normalizeEmploymentType, normalizeSalary, normalizeWorkplaceType, parseLocation, str, toIsoDate } from '../normalize/index.js';
import type { AtsAdapter, JobDraft, Location, Salary } from '../types.js';
import { asArray, asRecord, finishDraft, type Raw } from './common.js';

/**
 * Ashby Public Job Posting API — https://developers.ashbyhq.com/docs/public-job-posting-api
 * GET https://api.ashbyhq.com/posting-api/job-board/{slug}?includeCompensation=true
 */
function ashbySalary(comp: Raw): Salary | null {
    const components = [
        ...asArray(comp.summaryComponents),
        ...asArray(comp.compensationTiers).flatMap((t) => asArray(t.components)),
    ];
    const c = components.find((x) => /salary/i.test(String(x.compensationType ?? '')));
    if (c) {
        return normalizeSalary({
            min: c.minValue, max: c.maxValue, currency: c.currencyCode, period: c.interval,
            raw: str(comp.compensationTierSummary) ?? str(comp.scrapeableCompensationSalarySummary),
        });
    }
    const summary = str(comp.scrapeableCompensationSalarySummary) ?? str(comp.compensationTierSummary);
    return summary ? normalizeSalary({ raw: summary }) : null;
}

/** Parse a location string and fill the country from Ashby's structured postal address if needed. */
function ashbyLocation(raw: string | null, address: unknown): Location | null {
    if (!raw) return null;
    const loc = parseLocation(raw);
    if (loc.country) return loc;
    const c = str(asRecord(asRecord(address).postalAddress).addressCountry);
    const iso = c ? (/^[A-Za-z]{2}$/.test(c) ? c.toUpperCase() : countryFromName(c)) : null;
    return iso ? { ...loc, country: iso } : loc;
}

export const ashby: AtsAdapter = {
    ats: 'ashby',
    listUrl: (slug) => `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}?includeCompensation=true`,
    parse(body, slug) {
        return asArray(asRecord(body).jobs)
            .filter((j) => j.isListed !== false)
            .map((j): JobDraft => {
                const html = str(j.descriptionHtml);
                return finishDraft({
                    ats: 'ashby',
                    company: slug,
                    sourceId: String(j.id),
                    title: str(j.title) ?? '',
                    location: str(j.location),
                    locations: [ashbyLocation(str(j.location), j.address), ...asArray(j.secondaryLocations).map((l) => ashbyLocation(str(l.location), l.address))]
                        .filter((l): l is Location => l !== null)
                        .filter((l, i, all) => all.findIndex((x) => x.raw.toLowerCase() === l.raw.toLowerCase()) === i),
                    remote: j.isRemote === true,
                    workplaceType: normalizeWorkplaceType(j.workplaceType),
                    department: str(j.department) ?? str(j.team),
                    employmentType: normalizeEmploymentType(j.employmentType),
                    salary: j.compensation ? ashbySalary(asRecord(j.compensation)) : null,
                    url: str(j.jobUrl) ?? `https://jobs.ashbyhq.com/${slug}/${j.id}`,
                    applyUrl: str(j.applyUrl),
                    postedAt: toIsoDate(j.publishedAt),
                    updatedAt: toIsoDate(j.updatedAt),
                    description: str(j.descriptionPlain) ?? htmlToText(html),
                    descriptionHtml: html,
                });
            });
    },
};
