import type { Job } from '../types.js';

/**
 * Job-board-friendly XML feed (Indeed-style <source><job>…</job></source>),
 * which most job-board software and aggregators can ingest.
 *
 * TODO: alternative schemas (e.g. Google for Jobs JSON-LD, LinkedIn, Jooble) via a `feedFormat` option.
 */

export interface XmlFeedOptions {
    publisher?: string;
    publisherUrl?: string;
    lastBuildDate?: string;
}

// Control characters and non-characters that are illegal in XML 1.0.
const XML_INVALID = /[\x00-\x08\x0B\x0C\x0E-\x1F￾￿]/g;

export const escapeXml = (s: string): string =>
    s.replace(XML_INVALID, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/** CDATA section that is safe even when the text contains "]]>". */
export const cdata = (s: string): string => `<![CDATA[${s.replace(XML_INVALID, '').replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;

const el = (name: string, value: string | number | null | undefined, asCdata = false): string =>
    value === null || value === undefined || value === ''
        ? ''
        : `    <${name}>${asCdata ? cdata(String(value)) : escapeXml(String(value))}</${name}>\n`;

function salaryText(j: Job): string | null {
    const s = j.salary;
    if (!s || (s.min === null && s.max === null)) return null;
    const range = s.min !== null && s.max !== null && s.min !== s.max ? `${s.min}-${s.max}` : String(s.min ?? s.max);
    return [s.currency, range, s.period ? `per ${s.period}` : null].filter(Boolean).join(' ');
}

export function jobToXml(j: Job): string {
    const loc = j.locations[0];
    return (
        '  <job>\n' +
        el('title', j.title, true) +
        el('date', j.postedAt ?? j.firstSeenAt ?? j.scrapedAt, true) +
        el('referencenumber', j.id, true) +
        el('url', j.url, true) +
        el('company', j.company, true) +
        el('sourcename', j.ats) +
        el('city', loc?.city, true) +
        el('state', loc?.region, true) +
        el('country', loc?.country, true) +
        el('location', j.location, true) +
        el('remotetype', j.remote ? 'Fully remote' : j.workplaceType === 'hybrid' ? 'Hybrid' : null, true) +
        el('description', j.descriptionHtml ?? j.description, true) +
        el('salary', salaryText(j), true) +
        el('salary_min', j.salary?.min) +
        el('salary_max', j.salary?.max) +
        el('salary_currency', j.salary?.currency) +
        el('salary_period', j.salary?.period) +
        el('jobtype', j.employmentType, true) +
        el('category', j.department, true) +
        el('changetype', j.changeType) +
        '  </job>\n'
    );
}

/** Build the full feed. Expired jobs are always excluded (a feed lists live jobs only). */
export function buildXmlFeed(jobs: Job[], opts: XmlFeedOptions = {}): string {
    const live = jobs.filter((j) => j.changeType !== 'expired');
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n<source>\n' +
        `  <publisher>${escapeXml(opts.publisher ?? 'ats-jobs-feed')}</publisher>\n` +
        (opts.publisherUrl ? `  <publisherurl>${escapeXml(opts.publisherUrl)}</publisherurl>\n` : '') +
        `  <lastBuildDate>${escapeXml(opts.lastBuildDate ?? new Date().toISOString())}</lastBuildDate>\n` +
        live.map(jobToXml).join('') +
        '</source>\n'
    );
}
