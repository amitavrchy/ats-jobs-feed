import type { Location } from '../types.js';

/**
 * Rule-based location parser. Turns strings like "San Francisco, CA",
 * "Remote - US", "London, United Kingdom" into { city, region, country(ISO2), remote }.
 *
 * TODO: larger country/region gazetteer; city → country lookup (e.g. "Berlin" alone).
 */

const COUNTRY_NAMES: Record<string, string> = {
    'united states': 'US', 'united states of america': 'US', usa: 'US', us: 'US', 'u.s.': 'US', 'u.s.a.': 'US', america: 'US',
    'united kingdom': 'GB', uk: 'GB', 'u.k.': 'GB', 'great britain': 'GB', england: 'GB', scotland: 'GB', wales: 'GB', 'northern ireland': 'GB',
    canada: 'CA', germany: 'DE', deutschland: 'DE', france: 'FR', spain: 'ES', portugal: 'PT', italy: 'IT',
    netherlands: 'NL', 'the netherlands': 'NL', belgium: 'BE', ireland: 'IE', switzerland: 'CH', austria: 'AT',
    sweden: 'SE', norway: 'NO', denmark: 'DK', finland: 'FI', poland: 'PL', czechia: 'CZ', 'czech republic': 'CZ',
    romania: 'RO', greece: 'GR', estonia: 'EE', lithuania: 'LT', latvia: 'LV', ukraine: 'UA', israel: 'IL',
    india: 'IN', singapore: 'SG', japan: 'JP', china: 'CN', 'hong kong': 'HK', 'south korea': 'KR', korea: 'KR',
    australia: 'AU', 'new zealand': 'NZ', brazil: 'BR', mexico: 'MX', argentina: 'AR', colombia: 'CO', chile: 'CL',
    'south africa': 'ZA', nigeria: 'NG', kenya: 'KE', egypt: 'EG', 'united arab emirates': 'AE', uae: 'AE',
    turkey: 'TR', 'türkiye': 'TR', philippines: 'PH', indonesia: 'ID', vietnam: 'VN', bangladesh: 'BD', pakistan: 'PK',
    hungary: 'HU', slovakia: 'SK', slovenia: 'SI', croatia: 'HR', serbia: 'RS', bulgaria: 'BG', luxembourg: 'LU',
    iceland: 'IS', malta: 'MT', cyprus: 'CY', 'bosnia and herzegovina': 'BA', 'north macedonia': 'MK', albania: 'AL',
    moldova: 'MD', armenia: 'AM', 'saudi arabia': 'SA', qatar: 'QA', bahrain: 'BH', kuwait: 'KW',
    oman: 'OM', jordan: 'JO', lebanon: 'LB', morocco: 'MA', tunisia: 'TN', ghana: 'GH', rwanda: 'RW', uganda: 'UG',
    ethiopia: 'ET', tanzania: 'TZ', 'sri lanka': 'LK', nepal: 'NP', thailand: 'TH', malaysia: 'MY', taiwan: 'TW',
    peru: 'PE', uruguay: 'UY', ecuador: 'EC', 'costa rica': 'CR', panama: 'PA', guatemala: 'GT',
    'dominican republic': 'DO', 'puerto rico': 'PR', venezuela: 'VE', bolivia: 'BO', paraguay: 'PY',
    'republic of ireland': 'IE', 'korea, republic of': 'KR', 'viet nam': 'VN', 'russian federation': 'RU', russia: 'RU',
    belarus: 'BY', kazakhstan: 'KZ', uzbekistan: 'UZ', 'czech': 'CZ', holland: 'NL', 'south korea (republic of korea)': 'KR',
};

const ISO2 = new Set(Object.values(COUNTRY_NAMES));

const US_STATES: Record<string, string> = {
    AL: 'alabama', AK: 'alaska', AZ: 'arizona', AR: 'arkansas', CA: 'california', CO: 'colorado', CT: 'connecticut',
    DE: 'delaware', FL: 'florida', GA: 'georgia', HI: 'hawaii', ID: 'idaho', IL: 'illinois', IN: 'indiana', IA: 'iowa',
    KS: 'kansas', KY: 'kentucky', LA: 'louisiana', ME: 'maine', MD: 'maryland', MA: 'massachusetts', MI: 'michigan',
    MN: 'minnesota', MS: 'mississippi', MO: 'missouri', MT: 'montana', NE: 'nebraska', NV: 'nevada', NH: 'new hampshire',
    NJ: 'new jersey', NM: 'new mexico', NY: 'new york', NC: 'north carolina', ND: 'north dakota', OH: 'ohio',
    OK: 'oklahoma', OR: 'oregon', PA: 'pennsylvania', RI: 'rhode island', SC: 'south carolina', SD: 'south dakota',
    TN: 'tennessee', TX: 'texas', UT: 'utah', VT: 'vermont', VA: 'virginia', WA: 'washington', WV: 'west virginia',
    WI: 'wisconsin', WY: 'wyoming', DC: 'district of columbia',
};
const US_STATE_NAMES = new Set(Object.values(US_STATES));
const CA_PROVINCES = new Set(['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT']);

