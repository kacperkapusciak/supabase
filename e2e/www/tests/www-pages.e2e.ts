import { test } from '@e2e-dev/web'
import { expect } from 'e2e'

import { formatViolations, violationIds } from '../../shared/axe.ts'
import { installAxe, scanResults } from '../../shared/e2e-axe.ts'
import { openPage } from '../../shared/e2e-page.ts'
import { parsePagePaths } from '../../shared/paths.ts'

const ENFORCED_RULES = ['page-has-heading-one']

const pagePaths = parsePagePaths(process.env.WWW_E2E_PAGE_PATHS)

test.describe('WWW content pages', () => {
  test('resolved page list must not be empty', () => {
    expect(
      pagePaths.length,
      'No pages to test. Set WWW_E2E_PAGE_PATHS to a comma-separated list of paths.'
    ).toBeGreaterThan(0)
  })

  for (const pagePath of pagePaths) {
    test(
      `${pagePath} loads and passes enforced a11y rules`,
      { tags: ['a11y'] },
      async ({ browser }) => {
        await installAxe(browser, import.meta.url)
        expect(await openPage(browser, pagePath)).toBeOK()

        const { violations } = await scanResults(browser, { rules: ENFORCED_RULES })

        expect(
          violationIds(violations),
          `${pagePath} violates enforced a11y rules (${ENFORCED_RULES.join(', ')}):\n` +
            formatViolations(violations)
        ).toEqual([])
      }
    )
  }
})
