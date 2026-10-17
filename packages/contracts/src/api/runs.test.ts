import { describe, expect, it } from 'vitest';
import { RunListQuery, RunSummaryPage } from './runs';

describe('run list contracts', () => {
  it('defaults and bounds the page size', () => {
    expect(RunListQuery.parse({}).limit).toBe(20);
    expect(RunListQuery.parse({ limit: '5' }).limit).toBe(5);
    expect(RunListQuery.safeParse({ limit: '0' }).success).toBe(false);
    expect(RunListQuery.safeParse({ limit: '51' }).success).toBe(false);
  });

  it('parses a page of summaries', () => {
    const page = {
      items: [
        {
          id: '00000000-0000-4000-8000-000000000001',
          workflowVersionId: '00000000-0000-4000-8000-000000000002',
          versionKind: 'test',
          version: null,
          status: 'running',
          error: null,
          startedAt: '2026-10-17T10:00:00.000Z',
          finishedAt: null,
          createdAt: '2026-10-17T10:00:00.000Z',
        },
      ],
      nextCursor: null,
    };
    expect(RunSummaryPage.parse(page)).toEqual(page);
  });
});
