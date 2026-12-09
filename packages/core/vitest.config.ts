import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Temp folders made by tests go in one folder per run, removed at the end.
    globalSetup: ['../server/src/testing/tempDirSetup.ts'],
    environment: 'node',
    coverage: {
      include: ['src/**'],
      exclude: ['**/*.test.*', 'src/testing/**', 'src/i18n/**'],
      reporter: ['text-summary', 'html'],
    },
  },
})
