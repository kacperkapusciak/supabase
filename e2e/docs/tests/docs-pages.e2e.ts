import { test } from '@e2e-dev/web'
import { expect } from 'e2e'

import { formatViolations, violationIds } from '../../shared/axe.ts'
import { installAxe, scanResults, settleForAxe } from '../../shared/e2e-axe.ts'
import { openPage } from '../../shared/e2e-page.ts'
import { parsePagePaths } from '../../shared/paths.ts'
import {
  blockingViolations,
  ENFORCED_RULES,
  EXCLUDED_RULES,
  scanLooksEmpty,
  shouldEnforceAll,
  type A11yScanResult,
} from '../utils/axe-rules.ts'
import { GUIDE_ARTICLE_SELECTOR, type LinkCheckResult } from '../utils/docs-links.ts'
import { checkLinkFromBrowser, collectDocsOwnedLinks } from './support/docs-links.ts'

const pagePaths = parsePagePaths(process.env.DOCS_E2E_PAGE_PATHS)
const LINK_CHECK_CONCURRENCY = 4
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

const warn = (description: string) => console.warn(`::warning title=Accessibility::${description}`)

test.describe('Docs owned pages', { parallel: true }, () => {
  test('resolved page list must not be empty', () => {
    expect(
      pagePaths.length,
      'No pages to test. Set DOCS_E2E_PAGE_PATHS to a comma-separated list of guide paths.'
    ).toBeGreaterThan(0)
  })

  for (const pagePath of pagePaths) {
    test(`${pagePath} loads and docs-owned article links resolve`, async ({
      app,
      screen,
      context,
    }) => {
      expect(await openPage(context, pagePath)).toBeOK()
      await expect(
        screen.locator(GUIDE_ARTICLE_SELECTOR),
        'Page article should be present'
      ).toBeVisible()

      const links = await collectDocsOwnedLinks(context, app.baseUrl!)
      const anchoredUrls = new Set(links.filter((link) => link.anchor).map((link) => link.url))
      const urls = [...new Set(links.map((link) => link.url))]

      const results = new Map<string, LinkCheckResult>()
      const queue = [...urls]
      await Promise.all(
        Array.from({ length: LINK_CHECK_CONCURRENCY }, async () => {
          for (let url = queue.shift(); url; url = queue.shift()) {
            results.set(url, await checkLinkFromBrowser(context, url, anchoredUrls.has(url)))
          }
        })
      )

      for (const url of urls) {
        const result = results.get(url)!
        expect
          .soft(
            result.ok,
            result.error
              ? `${url} should be reachable (${result.error})`
              : `${url} should resolve (status ${result.status})`
          )
          .toBeTruthy()
      }

      for (const { url, anchor } of links) {
        const result = results.get(url)!
        if (anchor && result.ok) {
          expect
            .soft(
              result.anchors.includes(anchor),
              `${pagePath} links to ${url}#${anchor}, but ${url} has no element with id "${anchor}"`
            )
            .toBeTruthy()
        }
      }
    })

    test(
      `${pagePath} has no blocking accessibility violations`,
      { tags: ['a11y'], timeout: 120_000 },
      async ({ screen, context }) => {
        const include = GUIDE_ARTICLE_SELECTOR
        await installAxe(context, import.meta.url)

        const response = await openPage(context, pagePath)
        expect(response).toBeOK()

        await settleForAxe(context)
        await expect(
          screen.locator(include),
          `No article matching "${include}" on ${pagePath}. This suite covers guides; ` +
            'other routes have no article element to scan.'
        ).toBeVisible()

        const reported = await scanResults(context, {
          tags: WCAG_TAGS,
          excludeRules: EXCLUDED_RULES,
          include,
        })
        const enforced = await scanResults(context, { rules: ENFORCED_RULES })
        const byRule = new Map(
          [
            ...reported.violations,
            ...enforced.violations,
            ...enforced.incomplete.filter(({ id }) => id === 'duplicate-id-aria'),
          ].map((violation) => [violation.id, violation])
        )
        const result: A11yScanResult = {
          surface: pagePath,
          url: await screen.url(),
          include,
          excludedRules: EXCLUDED_RULES,
          loaded: true,
          status: response.status,
          elementCount: await screen.evaluate(
            (selector) => document.querySelector(selector)?.querySelectorAll('*').length ?? 0,
            include
          ),
          violations: [...byRule.values()],
        }

        if (scanLooksEmpty(result)) {
          warn(
            `${pagePath} scanned only ${result.elementCount} element(s) in ${include}, so a clean ` +
              'result here proves nothing. Most likely the page had not finished rendering.'
          )
        }

        const blocking = blockingViolations(result)
        const other = result.violations.filter((violation) => !blocking.includes(violation))
        if (other.length) {
          warn(
            `${pagePath} has ${other.length} non-blocking accessibility finding(s): ` +
              other.map((v) => `${v.id} (${v.nodes.length})`).join(', ')
          )
        }

        const rules = shouldEnforceAll() ? 'all WCAG 2.1 A/AA rules' : ENFORCED_RULES.join(', ')
        expect(
          violationIds(blocking),
          `${pagePath} has blocking a11y violations (${rules}):\n${formatViolations(blocking)}`
        ).toEqual([])
      }
    )
  }
})
