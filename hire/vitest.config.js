import path from 'node:path';
import { defineConfig } from 'vitest/config';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-pool-workers';

export const NODE_TESTS = [
  'test/score.test.js',
  'test/criteria.test.js',
  'test/protocol.test.js',
  'test/touch.test.js',
  'test/world.test.js',
  'test/state.test.js',
  'test/api.test.js',
  'test/net.test.js',
  'test/deploy-guard.test.js',
  'test/static.test.js',
];

const migrations = await readD1Migrations(path.resolve('migrations'));

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          include: NODE_TESTS,
        },
      },
      {
        plugins: [
          cloudflareTest({
            wrangler: { configPath: './wrangler.jsonc', environment: 'test' },
            miniflare: { bindings: { TEST_MIGRATIONS: migrations } },
          }),
        ],
        test: {
          name: 'workers',
          include: ['test/**/*.test.js'],
          exclude: NODE_TESTS,
          setupFiles: ['./test/setup.js'],
        },
      },
    ],
  },
});
