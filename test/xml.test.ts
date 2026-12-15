import { describe, expect, it } from 'vitest';
import { buildXmlFeed, cdata, escapeXml } from '../src/output/xml.js';
import { makeJob, NOW } from './helpers.js';

describe('xml output', () => {
    it('escapes text and splits CDATA terminators', () => {
        expect(escapeXml('a < b & "c"')).toBe('a &lt; b &amp; &quot;c&quot;');
        expect(cdata('x ]]> y')).toBe('<![CDATA[x ]]]]><![CDATA[> y]]>');
        expect(escapeXml('bad\u0001char')).toBe('badchar');
    });

    it('builds an Indeed-style feed of live jobs only', () => {
        const live = makeJob({
            title: 'R&D <Lead>',
            salary: { min: 100000, max: 120000, currency: 'USD', period: 'year', raw: null },
        });
        const expired = { ...makeJob({ sourceId: '9' }), changeType: 'expired' as const };
        const xml = buildXmlFeed([live, expired], { publisher: 'My Board', publisherUrl: 'https://board.example', lastBuildDate: NOW });

        expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<source>')).toBe(true);
        expect(xml).toContain('<publisher>My Board</publisher>');
        expect(xml).toContain(`<lastBuildDate>${NOW}</lastBuildDate>`);
        expect(xml.match(/<job>/g)).toHaveLength(1);
        expect(xml).toContain('<title><![CDATA[R&D <Lead>]]></title>');
        expect(xml).toContain('<referencenumber><![CDATA[greenhouse:acme:1]]></referencenumber>');
        expect(xml).toContain('<country><![CDATA[DE]]></country>');
        expect(xml).toContain('<salary><![CDATA[USD 100000-120000 per year]]></salary>');
        expect(xml).not.toContain('greenhouse:acme:9');
        expect(xml.trim().endsWith('</source>')).toBe(true);
    });
});
