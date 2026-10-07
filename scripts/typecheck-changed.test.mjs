import { describe, expect, it } from 'vitest';
import { typecheckFilters } from './typecheck-changed.mjs';

describe('typecheckFilters', () => {
  it('selects each changed package with its dependents', () => {
    expect(
      typecheckFilters([
        'packages/core/src/errors.ts',
        'apps/web/src/main.tsx',
        'packages/core/src/index.ts',
      ]),
    ).toEqual(['...{./apps/web}', '...{./packages/core}']);
  });

  it('treats a package manifest as a change to that package', () => {
    expect(typecheckFilters(['apps/api/package.json'])).toEqual(['...{./apps/api}']);
  });

  it('checks every package when a shared root file changed', () => {
    for (const file of [
      'tsconfig.base.json',
      'package.json',
      'pnpm-lock.yaml',
      'pnpm-workspace.yaml',
    ]) {
      expect(typecheckFilters(['packages/core/src/errors.ts', file])).toBeNull();
    }
  });

  it('ignores files outside the packages that do not affect types', () => {
    expect(typecheckFilters(['docs/specs/plan.md', 'README.md', 'lefthook.yml'])).toEqual([]);
  });
});
