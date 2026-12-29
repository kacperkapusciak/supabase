import { web } from '@e2e-dev/web'
import { defineConfig } from 'e2e'

const PORT = Number(process.env.WEB_SERVER_PORT) || 3001

export default defineConfig({
  tests: 'tests/local-smoke/*.e2e.ts',
  timeout: 90_000,
  assertionTimeout: 15_000,
  actionTimeout: 60_000,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  targets: [
    {
      name: 'docs-local',
      engine: web(),
      app: {
        url: `http://localhost:${PORT}`,
        command: {
          executable: 'pnpm',
          args: ['--workspace-root', 'run', 'dev:docs'],
          startupTimeout: 4 * 60 * 1000,
          // Never reuse a running server: it may hold real credentials from .env.local.
          reuseExisting: false,
          env: {
            DOCS_GITHUB_APP_PRIVATE_KEY: '',
            DOCS_GITHUB_APP_ID: '',
            DOCS_GITHUB_APP_INSTALLATION_ID: '',
            SUPABASE_SECRET_KEY: '',
            OPENAI_API_KEY: '',
            DOCS_REVALIDATION_KEYS: '',
            DOCS_REVALIDATION_OVERRIDE_KEYS: '',
          },
        },
      },
    },
  ],
})
