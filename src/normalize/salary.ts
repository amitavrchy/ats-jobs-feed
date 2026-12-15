import type { Salary, SalaryPeriod } from '../types.js';

/**
 * Rule-based salary normalisation.
 *  - `normalizeSalary` for structured ATS fields (Lever salaryRange, Ashby compensation, Recruitee salary)
 *  - `parseSalaryText` for free text such as "$120k – $150k per year"
 *  - `extractSalaryFromText` for scanning a description (stricter: needs a currency marker)
 *
 * TODO: currency conversion to a reference currency (optional output field).
 * TODO: more locales (e.g. "120.000 € brutto/Jahr", "£40-45k pro rata").
 */

const SYMBOLS: [RegExp, string][] = [
    [/US\$|USD/i, 'USD'],
    [/C\$|CA\$|CAD/i, 'CAD'],
    [/A\$|AU\$|AUD/i, 'AUD'],
    [/NZ\$|NZD/i, 'NZD'],
    [/S\$|SGD/i, 'SGD'],
    [/R\$|BRL/i, 'BRL'],
    [/€|EUR/i, 'EUR'],
    [/£|GBP/i, 'GBP'],
    [/₹|INR/i, 'INR'],
    [/¥|JPY/i, 'JPY'],
    [/\bCHF\b/i, 'CHF'],
    [/\bSEK\b/i, 'SEK'],
    [/\bNOK\b/i, 'NOK'],
    [/\bDKK\b/i, 'DKK'],
    [/zł|\bPLN\b/i, 'PLN'],
    [/\bMXN\b/i, 'MXN'],
    [/\bZAR\b/i, 'ZAR'],
    [/\$/, 'USD'],
];

export function detectCurrency(text: string): string | null {
    for (const [re, code] of SYMBOLS) if (re.test(text)) return code;
    return null;
}

export function normalizePeriod(value: unknown): SalaryPeriod | null {
    if (typeof value !== 'string' || !value.trim()) return null;
    const v = value.toLowerCase();
    if (/hour|hourly|\bhr\b|\/h\b/.test(v)) return 'hour';
    if (/\bday\b|daily|per-day/.test(v)) return 'day';
    if (/week/.test(v)) return 'week';
    if (/month|\bmo\b/.test(v)) return 'month';
    if (/year|annum|annual|\byr\b|\bp\.?a\.?\b|salary/.test(v)) return 'year';
    return null;
}

