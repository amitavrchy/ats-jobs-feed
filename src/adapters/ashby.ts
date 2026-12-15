import { htmlToText, normalizeEmploymentType, normalizeSalary, normalizeWorkplaceType, parseLocations, str, toIsoDate } from '../normalize/index.js';
import type { AtsAdapter, JobDraft, Salary } from '../types.js';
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
                    locations: parseLocations([str(j.location), ...asArray(j.secondaryLocations).map((l) => str(l.location))]),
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
