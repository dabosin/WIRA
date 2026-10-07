import { describe, expect, it } from 'vitest';
import { isProtectedEnvPath, mentionsProtectedEnvFile } from './env-files.mjs';

describe('isProtectedEnvPath', () => {
  it.each(['/repo/.env', '/repo/.env.local', '/repo/apps/api/.env.test', 'C:\\repo\\.env.production'])(
    'protects %s',
    (path) => {
      expect(isProtectedEnvPath(path)).toBe(true);
    },
  );

  it.each(['/repo/.env.example', '/repo/apps/api/src/env.ts', '/repo/.envrc', '/repo/README.md'])(
    'allows %s',
    (path) => {
      expect(isProtectedEnvPath(path)).toBe(false);
    },
  );
});

describe('mentionsProtectedEnvFile', () => {
  it.each([
    'cat .env.local',
    'source .env',
    'grep TOKEN .env.local',
    "awk -F= '{print $1}' ./.env",
    'tsx --env-file=../../.env.local src/main.ts',
    'cp .env.example .env.local',
    'cat "apps/api/.env.test"',
  ])('flags %s', (command) => {
    expect(mentionsProtectedEnvFile(command)).toBe(true);
  });

  it.each([
    'cat .env.example',
    'pnpm dev',
    'pnpm db:migrate',
    'node -e "console.log(process.env.NODE_ENV)"',
    'direnv allow .envrc',
    'git status',
  ])('allows %s', (command) => {
    expect(mentionsProtectedEnvFile(command)).toBe(false);
  });
});
