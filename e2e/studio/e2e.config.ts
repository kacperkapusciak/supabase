import { web } from '@e2e-dev/web'
import { defineConfig } from 'e2e'

import { env } from './env.config.js'

const IS_CI = !!process.env.CI

export default defineConfig({
  tests: 'tests/**/*.e2e.ts',
  timeout: 120_000,
  assertionTimeout: 20_000,
  actionTimeout: 30_000,
  retries: IS_CI ? 5 : 0,
  workers: 3,
  fullyParallel: true,
  targets: [
    {
      name: 'studio',
      engine: web({
        reducedMotion: 'reduce',
        app: {
          url: env.STUDIO_URL,
          permissions: { 'clipboard-read': 'grant', 'clipboard-write': 'grant' },
        },
      }),
    },
  ],
})
