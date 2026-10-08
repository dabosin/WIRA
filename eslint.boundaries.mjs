// @ts-check
import boundaries from 'eslint-plugin-boundaries';

const RULES = 'see AGENTS.md, Import rules';

const elements = ['contracts', 'core', 'db', 'e2e', 'api', 'worker', 'web'];

/** @type {Record<string, string[]>} */
const localDependencies = {
  contracts: [],
  core: ['contracts'],
  db: ['contracts'],
  e2e: [],
  api: ['contracts', 'core', 'db'],
  worker: ['contracts', 'core', 'db'],
  web: ['contracts', 'core'],
};

/** @type {Array<{ sources: string[]; allowedIn: string[]; reason: string }>} */
const restrictedPackages = [
  {
    sources: ['drizzle-orm', 'drizzle-orm/**', 'drizzle-kit', 'drizzle-kit/**', 'postgres'],
    allowedIn: ['db'],
    reason: 'only packages/db talks to Postgres',
  },
  {
    sources: ['ai', 'ai/**', '@ai-sdk/**'],
    allowedIn: ['worker'],
    reason: 'only apps/worker calls LLMs',
  },
  {
    sources: ['@hatchet-dev/**'],
    allowedIn: ['api', 'worker'],
    reason: 'only apps/api and apps/worker talk to Hatchet',
  },
  {
    sources: ['fastify', 'fastify/**', '@fastify/**'],
    allowedIn: ['api'],
    reason: 'Fastify belongs to apps/api',
  },
  {
    sources: ['react', 'react/**', 'react-dom', 'react-dom/**', '@tanstack/**'],
    allowedIn: ['web'],
    reason: 'React and TanStack belong to apps/web',
  },
];

export const boundariesConfig = {
  files: ['{apps,packages}/*/src/**/*.{ts,tsx}'],
  plugins: { boundaries },
  settings: {
    'import/resolver': {
      typescript: {
        alwaysTryTypes: true,
        noWarnOnMultipleProjects: true,
        project: ['apps/*/tsconfig.json', 'packages/*/tsconfig.json'],
      },
    },
    'boundaries/elements': [
      ...['contracts', 'core', 'db', 'e2e'].map((type) => ({ type, pattern: `packages/${type}` })),
      ...['api', 'worker', 'web'].map((type) => ({ type, pattern: `apps/${type}` })),
    ],
    'boundaries/files': [{ pattern: '**/*.test.{ts,tsx}', category: 'test' }],
  },
  rules: {
    'boundaries/dependencies': [
      'error',
      {
        default: 'disallow',
        checkAllOrigins: true,
        message: `{{from.element.types}} must not import {{to.element.types}}{{to.module.source}} (${RULES})`,
        policies: [
          { allow: { to: { module: { origin: ['external', 'core'] } } } },
          {
            disallow: { to: { module: { origin: 'external', source: '@wira/**' } } },
            message: `{{from.element.types}} must not import {{to.module.source}} (${RULES})`,
          },
          ...elements.map((type) => ({
            from: { element: { type } },
            allow: {
              to: { element: { type: [type, ...(localDependencies[type] ?? [])] } },
            },
          })),
          {
            from: { element: { type: 'contracts' } },
            disallow: { to: { module: { origin: ['external', 'core'], source: '!zod' } } },
            message: `packages/contracts depends only on zod, not {{to.module.source}} (${RULES})`,
          },
          {
            from: { element: { type: 'core' } },
            disallow: { to: { module: { origin: ['external', 'core'] } } },
            message:
              `packages/core imports no external packages or Node built-ins ({{to.module.source}}); ` +
              `it runs in Node and the browser. Move this code to the app that needs it; ` +
              `do not add the dependency (${RULES})`,
          },
          ...restrictedPackages.map(({ sources, allowedIn, reason }) => ({
            from: { element: { type: elements.filter((t) => !allowedIn.includes(t)) } },
            disallow: { to: { module: { origin: 'external', source: sources } } },
            message:
              `{{from.element.types}} must not import {{to.module.source}}: ${reason}. ` +
              `Move this code; do not add the dependency (${RULES})`,
          })),
          {
            from: { file: { categories: 'test' } },
            allow: {
              to: { module: { origin: 'external', source: ['vitest', '@testing-library/**'] } },
            },
          },
        ],
      },
    ],
  },
};
