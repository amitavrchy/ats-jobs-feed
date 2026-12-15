import {
    decodeEntities, htmlToText, mergeSalaryRanges, normalizeEmploymentType, normalizeSalary, normalizeWorkplaceType,
    parseLocations, parseSalaryText, str, toIsoDate,
} from '../normalize/index.js';
import type { AtsAdapter, EmploymentType, JobDraft, Salary, WorkplaceType } from '../types.js';
import { asArray, asRecord, finishDraft, type Raw } from './common.js';

/**
 * Greenhouse Job Board API — https://developers.greenhouse.io/job-board.html
 * GET https://boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=true&pay_transparency=true  (no pagination)
 *
 * `pay_transparency=true` makes the *list* endpoint include `pay_input_ranges` per job
 * (verified live, 2026-12), so no per-job detail calls are needed for structured pay.
 * When a board has no structured ranges we parse the `<div class="pay-range">` block that
 * Greenhouse renders into `content`, and finally fall back to free-text extraction (finishDraft).
 */

/** Structured pay ranges (`min_cents`/`max_cents`) → one merged Salary. */
export function greenhousePayRanges(ranges: unknown): Salary | null {
    const parsed = asArray(ranges).map((r) => {
        const min = typeof r.min_cents === 'number' ? r.min_cents / 100 : null;
        const max = typeof r.max_cents === 'number' ? r.max_cents / 100 : null;
        const title = str(r.title);
        const cur = str(r.currency_type);
        const amount = [min, max].filter((n) => n !== null).join('-');
        return normalizeSalary({ min, max, currency: cur, period: title, raw: [title, `${amount} ${cur ?? ''}`.trim()].filter(Boolean).join(': ') });
    });
    return mergeSalaryRanges(parsed);
}

const PAY_RANGE_RE = /<div class="title">([\s\S]*?)<\/div>\s*<div class="pay-range">([\s\S]*?)<\/div>|<div class="pay-range">([\s\S]*?)<\/div>/gi;

/** Parse the pay-range blocks Greenhouse renders into job `content` HTML. */
export function greenhousePayFromContent(html: string | null): Salary | null {
    if (!html || !html.includes('pay-range')) return null;
    const ranges: (Salary | null)[] = [];
    for (const m of html.matchAll(PAY_RANGE_RE)) {
        const title = htmlToText(m[1] ?? '') ?? '';
        const range = htmlToText(m[2] ?? m[3] ?? '');
        if (!range) continue;
        const s = parseSalaryText(`${range} ${title}`.trim());
        if (s) ranges.push({ ...s, raw: [title, range].filter(Boolean).join(': ') });
    }
    return mergeSalaryRanges(ranges);
}

/** Read custom metadata fields boards commonly expose ("Workplace Type", "Employment Type", ...). */
function fromMetadata(metadata: unknown): { workplaceType: WorkplaceType | null; employmentType: EmploymentType | null } {
    let workplaceType: WorkplaceType | null = null;
    let employmentType: EmploymentType | null = null;
    for (const m of asArray(metadata)) {
        const name = String(m.name ?? '').toLowerCase();
        const value = Array.isArray(m.value) ? m.value.find((v: unknown) => typeof v === 'string') : m.value;
        if (typeof value !== 'string') continue;
        if (!workplaceType && /workplace|location type|remote/.test(name)) workplaceType = normalizeWorkplaceType(value);
        if (!employmentType && /employment|job type|time type|commitment|contract type|position type/.test(name)) {
            const e = normalizeEmploymentType(value);
            if (e !== 'other') employmentType = e;
        }
    }
    return { workplaceType, employmentType };
}

export const greenhouse: AtsAdapter = {
    ats: 'greenhouse',
    listUrl: (slug) => `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs?content=true&pay_transparency=true`,
    parse(body, slug) {
        return asArray(asRecord(body).jobs).map((j: Raw): JobDraft => {
            const html = typeof j.content === 'string' ? decodeEntities(j.content) : null;
            const offices = asArray(j.offices).map((o) => str(o.location) ?? str(o.name));
            const locations = parseLocations([str(asRecord(j.location).name), ...offices]);
            const meta = fromMetadata(j.metadata);
            return finishDraft({
                ats: 'greenhouse',
                company: slug,
                sourceId: String(j.id),
                title: str(j.title) ?? '',
                location: str(asRecord(j.location).name),
                locations,
                remote: false,
                workplaceType: meta.workplaceType,
                department: str(asArray(j.departments)[0]?.name),
                employmentType: meta.employmentType,
                salary: greenhousePayRanges(j.pay_input_ranges) ?? greenhousePayFromContent(html),
                url: str(j.absolute_url) ?? `https://job-boards.greenhouse.io/${slug}/jobs/${j.id}`,
                applyUrl: str(j.absolute_url),
                postedAt: toIsoDate(j.first_published),
                updatedAt: toIsoDate(j.updated_at),
                description: htmlToText(html),
                descriptionHtml: html,
            });
        });
    },
};
