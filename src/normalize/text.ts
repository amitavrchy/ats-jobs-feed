const NAMED_ENTITIES: Record<string, string> = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—',
    hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', euro: '€', pound: '£', bull: '•',
};

export function decodeEntities(input: string): string {
    return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
        if (code[0] === '#') {
            const n = code[1]?.toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
            return Number.isFinite(n) ? String.fromCodePoint(n) : match;
        }
        return NAMED_ENTITIES[code.toLowerCase()] ?? match;
    });
}

/** Very small HTML → text converter (good enough for job descriptions). */
export function htmlToText(html: string | null | undefined): string | null {
    if (!html) return null;
    const text = decodeEntities(
        html
            .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, '')
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<\/(p|div|li|h[1-6]|ul|ol|tr)>/gi, '\n')
            .replace(/<li[^>]*>/gi, '• ')
            .replace(/<[^>]+>/g, ''),
    )
        .replace(/[ \t ]+/g, ' ')
        .replace(/ *\n */g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    return text || null;
}

/** Normalise anything date-like (ISO string, epoch ms, "2024-01-10 12:00:00 UTC") to ISO-8601 or null. */
export function toIsoDate(value: unknown): string | null {
    if (value === null || value === undefined || value === '') return null;
    let d: Date;
    if (typeof value === 'number') d = new Date(value);
    else if (typeof value === 'string') {
        const s = value.trim().replace(/ UTC$/, 'Z').replace(/^(\d{4}-\d{2}-\d{2}) (\d)/, '$1T$2');
        d = new Date(s);
    } else return null;
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
