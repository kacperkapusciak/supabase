import { web } from '@e2e-dev/web'
import { defineConfig } from 'e2e'

export default defineConfig({
  tests: 'tests/*.e2e.ts',
  timeout: 30_000,
  retries: process.env.CI ? 2 : 0,
  targets: [
    {
      name: 'kb',
      engine: web(),
      app: { url: process.env.KB_E2E_BASE_URL || 'https://supabase.com' },
    },
  ],
})
