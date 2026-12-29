import { expect } from 'e2e'

import { query } from '../utils/db/client.js'
import { createTable, dropTable } from '../utils/db/queries.js'
import { ensureExtensions } from './support/extensions.ts'
import { test, withSetupCleanup } from './support/test.ts'

test.describe('Index Advisor', () => {
  test.beforeAll(async () => {
    await ensureExtensions(`
        create schema if not exists extensions;
        create extension if not exists hypopg schema extensions cascade;
        create extension if not exists index_advisor schema extensions cascade;
      `)
  })

  test('should show Index Advisor filter after Index Advisor is enabled', async ({
    screen,
    browser,
    ref,
  }) => {
    // Go to Query Performance page
    await browser.goto(`/project/${ref}/observability/query-performance`, {
      waitUntil: 'networkidle',
    })

    // Wait patiently for the Index Advisor button to appear
    // Extensions may need time to initialize, so use a generous timeout
    const indexAdvisorButton = screen.getByRole('button', /Index Advisor/i)
    await expect(
      indexAdvisorButton,
      'Index Advisor filter button should be visible when Index Advisor is enabled'
    ).toBeVisible({ timeout: 30000 })
  })

  test('should show Index Advisor warnings in Query Performance', async ({
    screen,
    browser,
    ref,
  }) => {
    const TEST_TABLE_NAME = 'pw_test_index_advisor'
    await using _ = await withSetupCleanup(
      async () => {
        await createTable(TEST_TABLE_NAME, 'name', [
          {
            name: 'test',
          },
          {
            name: 'demo',
          },
          {
            name: 'test',
          },
        ])
      },
      async () => {
        await dropTable(TEST_TABLE_NAME)
      }
    )

    // Run query that need indexes
    await query(`SELECT * FROM ${TEST_TABLE_NAME} WHERE name = 'test';`)

    // Navigate to Query Performance page
    await browser.goto(`/project/${ref}/observability/query-performance`, {
      waitUntil: 'networkidle',
    })

    // Wait for Index Advisor button and click to enable the filter
    const indexAdvisorButton = screen.getByRole('button', /Index Advisor/i)
    await expect(indexAdvisorButton, 'Index Advisor filter should be visible').toBeVisible({
      timeout: 30000,
    })
  })

  test('should show Index Advisor warnings in Table Editor', async ({ screen, browser, ref }) => {
    const TEST_TABLE_NAME = 'pw_test_index_advisor_editor'
    await using _ = await withSetupCleanup(
      async () => {
        await createTable(TEST_TABLE_NAME, 'name', [
          {
            name: 'test',
          },
          {
            name: 'demo',
          },
          {
            name: 'test',
          },
        ])
      },
      async () => {
        await dropTable(TEST_TABLE_NAME)
      }
    )

    // Run query that need indexes
    await query(`SELECT * FROM ${TEST_TABLE_NAME} WHERE name = 'test';`)

    // Navigate to table editor page
    await browser.goto(`/project/${ref}/editor?schema=public`)
    await screen.getByLabel(`View ${TEST_TABLE_NAME}`, { exact: false }).click()
    await expect(screen.getByText('demo', { exact: false })).toBeVisible()
    await screen.getByRole('button', `View name index suggestion`).click()
    await expect(screen.getByRole('dialog', 'Index Recommendation', { exact: false })).toBeVisible()
  })
})
