import { humanize } from '@wira/core';

export function durationMs(startedAt: string | null, finishedAt: string | null): number | null {
  if (startedAt === null || finishedAt === null) return null;
  return Math.max(0, new Date(finishedAt).getTime() - new Date(startedAt).getTime());
}

export function formatDuration(ms: number | null): string {
  if (ms === null) return '–';
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;
}

export function versionLabel(run: {
  versionKind: 'test' | 'published';
  version: number | null;
}): string {
  return run.versionKind === 'test' || run.version === null ? 'Test' : `v${run.version}`;
}

export const statusLabel = humanize;
