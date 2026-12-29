import { expect } from 'e2e'

import { test } from './support/test.ts'

const LOGS_PAGES = [
  { label: 'API Gateway', route: 'edge-logs' },
  { label: 'Postgres', route: 'postgres-logs' },
]

const mockAPILogs = {
  error: null,
  result: [
    {
      id: 'uuid-1',
      timestamp: 1713200000000, // 15 Apr 18:53:20"
      event_message: 'Random event message: uuid-1',
      count: 123,
      ok_count: 123,
      error_count: 0,
      warning_count: 20,
      metadata: {
        foo: 'bar',
        request: {
          url: 'https://example.com',
        },
        response: {
          status: 200,
        },
      },
    },
  ],
}

test.beforeEach(async ({ browser }) => {
  await browser.route(/.*logs\.all.*/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(mockAPILogs),
    })
  })
})

test.describe('Logs', () => {
  for (const logPage of LOGS_PAGES) {
    test(`${logPage.label} logs page`, async ({ screen, browser, ref }) => {
      /**
       * Navigates to Logs
       */
      await browser.goto(`/project/${ref}/logs/${logPage.route}`)

      await expect(
        screen.getByRole('heading', 'Logs'),
        'Logs heading should be visible'
      ).toBeVisible()

      /**
       * Shows the logs table
       */

      const logsTable = screen.getByRole('table')

      await expect(logsTable, 'Logs table should be visible').toBeVisible()

      /**
       * Shows the logs data without errors
       */
      await expect(
        screen.getByText(mockAPILogs.result[0].event_message, { exact: false }),
        'Logs data should be visible'
      ).toBeVisible()

      /**
       * Can select and view log details
       */
      const gridcells = screen.getByText('Random event message', { exact: false })
      await expect(gridcells, 'Grid cell should be visible before clicking').toBeVisible()
      await gridcells.click()

      const tabPanel = screen.getByTestId('log-selection')
      await expect(
        tabPanel,
        'Log selection panel should be visible after clicking a log'
      ).toBeVisible()

      // Assert known fixed values instead of extracting text
      await expect(tabPanel, 'Log selection should be visible').toContainText(
        'Random event message: uuid-1'
      )
      await expect(
        tabPanel.getByTestId('log-selection-id'),
        'Log selection ID should be visible'
      ).toContainText('uuid-1')
    })
  }
})
