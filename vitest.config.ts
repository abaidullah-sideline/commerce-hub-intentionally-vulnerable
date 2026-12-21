import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          include: [
            'packages/*/test/**/*.test.ts',
            'apps/api/test/**/*.test.ts',
            'db/test/**/*.test.js',
            'jobs/test/**/*.test.js',
          ],
          setupFiles: [],
        },
      },
      {
        resolve: { alias: { '@': fileURLToPath(new URL('./apps/web', import.meta.url)) } },
        test: {
          name: 'web',
          root: 'apps/web',
          environment: 'jsdom',
          include: ['test/**/*.test.{ts,tsx}'],
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**', 'apps/api/src/**', 'db/src/**', 'jobs/src/**', 'apps/web/{app,lib,components}/**'],
    },
  },
});
