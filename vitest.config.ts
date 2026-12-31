import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    environment: 'happy-dom',
    include: ['packages/**/*.{test,spec}.{ts,tsx}', 'apps/www/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/.next/**'],
    projects: [
      {
        test: {
          name: 'unit',
          globals: true,
          environment: 'happy-dom',
          include: ['packages/**/*.{test,spec}.{ts,tsx}', 'apps/www/**/*.{test,spec}.{ts,tsx}'],
          exclude: ['packages/vue/**', '**/node_modules/**', '**/dist/**', '**/.next/**'],
          setupFiles: ['./vitest.setup.ts'],
        },
      },
      './packages/vue/vitest.config.ts',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['packages/*/src/**/*.{ts,tsx}'],
      exclude: [
        '**/node_modules/**',
        '**/dist/**',
        '**/*.d.ts',
        '**/index.ts',
      ],
    },
  },
})