const REMOTE_RE = /\b(remote|anywhere|work from home|wfh|distributed|telecommute)\b/i;
const NOISE_RE = /\b(remote|anywhere|work from home|wfh|distributed|telecommute|hybrid|on-?site|in-?office|only|first|hq|headquarters|main office)\b/gi;

export const countryFromName = (s: string): string | null => COUNTRY_NAMES[s.trim().toLowerCase()] ?? null;

const isUsState = (s: string) => (s.length === 2 && s.toUpperCase() in US_STATES) || US_STATE_NAMES.has(s.toLowerCase());
const isCaProvince = (s: string) => CA_PROVINCES.has(s.toUpperCase());

/** Split a multi-location string ("NYC; SF | Remote") into single location strings. */
export function splitLocations(raw: string | null | undefined): string[] {
    if (!raw) return [];
    return raw.split(/\s*(?:;|\||\s\/\s)\s*/).map((s) => s.trim()).filter(Boolean);
}

export function parseLocation(raw: string): Location {
    const remote = REMOTE_RE.test(raw);
    const cleaned = raw.replace(/\s[-–—]\s/g, ',').replace(/[()[\]]/g, ',').replace(NOISE_RE, ',');
    const parts = cleaned.split(',').map((p) => p.trim()).filter((p) => p && p !== '-');

    let city: string | null = null;
    let region: string | null = null;
    let country: string | null = null;

    // 1. trailing full country name / alias
    const last = parts.at(-1);
    if (last && countryFromName(last)) {
        country = countryFromName(last);
        parts.pop();
    } else if (last && parts.length >= 3 && /^[A-Za-z]{2}$/.test(last) && ISO2.has(last.toUpperCase())) {
        // "Toronto, ON, CA" → ISO2 country after a region code
        country = last.toUpperCase();
        parts.pop();
    }
    // 2. trailing region (US state / CA province) or ISO2 country code
    const tail = parts.at(-1);
    if (tail && (parts.length >= 2 || !country)) {
        if (isUsState(tail)) {
            region = tail.length === 2 ? tail.toUpperCase() : tail;
            country ??= 'US';
            parts.pop();
        } else if (/^[A-Za-z]{2}$/.test(tail) && isCaProvince(tail)) {
            region = tail.toUpperCase();
            country ??= 'CA';
            parts.pop();
        } else if (!country && /^[A-Z]{2}$/.test(tail) && ISO2.has(tail)) {
            country = tail;
            parts.pop();
        }
    }
    // 3. remainder: city[, region]
    if (parts.length > 0) city = parts[0] ?? null;
    if (parts.length > 1 && !region) region = parts[1] ?? null;

    return { raw: raw.trim(), city, region, country, remote };
}

/** Build a Location from structured fields (Workable/Recruitee/SmartRecruiters). */
export function locationFromParts(p: {
    city?: string | null; region?: string | null; country?: string | null; remote?: boolean;
}): Location | null {
    const city = p.city?.trim() || null;
    const region = p.region?.trim() || null;
    const countryRaw = p.country?.trim() || null;
    if (!city && !region && !countryRaw && !p.remote) return null;
    const country = countryRaw
        ? (/^[A-Za-z]{2}$/.test(countryRaw) ? countryRaw.toUpperCase() : (countryFromName(countryRaw) ?? countryRaw))
        : null;
    const raw = [city, region, countryRaw].filter(Boolean).join(', ') || 'Remote';
    return { raw, city, region, country, remote: Boolean(p.remote) };
}

/** Parse one or many raw location strings, dropping empties and duplicates. */
export function parseLocations(raws: (string | null | undefined)[]): Location[] {
    const seen = new Set<string>();
    const out: Location[] = [];
    for (const r of raws) {
        for (const single of splitLocations(r)) {
            const key = single.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(parseLocation(single));
        }
    }
    return out;
}
