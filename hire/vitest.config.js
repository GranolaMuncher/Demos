import { defineConfig } from 'vitest/config';

// Task 1: node-only. Task 2 adds a workers project (defineWorkersProject) for the
// remaining test files and lists it alongside this one in `projects`.
export const NODE_TESTS = [
  'test/score.test.js',
  'test/criteria.test.js',
  'test/protocol.test.js',
  'test/touch.test.js',
];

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
    ],
  },
});
