import { describe, expect, it } from 'vitest';
import { locationFromParts, parseLocation, parseLocations, splitLocations } from '../src/normalize/location.js';

describe('parseLocation', () => {
    it.each([
        ['San Francisco, CA', { city: 'San Francisco', region: 'CA', country: 'US', remote: false }],
        ['New York, NY, United States', { city: 'New York', region: 'NY', country: 'US' }],
        ['London, United Kingdom', { city: 'London', region: null, country: 'GB' }],
        ['Toronto, ON', { city: 'Toronto', region: 'ON', country: 'CA' }],
        ['Toronto, ON, CA', { city: 'Toronto', region: 'ON', country: 'CA' }],
        ['Remote - US', { city: null, country: 'US', remote: true }],
        ['Remote (Germany)', { city: null, country: 'DE', remote: true }],
        ['Remote', { city: null, country: null, remote: true }],
        ['Germany', { city: null, country: 'DE', remote: false }],
        ['Berlin', { city: 'Berlin', country: null }],
        ['Portland, OR', { city: 'Portland', region: 'OR', country: 'US' }],
        ['New York, NY (HQ)', { city: 'New York', region: 'NY', country: 'US' }],
    ])('%s', (raw, expected) => {
        expect(parseLocation(raw)).toMatchObject({ raw, ...expected });
    });
});

describe('splitLocations / parseLocations', () => {
    it('splits multi-location strings and dedupes', () => {
        expect(splitLocations('NYC; SF | Remote')).toEqual(['NYC', 'SF', 'Remote']);
        expect(parseLocations(['Berlin, Germany', 'berlin, germany', null])).toHaveLength(1);
    });
});

describe('locationFromParts', () => {
    it('builds from structured fields and normalises country', () => {
        expect(locationFromParts({ city: 'Athens', country: 'gr' })).toEqual({ raw: 'Athens, gr', city: 'Athens', region: null, country: 'GR', remote: false });
        expect(locationFromParts({ city: 'Paris', country: 'France' })?.country).toBe('FR');
        expect(locationFromParts({})).toBeNull();
    });
});