const NUMBER_RE = /(\d{1,3}(?:[,.\s]\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*([kKmM])?(?![a-zA-Z0-9])/g;

function toNumber(digits: string, suffix: string | undefined): number {
    let n: number;
    if (/^\d{1,3}([,.\s]\d{3})+(\.\d+)?$/.test(digits)) {
        // thousands separators: "120,000" / "120.000" / "120 000"
        n = parseFloat(digits.replace(/[,\s]/g, '').replace(/\.(?=\d{3}(\D|$))/g, ''));
    } else n = parseFloat(digits);
    if (suffix?.toLowerCase() === 'k') n *= 1_000;
    if (suffix?.toLowerCase() === 'm') n *= 1_000_000;
    return n;
}

const finite = (n: unknown): number | null => {
    const v = typeof n === 'string' ? parseFloat(n) : n;
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
};

/** Structured salary → Salary (or null when nothing usable). */
export function normalizeSalary(input: {
    min?: unknown; max?: unknown; currency?: unknown; period?: unknown; raw?: string | null;
}): Salary | null {
    let min = finite(input.min);
    let max = finite(input.max);
    if (min === null && max === null) return input.raw ? parseSalaryText(input.raw) : null;
    if (min !== null && max !== null && min > max) [min, max] = [max, min];
    const currency = typeof input.currency === 'string' && input.currency.trim()
        ? (detectCurrency(input.currency) ?? input.currency.trim().toUpperCase())
        : null;
    return { min, max, currency, period: normalizePeriod(input.period) ?? inferPeriod(max ?? min), raw: input.raw ?? null };
}

/** Guess a period from magnitude when nothing explicit is given. */
function inferPeriod(amount: number | null): SalaryPeriod | null {
    if (amount === null) return null;
    if (amount >= 10_000) return 'year';
    if (amount < 500) return 'hour';
    return null;
}

/** Free-text salary → Salary. Returns null if no number is found. */
export function parseSalaryText(text: string | null | undefined): Salary | null {
    if (!text || !text.trim()) return null;
    const nums = [...text.matchAll(NUMBER_RE)].map((m) => toNumber(m[1] ?? '', m[2])).filter((n) => n > 0);
    if (nums.length === 0) return null;
    let min: number | null = nums[0] ?? null;
    let max: number | null = nums.length > 1 ? (nums[1] ?? null) : min;
    // "$120 - 150k": the suffix only on the second number applies to both.
    if (min !== null && max !== null && max >= 1000 && min < 1000 && max / min >= 100) min *= 1000;
    if (nums.length === 1) {
        if (/\b(up to|max(imum)?|to)\b/i.test(text)) min = null;
        else if (/\b(from|min(imum)?|starting|at least)\b/i.test(text)) max = null;
    }
    if (min !== null && max !== null && min > max) [min, max] = [max, min];
    return {
        min,
        max,
        currency: detectCurrency(text),
        period: normalizePeriod(text) ?? inferPeriod(max ?? min),
        raw: text.trim(),
    };
}

const RANGE_IN_TEXT = new RegExp(
    String.raw`(?:US\$|C\$|CA\$|A\$|AU\$|[$€£₹]|\b(?:USD|EUR|GBP|CAD|AUD|CHF|INR)\b)\s?\d[\d,.\s]*[kK]?` +
        String.raw`(?:\s*(?:-|–|—|to)\s*(?:US\$|C\$|CA\$|A\$|AU\$|[$€£₹]|\b(?:USD|EUR|GBP|CAD|AUD|CHF|INR)\b)?\s?\d[\d,.\s]*[kK]?)?` +
        String.raw`(?:\s*(?:USD|EUR|GBP|CAD|AUD|CHF|INR))?` +
        String.raw`(?:\s*(?:per|\/|a|an)\s*(?:year|yr|annum|hour|hr|month|week|day))?`,
    'i',
);

/** Scan a description for a currency-anchored salary (e.g. pay-transparency blurbs). */
export function extractSalaryFromText(text: string | null | undefined): Salary | null {
    if (!text) return null;
    const m = text.match(RANGE_IN_TEXT);
    if (!m) return null;
    const parsed = parseSalaryText(m[0].trim());
    // ignore tiny amounts like "$50 gift card" unless the text explicitly says hourly
    if (!parsed || ((parsed.max ?? parsed.min ?? 0) < 1000 && normalizePeriod(m[0]) !== 'hour')) return null;
    return parsed;
}

/**
 * Combine several structured ranges (e.g. Greenhouse pay zones / per-location ranges)
 * into one overall range: lowest min .. highest max, in the first range's currency.
 */
export function mergeSalaryRanges(ranges: (Salary | null)[]): Salary | null {
    const list = ranges.filter((r): r is Salary => r !== null && (r.min !== null || r.max !== null));
    const first = list[0];
    if (!first) return null;
    const same = list.filter((r) => r.currency === first.currency && r.period === first.period);
    const mins = same.map((r) => r.min ?? r.max).filter((n): n is number => n !== null);
    const maxs = same.map((r) => r.max ?? r.min).filter((n): n is number => n !== null);
    const raws = same.map((r) => r.raw).filter((s): s is string => Boolean(s));
    return {
        min: mins.length ? Math.min(...mins) : null,
        max: maxs.length ? Math.max(...maxs) : null,
        currency: first.currency,
        period: first.period,
        raw: raws.length ? raws.join(' | ') : null,
    };
}
