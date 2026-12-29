import { web } from '@e2e-dev/web'
import { defineConfig } from 'e2e'

import { parsePagePaths } from '../shared/paths.ts'

const PAGE_COUNT = parsePagePaths(process.env.DOCS_E2E_PAGE_PATHS).length
const BYPASS_SECRET = process.env.VERCEL_AUTOMATION_BYPASS_SECRET

export default defineConfig({
  tests: 'tests/*.e2e.ts',
  timeout: 60_000,
  assertionTimeout: 15_000,
  actionTimeout: 30_000,
  retries: process.env.CI ? 2 : 0,
  workers: PAGE_COUNT > 20 ? 3 : 1,
  targets: [
    {
      name: 'docs',
      engine: web({
        app: {
          url: process.env.DOCS_E2E_BASE_URL || 'http://localhost:3001',
          headers: BYPASS_SECRET
            ? { 'x-vercel-protection-bypass': BYPASS_SECRET, 'x-vercel-set-bypass-cookie': 'true' }
            : undefined,
        },
      }),
    },
  ],
})
