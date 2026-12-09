import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { conditions: ['development'] },
  test: {
    // Temp folders made by tests go in one folder per run, removed at the end.
    globalSetup: ['./src/testing/tempDirSetup.ts'],
    environment: 'node',
    // Many tests run real git; a Windows CI runner can take more than the default 5 s for one of them.
    testTimeout: 20_000,
    coverage: {
      include: ['src/**'],
      exclude: ['**/*.test.*', 'src/testing/**', 'src/i18n/**'],
      reporter: ['text-summary', 'html'],
    },
  },
})
