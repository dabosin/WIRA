import { describe, expect, it } from 'vitest';
import { durationMs, formatDuration, statusLabel, versionLabel } from './run-format';

describe('run formatting', () => {
  it('measures a finished run and gives nothing for an unfinished one', () => {
    expect(durationMs('2026-10-17T10:00:00.000Z', '2026-10-17T10:00:02.500Z')).toBe(2500);
    expect(durationMs('2026-10-17T10:00:00.000Z', null)).toBeNull();
    expect(durationMs(null, null)).toBeNull();
  });

  it('formats durations', () => {
    expect(formatDuration(null)).toBe('–');
    expect(formatDuration(240)).toBe('240 ms');
    expect(formatDuration(2500)).toBe('2.5 s');
    expect(formatDuration(125_000)).toBe('2 min 5 s');
  });

  it('labels versions and statuses', () => {
    expect(versionLabel({ versionKind: 'test', version: null })).toBe('Test');
    expect(versionLabel({ versionKind: 'published', version: 3 })).toBe('v3');
    expect(statusLabel('succeeded')).toBe('Succeeded');
  });
});
