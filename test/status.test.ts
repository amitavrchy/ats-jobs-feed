import { describe, expect, it } from 'vitest';
import { crawlTargets, type BoardReport, type CrawlOptions } from '../src/crawler.js';
import { boardsFetchedCount, scrapeStatusMessage } from '../src/status.js';
import { fakeHttp } from './fakes.js';

const report = (partial: Partial<BoardReport> & Pick<BoardReport, 'status'>): BoardReport => ({
    ats: 'greenhouse',
    slug: 'acme',
    jobs: 0,
    pages: 1,
    url: 'https://example.com',
    ...partial,
});

describe('scrapeStatusMessage', () => {
    it('counts capped boards as fetched even though they are excluded from succeeded', async () => {
        const jobs = Array.from({ length: 8 }, (_, i) => ({
            id: i + 1,
            title: `Job ${i + 1}`,
            absolute_url: `https://boards.greenhouse.io/acme/jobs/${i + 1}`,
            location: { name: 'Remote' },
        }));
        const { http } = fakeHttp([['boards-api.greenhouse.io', { body: { jobs } }]]);
        const opts: CrawlOptions = {
            http,
            maxConcurrency: 2,
            detailConcurrency: 2,
            fetchDetails: false,
            maxJobsPerCompany: 5,
        };
        const crawl = await crawlTargets(
            [
                { ats: 'greenhouse', slug: 'discord' },
                { ats: 'greenhouse', slug: 'acme' },
            ],
            opts,
        );

        expect(crawl.drafts).toHaveLength(10);
        expect(crawl.boards.every((b) => b.status === 'ok' && b.truncated)).toBe(true);
        expect(crawl.succeeded.size).toBe(0);
        expect(boardsFetchedCount(crawl.boards)).toBe(2);
        expect(
            scrapeStatusMessage({
                billable: 10,
                newCount: 10,
                changed: 0,
                expired: 0,
                boards: crawl.boards,
                totalBoards: 2,
            }),
        ).toBe('10 jobs delivered (10 new, 0 changed, 0 expired) from 2/2 boards');
    });

    it('counts ok, empty and partial boards, and ignores failed or missing boards', () => {
        const boards = [
            report({ status: 'ok', jobs: 5, truncated: true }),
            report({ ats: 'lever', slug: 'zoox', status: 'empty' }),
            report({ ats: 'ashby', slug: 'ramp', status: 'partial', jobs: 2 }),
            report({ ats: 'workable', slug: 'huggingface', status: 'failed' }),
            report({ ats: 'recruitee', slug: 'bunq', status: 'not_found' }),
        ];
        expect(boardsFetchedCount(boards)).toBe(3);
        expect(
            scrapeStatusMessage({
                billable: 7,
                newCount: 4,
                changed: 2,
                expired: 1,
                boards,
                totalBoards: 5,
            }),
        ).toBe('7 jobs delivered (4 new, 2 changed, 1 expired) from 3/5 boards');
    });
});
