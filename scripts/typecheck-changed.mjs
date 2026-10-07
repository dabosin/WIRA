// @ts-check
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const PACKAGE_DIR = /^((?:apps|packages)\/[^/]+)\//;
const AFFECTS_ALL_PACKAGES =
  /^(tsconfig[^/]*\.json|package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml)$/;

/**
 * Picks the pnpm filters needed to typecheck the given changed files.
 * Each changed package is selected together with everything that depends on it.
 * Returns `null` when a root file that affects every package changed, meaning
 * every package must be checked. Other files outside the packages are ignored.
 *
 * @param {string[]} files paths relative to the repository root
 * @returns {string[] | null}
 */
export function typecheckFilters(files) {
  const dirs = new Set();
  for (const file of files.map((f) => f.replaceAll('\\', '/'))) {
    if (AFFECTS_ALL_PACKAGES.test(file)) return null;
    const match = PACKAGE_DIR.exec(file);
    if (match) dirs.add(match[1]);
  }
  return [...dirs].sort().map((dir) => `...{./${dir}}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const filters = typecheckFilters(process.argv.slice(2));
  if (filters?.length === 0) process.exit(0);
  const args = filters
    ? [...filters.flatMap((filter) => ['--filter', filter]), 'typecheck']
    : ['-r', 'typecheck'];
  const result = spawnSync('pnpm', args, { stdio: 'inherit' });
  process.exit(result.status ?? 1);
}
