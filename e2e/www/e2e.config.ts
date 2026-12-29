import { web } from '@e2e-dev/web'
import { defineConfig } from 'e2e'

const BYPASS_SECRET = process.env.VERCEL_AUTOMATION_BYPASS_SECRET

export default defineConfig({
  tests: 'tests/*.e2e.ts',
  timeout: 60_000,
  assertionTimeout: 15_000,
  actionTimeout: 30_000,
  fullyParallel: true,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  targets: [
    {
      name: 'www',
      engine: web({
        app: {
          url: process.env.WWW_E2E_BASE_URL || 'http://localhost:3000',
          headers: BYPASS_SECRET
            ? { 'x-vercel-protection-bypass': BYPASS_SECRET, 'x-vercel-set-bypass-cookie': 'true' }
            : undefined,
        },
      }),
    },
  ],
})
