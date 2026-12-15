import { describe, expect, it } from 'vitest';
import { extractSalaryFromText, normalizePeriod, normalizeSalary, parseSalaryText } from '../src/normalize/salary.js';

describe('parseSalaryText', () => {
    it('parses a k-suffixed USD range per year', () => {
        expect(parseSalaryText('$120k – $150k per year')).toMatchObject({ min: 120000, max: 150000, currency: 'USD', period: 'year' });
    });
    it('parses thousands separators and ISO codes', () => {
        expect(parseSalaryText('EUR 55.000 - 65.000 annually')).toMatchObject({ min: 55000, max: 65000, currency: 'EUR', period: 'year' });
        expect(parseSalaryText('£40,000-£45,000')).toMatchObject({ min: 40000, max: 45000, currency: 'GBP', period: 'year' });
    });
    it('parses hourly pay', () => {
        expect(parseSalaryText('$25 - $30/hour')).toMatchObject({ min: 25, max: 30, period: 'hour' });
    });
    it('applies a trailing k to both ends of the range', () => {
        expect(parseSalaryText('$120-150k')).toMatchObject({ min: 120000, max: 150000 });
    });
    it('handles "up to" and "from"', () => {
        expect(parseSalaryText('Up to €80k')).toMatchObject({ min: null, max: 80000, currency: 'EUR' });
        expect(parseSalaryText('From $90,000')).toMatchObject({ min: 90000, max: null });
    });
    it('returns null without numbers', () => {
        expect(parseSalaryText('Competitive')).toBeNull();
        expect(parseSalaryText('')).toBeNull();
    });
});

describe('normalizeSalary', () => {
    it('maps structured ATS fields and swaps inverted ranges', () => {
        expect(normalizeSalary({ min: 90000, max: 70000, currency: 'usd', period: 'per-year-salary' }))
            .toEqual({ min: 70000, max: 90000, currency: 'USD', period: 'year', raw: null });
    });
    it('accepts numeric strings and Ashby intervals', () => {
        expect(normalizeSalary({ min: '4500', max: '6000', currency: 'EUR', period: '1 MONTH' })).toMatchObject({ min: 4500, max: 6000, period: 'month' });
    });
    it('returns null when nothing usable', () => {
        expect(normalizeSalary({})).toBeNull();
    });
});

describe('normalizePeriod / extractSalaryFromText', () => {
    it('normalises period labels', () => {
        expect(normalizePeriod('per-hour-wage')).toBe('hour');
        expect(normalizePeriod('1 YEAR')).toBe('year');
        expect(normalizePeriod('weekly')).toBe('week');
        expect(normalizePeriod('nonsense')).toBeNull();
    });
    it('finds a pay-transparency range inside a description', () => {
        const text = 'Great team. The base salary range for this role is $150,000 - $190,000 USD per year. Benefits apply.';
        expect(extractSalaryFromText(text)).toMatchObject({ min: 150000, max: 190000, currency: 'USD', period: 'year' });
    });
    it('ignores small incidental amounts', () => {
        expect(extractSalaryFromText('We give a $50 welcome gift and 401k matching.')).toBeNull();
    });
});
