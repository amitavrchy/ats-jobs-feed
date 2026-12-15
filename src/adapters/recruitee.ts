import { htmlToText, locationFromParts, normalizeEmploymentType, normalizeSalary, parseLocations, str, toIsoDate } from '../normalize/index.js';
import type { AtsAdapter, JobDraft, Location } from '../types.js';
import { asArray, asRecord, finishDraft } from './common.js';

/**
 * Recruitee Careers Site API — https://docs.recruitee.com/reference/offers
 * GET https://{slug}.recruitee.com/api/offers/
 *
 * Companies with a Recruitee-hosted custom careers domain (e.g. jobs.channable.com) serve the
 * very same API at https://{domain}/api/offers/ — so a slug containing a dot is treated as a host.
 * Discovery prefers resolving custom domains to the canonical `{slug}.recruitee.com` subdomain
 * (see `recruiteeSubdomainFromOffers`) so job ids stay stable if the company changes domains.
 */
export const isRecruiteeCustomDomain = (slug: string): boolean => slug.includes('.');

export function recruiteeBaseUrl(slug: string): string {
    if (!isRecruiteeCustomDomain(slug)) return `https://${encodeURIComponent(slug)}.recruitee.com`;
    const host = slug.replace(/^https?:\/\//i, '').replace(/[/?#].*$/, '').toLowerCase();
    return `https://${host}`;
}

/** Canonical Recruitee subdomain from an offers payload (`mailbox_email: job.x@{sub}.recruitee.com`). */
export function recruiteeSubdomainFromOffers(body: unknown): string | null {
    for (const o of asArray(asRecord(body).offers)) {
        const m = String(o.mailbox_email ?? '').match(/@([a-z0-9-]+)\.recruitee\.com$/i);
        if (m?.[1]) return m[1].toLowerCase();
        const u = String(o.careers_url ?? '').match(/^https?:\/\/([a-z0-9-]+)\.recruitee\.com\//i);
        if (u?.[1]) return u[1].toLowerCase();
    }
    return null;
}

export const recruitee: AtsAdapter = {
    ats: 'recruitee',
    listUrl: (slug) => `${recruiteeBaseUrl(slug)}/api/offers/`,
    parse(body, slug) {
        return asArray(asRecord(body).offers)
            .filter((o) => !o.status || o.status === 'published')
            .map((o): JobDraft => {
                const remote = o.remote === true;
                const multi = asArray(o.locations)
                    .map((l) => locationFromParts({ city: str(l.city), region: str(l.state), country: str(l.country_code) ?? str(l.country), remote }))
                    .filter((l): l is Location => l !== null);
                const structured = locationFromParts({ city: str(o.city), region: str(o.state_name), country: str(o.country_code) ?? str(o.country), remote });
                const locations = multi.length ? multi : structured ? [structured] : parseLocations([str(o.location)]);
                const html = [str(o.description), str(o.requirements)].filter(Boolean).join('\n') || null;
                const s = o.salary ? asRecord(o.salary) : null;
                return finishDraft({
                    ats: 'recruitee',
                    company: slug,
                    sourceId: String(o.id),
                    title: str(o.title) ?? '',
                    location: str(o.location) ?? locations[0]?.raw ?? null,
                    locations,
                    remote,
                    workplaceType: remote ? 'remote' : o.hybrid === true ? 'hybrid' : o.on_site === true ? 'onsite' : null,
                    department: str(o.department),
                    employmentType: normalizeEmploymentType(o.employment_type_code),
                    salary: s ? normalizeSalary({ min: s.min, max: s.max, currency: s.currency, period: s.period }) : null,
                    url: str(o.careers_url) ?? `${recruiteeBaseUrl(slug)}/o/${o.slug ?? o.id}`,
                    applyUrl: str(o.careers_apply_url),
                    postedAt: toIsoDate(o.published_at ?? o.created_at),
                    updatedAt: toIsoDate(o.updated_at),
                    description: htmlToText(html),
                    descriptionHtml: html,
                });
            });
    },
};
