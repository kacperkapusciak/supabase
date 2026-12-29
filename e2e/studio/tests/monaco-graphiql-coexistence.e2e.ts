import { expect } from 'e2e'
import type { Browser } from '@e2e-dev/web'

import { env } from '../env.config.js'
import { test } from './support/test.ts'

/**
 * Studio's editors (@monaco-editor/react) and GraphiQL (@graphiql/react) historically ran as
 * two separate Monaco instances on one page. Each injects Monaco's global CSS (.monaco-editor
 * layout rules + .mtk* theme classes), and they collide: after visiting GraphiQL the SQL
 * editor's Monaco wrapper got reflowed to a ~5px slit (covered by the background) and its
 * syntax colors swapped to GraphiQL's theme.
 *
 * IMPORTANT: the bug only reproduces with *client-side* (SPA) navigation. A full `page.goto`
 * reload unloads GraphiQL's CSS chunk, which removes the offending injected rule — so these
 * tests navigate client-side to keep the chunk loaded, exactly like a real user.
 */
test.describe(
  'Monaco / GraphiQL coexistence',
  { skip: env.IS_PLATFORM && 'Self-hosted mode only — GraphiQL + SQL editor on one local project' },
  () => {
    // Client-side navigation (keeps already-loaded chunks/CSS in place). TanStack
    // Router subscribes to popstate, so pushState + popstate triggers SPA
    // navigation without unloading chunks.
    const routerPush = async (browser: Browser, path: string) => {
      await browser.evaluate((p) => {
        window.history.pushState({}, '', p)
        return window.dispatchEvent(new PopStateEvent('popstate'))
      }, path)
    }

    const firstEditorHeight = async (browser: Browser) => {
      const box = await browser.locator('.monaco-editor').first().boundingBox()
      return box?.height ?? 0
    }

    const openGraphiQL = async (browser: Browser, ref: string) => {
      await routerPush(browser, `/project/${ref}/integrations/graphiql/graphiql`)
      await expect(
        browser.locator('.graphiql-container'),
        'GraphiQL container should load'
      ).toBeVisible({ timeout: 30000 })
      // GraphiQL mounting its Monaco editor is what injects the global rule that breaks others.
      await expect(
        browser.locator('.graphiql-query-editor .monaco-editor').first(),
        'GraphiQL query editor (Monaco) should mount'
      ).toBeVisible({ timeout: 30000 })
    }

    test('SQL editor stays full height after visiting GraphiQL', async ({ browser, ref }) => {
      // Baseline: a freshly-loaded SQL editor fills its pane.
      await browser.goto(`/project/${ref}/sql/new?skip=true`)
      await expect(
        browser.locator('.monaco-editor').first(),
        'SQL editor Monaco should render'
      ).toBeVisible({ timeout: 30000 })
      await expect.poll(() => firstEditorHeight(browser), { timeout: 15000 }).toBeGreaterThan(100)

      // Client-side: visit GraphiQL, then come back to the SQL editor.
      await openGraphiQL(browser, ref)
      await routerPush(browser, `/project/${ref}/sql/new?skip=true`)
      await expect(browser).toHaveURL(/\/sql\//, {
        timeout: 30000,
      })
      await browser.locator('.monaco-editor').first().waitFor({ state: 'attached', timeout: 30000 })

      // With the bug the wrapper collapses to ~5px. It must stay full height.
      await expect
        .poll(() => firstEditorHeight(browser), {
          timeout: 15000,
          message: 'SQL editor must not collapse to a sliver after visiting GraphiQL',
        })
        .toBeGreaterThan(100)
    })

    test('SQL editor keeps its own theme after visiting GraphiQL', async ({ browser, ref }) => {
      await browser.goto(`/project/${ref}/sql/new?skip=true`)
      await expect(
        browser.locator('.monaco-editor').first(),
        'SQL editor Monaco should render'
      ).toBeVisible({ timeout: 30000 })

      await openGraphiQL(browser, ref)
      await routerPush(browser, `/project/${ref}/sql/new?skip=true`)
      await expect(browser).toHaveURL(/\/sql\//, {
        timeout: 30000,
      })

      // Monaco's token colors are global `.mtk*` classes. GraphiQL's gql-argument color (#6c69ce)
      // must never enter that palette, or every other editor gets rethemed.
      await expect
        .poll(
          () =>
            browser.evaluate(() => {
              const gqlColor = 'rgb(108, 105, 206)' // #6c69ce — GraphiQL's argument.identifier.gql
              for (const sheet of Array.from(document.styleSheets)) {
                let rules: CSSRuleList
                try {
                  rules = sheet.cssRules
                } catch {
                  continue
                }
                for (const rule of Array.from(rules)) {
                  const styleRule = rule as CSSStyleRule
                  if (
                    /^\.mtk\d+$/.test(styleRule.selectorText || '') &&
                    styleRule.style?.color === gqlColor
                  ) {
                    return true
                  }
                }
              }
              return false
            }),
          {
            timeout: 15000,
            message: "GraphiQL's theme must not bleed into the SQL editor's token colors",
          }
        )
        .toBe(false)
    })
  }
)
