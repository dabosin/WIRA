import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          environment: 'node',
          include: [
            '{apps,packages}/*/src/**/*.test.ts',
            '{apps,packages}/*/src/**/*.test.tsx',
            '*.test.mjs',
            'scripts/**/*.test.mjs',
            '.cursor/hooks/**/*.test.mjs',
          ],
          exclude: ['**/node_modules/**', '**/*.int.test.ts', '**/*.int.test.tsx'],
        },
      },
      {
        test: {
          name: 'integration',
          environment: 'node',
          include: ['{apps,packages}/*/src/**/*.int.test.ts'],
          fileParallelism: false,
          testTimeout: 30_000,
        },
      },
    ],
  },
});
