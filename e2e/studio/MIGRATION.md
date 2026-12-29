# Playwright to e2e

The Playwright suites under `e2e/` are ported to [e2e](https://e2e.com). Both run side by side: nothing
in `features/`, the Playwright configs, or CI changed.

## Run it

| Suite | Command (in its directory) | App |
| --- | --- | --- |
| `e2e/studio` | `pnpm e2e:sdk` | Studio already running on `http://localhost:8082` (`pnpm e2e:setup:selfhosted` from the root) |
| `e2e/docs` | `DOCS_E2E_PAGE_PATHS=/docs/guides/auth pnpm e2e:sdk` | `DOCS_E2E_BASE_URL`, default `http://localhost:3001` |
| `e2e/docs` local smoke | `pnpm e2e:sdk:local-smoke` | starts `dev:docs` itself |
| `e2e/kb` | `pnpm e2e:sdk` | `KB_E2E_BASE_URL`, default `https://supabase.com` |
| `e2e/www` | `WWW_E2E_PAGE_PATHS=/pricing pnpm e2e:sdk` | `WWW_E2E_BASE_URL`, default `http://localhost:3000` |

## Status

| Suite | Tests | Proven | Skipped |
| --- | --- | --- | --- |
| studio | 261 | 256 | 5 |
| docs guides | 1, plus 2 for each page | 9 (4 pages) | 0 |
| docs local smoke | 5 | 5 | 0 |
| kb | 8 | 8 | 0 |
| www | 1, plus 1 for each page | 4 (3 pages) | 0 |

Proven means three passes in a row, without retries. The Studio tests ran in self-hosted mode, the
mode CI uses, split over 95 sandboxes with one worker each.
The `assistant` test needs `OPENAI_API_KEY`, so it ran separately, with the key set for Studio and the runner. A full run on one 8 vCPU machine
with 3 workers without that key also passed: 255 passed, 6 skipped, 7m 0s.

The Playwright suite on the same machine, without retries: 254 passed, 2 failed, 6 skipped, 9m 0s. That
count includes its setup test. The failures were `FK selector allows and creates a relation between two
matching array columns` (one 2-minute timeout) and `can create a folder` (bucket cleanup). Both pass here.

Planted defect: with masking removed from `DefaultFormatter.tsx`, both suites failed the same two
tests in `table-editor-sensitive-data`.

## Not proven

These are ported with the same skip conditions as the source, and have never run:

- `sql-editor`: snippet favourite, share with team, folders, other snippet actions. They can't run in the
  source either: the `SQL Editor` group skips in platform mode, and each of the four skips in self-hosted mode.
- `auth-users`: provider enabled status (platform only)

Platform mode (`IS_PLATFORM=true`) needs a Supabase account and was not run at all. The Playwright
setup project that signs in and creates a project (`features/_global.setup.ts`) is not ported.

## Still Playwright only

- `docs/utils/a11y-failures-reporter.ts`, which feeds `docs-master-alert.yml`. It reads test attachments,
  and e2e has no `testInfo.attach()`.
- `pnpm e2e:docs` and `pnpm e2e:www` pick pages from git changes, then start Playwright. The e2e
  suites take the page list from the environment variable only.
- `shared/axe.ts`: the e2e suites import its `formatViolations` and `violationIds`. Move those two before
  deleting it.
- The CSV and text fixtures are read from `features/files`. Move them before deleting `features/`.
- The custom Chromium launch flags. e2e has no launch arguments option, and no test needed them.

## What changed in the port

- Playwright matches names by substring, e2e by the whole string. Every such query has `{ exact: false }`, so
  it matches the same elements.
- `ref` is a fixture everywhere. Some tests used `env.PROJECT_REF` directly, which is `undefined` when
  self-hosted.
- The SQL editor tests shared one page. Each now gets its own browser context.
- The file lock around `create extension` is a Postgres advisory lock (`tests/support/extensions.ts`).
- Fixed sleeps are gone, except in `filter-bar` (proves that no request fires) and in the
  SQL editor code that never runs.
- Two races in the source are fixed in the port: `table-editor-sensitive-data` started waiting for the grid
  response after the click that triggers it, and `database-webhooks` could match the toast of the
  first update when checking the second.
- e2e doesn't read password fields through a locator, so the role test reads the length of the value from the page.
- Expected Monaco text has a space at line breaks: e2e separates block elements when it reads text.
