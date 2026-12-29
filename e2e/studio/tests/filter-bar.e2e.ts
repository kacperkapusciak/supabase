import { setTimeout } from 'node:timers/promises'
import type { Browser } from '@e2e-dev/web'
import { expect } from 'e2e'

import { createTable, dropTable, query } from '../utils/db/index.js'
import {
  addFilter,
  addFilterWithDropdownValue,
  getFilterBarInput,
  navigateToTable,
  selectColumnFilter,
  selectOperator,
  selectOperatorByClick,
  setupFilterBarPage,
  switchProperty,
} from './support/filter-bar-helpers.ts'
import { test } from './support/test.ts'
import { toUrl } from '../utils/to-url.js'
import { createApiResponseWaiter, waitForTableToLoad } from './support/wait-for-response.ts'
import { recordRequests } from './support/record-requests.ts'

const setCursor = (browser: Browser, position: number) =>
  browser.evaluate((position) => {
    ;(document.activeElement as HTMLInputElement).setSelectionRange(position, position)
    return null
  }, position)

const tableNamePrefix = 'pw_filter_bar'

function getDateValue(daysAgo: number): string {
  const date = new Date()
  date.setDate(date.getDate() - daysAgo)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

test.describe('Filter Bar', () => {
  test.beforeEach(async ({ browser, ref }) => {
    await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
  })

  test.describe('Basic Filter Operations', () => {
    test('selecting a column creates a filter condition', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_col_sel`
      const columnName = 'name'

      await createTable(tableName, columnName, [{ name: 'Alice' }])

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await selectColumnFilter({ screen, browser }, columnName)

        await expect(screen.getByTestId(`filter-condition-${columnName}`)).toBeVisible()
        await expect(screen.getByTestId(`filter-operator-${columnName}`)).toBeFocused()
      } finally {
        await dropTable(tableName)
      }
    })

    test('selecting a column without a value does not trigger a row request', async ({
      screen,
      browser,
      ref,
    }) => {
      const tableName = `${tableNamePrefix}_no_value_no_req`
      const columnName = 'name'

      await createTable(tableName, columnName, [{ name: 'Alice' }, { name: 'Bob' }])

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await expect(screen.getByRole('gridcell', 'Alice', { exact: false })).toBeVisible()
        await expect(screen.getByRole('gridcell', 'Bob', { exact: false })).toBeVisible()

        // Count any new table-rows requests fired after the column/operator are picked.
        // A request here means the filter applied before a value was entered — the regression.
        const tableRowsRequests = await recordRequests(
          browser,
          '**/pg-meta/*/query?key=table-rows-*'
        )

        await selectColumnFilter({ screen, browser }, columnName)
        await expect(screen.getByTestId(`filter-condition-${columnName}`)).toBeVisible()

        await selectOperator({ screen, browser }, columnName, '=')

        // Allow any debounced request to fire before we assert.
        await setTimeout(500)

        expect(
          tableRowsRequests,
          'No table-rows request should fire until a filter value is entered'
        ).toHaveLength(0)

        await expect(screen.getByRole('gridcell', 'Alice', { exact: false })).toBeVisible()
        await expect(screen.getByRole('gridcell', 'Bob', { exact: false })).toBeVisible()
      } finally {
        await dropTable(tableName)
      }
    })

    test('entering value filters the grid', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_val_filt`
      const columnName = 'name'

      await createTable(tableName, columnName, [
        { name: 'Alice' },
        { name: 'Bob' },
        { name: 'Charlie' },
      ])

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilter({ screen, browser }, ref, columnName, '=', 'Alice')

        await expect(screen.getByRole('gridcell', 'Alice', { exact: false })).toBeVisible()
        await expect(screen.getByRole('gridcell', 'Bob', { exact: false })).not.toBeVisible()
        await expect(screen.getByRole('gridcell', 'Charlie', { exact: false })).not.toBeVisible()
      } finally {
        await dropTable(tableName)
      }
    })

    test('removing filter via X button restores all data', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_remove_x`
      const columnName = 'name'

      await createTable(tableName, columnName, [{ name: 'Alice' }, { name: 'Bob' }])

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilter({ screen, browser }, ref, columnName, '=', 'Alice')
        await expect(screen.getByRole('gridcell', 'Bob', { exact: false })).not.toBeVisible()

        await screen.getByTestId(`filter-remove-${columnName}`).click()

        await expect(screen.getByTestId(`filter-condition-${columnName}`)).not.toBeVisible()
        await expect(screen.getByRole('gridcell', 'Alice', { exact: false })).toBeVisible()
        await expect(screen.getByRole('gridcell', 'Bob', { exact: false })).toBeVisible()
      } finally {
        await dropTable(tableName)
      }
    })

    test('multiple filters can be added', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_multi`

      await query(
        `CREATE TABLE IF NOT EXISTS ${tableName} (
          id bigint generated by default as identity primary key,
          first_name text,
          last_name text
        )`
      )
      await query(
        `INSERT INTO ${tableName} (first_name, last_name) VALUES ('Alice', 'Smith'), ('Bob', 'Smith'), ('Alice', 'Jones')`
      )

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilter({ screen, browser }, ref, 'first_name', '=', 'Alice')
        await addFilter({ screen, browser }, ref, 'last_name', '=', 'Smith')

        await expect(screen.getByTestId('filter-condition-first_name')).toBeVisible()
        await expect(screen.getByTestId('filter-condition-last_name')).toBeVisible()
      } finally {
        await dropTable(tableName)
      }
    })
  })

  test.describe('Keyboard Navigation - Freeform Input', () => {
    test('Enter selects column from dropdown', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_enter_col`
      const columnName = 'name'

      await createTable(tableName, columnName, [{ name: 'Alice' }])

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        const freeformInput = getFilterBarInput(screen)
        await freeformInput.click()
        await freeformInput.fill(columnName)
        await expect(screen.getByTestId(`filter-menu-item-${columnName}`)).toBeVisible()

        await browser.keyboard.press('Enter')

        await expect(screen.getByTestId(`filter-condition-${columnName}`)).toBeVisible()
      } finally {
        await dropTable(tableName)
      }
    })

    test('Tab exits filter bar to next DOM element', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_tab_exit`
      const columnName = 'name'

      await createTable(tableName, columnName, [{ name: 'Alice' }])

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilter({ screen, browser }, ref, columnName, '=', 'Alice')

        const freeformInput = getFilterBarInput(screen)
        await freeformInput.click()
        await expect(freeformInput).toBeFocused()

        await browser.keyboard.press('Tab')

        await expect(freeformInput).not.toBeFocused()
      } finally {
        await dropTable(tableName)
      }
    })

    test('ArrowDown/ArrowUp navigates dropdown items', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_arrow_nav`

      await query(
        `CREATE TABLE IF NOT EXISTS ${tableName} (
          id bigint generated by default as identity primary key,
          alpha text,
          beta text,
          gamma text
        )`
      )
      await query(`INSERT INTO ${tableName} (alpha, beta, gamma) VALUES ('a', 'b', 'g')`)

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        const freeformInput = getFilterBarInput(screen)
        await freeformInput.click()

        // Items: id (0), alpha (1), beta (2), gamma (3)
        await browser.keyboard.press('ArrowDown')
        await browser.keyboard.press('ArrowDown')
        await browser.keyboard.press('Enter')

        await expect(screen.getByTestId('filter-condition-beta')).toBeVisible()
      } finally {
        await dropTable(tableName)
      }
    })

    test('Backspace on empty input highlights last filter, second Backspace deletes it', async ({
      screen,
      browser,
      ref,
    }) => {
      const tableName = `${tableNamePrefix}_bksp_hl_del`
      const columnName = 'name'

      await createTable(tableName, columnName, [{ name: 'Alice' }])

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilter({ screen, browser }, ref, columnName, '=', 'Alice')

        const freeformInput = getFilterBarInput(screen)
        await freeformInput.click()
        await browser.keyboard.press('Backspace')

        await expect(screen.getByTestId(`filter-condition-${columnName}`)).toHaveAttribute(
          'data-highlighted',
          'true'
        )

        await browser.keyboard.press('Backspace')

        await expect(screen.getByTestId(`filter-condition-${columnName}`)).not.toBeVisible()
      } finally {
        await dropTable(tableName)
      }
    })

    test('ArrowLeft highlights previous condition', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_arrowl_hl`
      const columnName = 'name'

      await createTable(tableName, columnName, [{ name: 'Alice' }])

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilter({ screen, browser }, ref, columnName, '=', 'Alice')

        const freeformInput = getFilterBarInput(screen)
        await freeformInput.click()
        await browser.keyboard.press('ArrowLeft')

        await expect(screen.getByTestId(`filter-condition-${columnName}`)).toHaveAttribute(
          'data-highlighted',
          'true'
        )
      } finally {
        await dropTable(tableName)
      }
    })

    test('ArrowRight clears highlight at end', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_arrowr_cl`
      const columnName = 'name'

      await createTable(tableName, columnName, [{ name: 'Alice' }])

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilter({ screen, browser }, ref, columnName, '=', 'Alice')

        const freeformInput = getFilterBarInput(screen)
        await freeformInput.click()
        await browser.keyboard.press('ArrowLeft')
        await expect(screen.getByTestId(`filter-condition-${columnName}`)).toHaveAttribute(
          'data-highlighted',
          'true'
        )

        await browser.keyboard.press('ArrowRight')
        await expect(screen.getByTestId(`filter-condition-${columnName}`)).not.toHaveAttribute(
          'data-highlighted',
          'true'
        )
      } finally {
        await dropTable(tableName)
      }
    })

    test('Escape clears highlight', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_esc_cl`
      const columnName = 'name'

      await createTable(tableName, columnName, [{ name: 'Alice' }])

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilter({ screen, browser }, ref, columnName, '=', 'Alice')

        const freeformInput = getFilterBarInput(screen)
        await freeformInput.click()
        await browser.keyboard.press('ArrowLeft')
        await expect(screen.getByTestId(`filter-condition-${columnName}`)).toHaveAttribute(
          'data-highlighted',
          'true'
        )

        await browser.keyboard.press('Escape')
        await expect(screen.getByTestId(`filter-condition-${columnName}`)).not.toHaveAttribute(
          'data-highlighted',
          'true'
        )
      } finally {
        await dropTable(tableName)
      }
    })

    test('Enter on highlighted condition focuses value input', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_enter_hl`
      const columnName = 'name'

      await createTable(tableName, columnName, [{ name: 'Alice' }])

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilter({ screen, browser }, ref, columnName, '=', 'Alice')

        const freeformInput = getFilterBarInput(screen)
        await freeformInput.click()
        await browser.keyboard.press('Backspace')
        await expect(screen.getByTestId(`filter-condition-${columnName}`)).toHaveAttribute(
          'data-highlighted',
          'true'
        )

        await browser.keyboard.press('Enter')
        await expect(screen.getByTestId(`filter-value-${columnName}`)).toBeFocused()
      } finally {
        await dropTable(tableName)
      }
    })
  })

  test.describe('Keyboard Navigation - Operator Input', () => {
    test('Enter selects operator and focuses value', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_op_enter`
      const columnName = 'name'

      await createTable(tableName, columnName, [{ name: 'Alice' }])

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await selectColumnFilter({ screen, browser }, columnName)
        await browser.keyboard.press('Enter')

        await expect(screen.getByTestId(`filter-value-${columnName}`)).toBeFocused()
      } finally {
        await dropTable(tableName)
      }
    })

    test('Enter on equals fallback applies filter and returns focus to freeform', async ({
      screen,
      browser,
      ref,
    }) => {
      const tableName = `${tableNamePrefix}_op_default_equals`
      const columnName = 'name'

      await createTable(tableName, columnName, [{ name: 'forgecode' }, { name: 'other' }])

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await selectColumnFilter({ screen, browser }, columnName)

        const operatorInput = screen.getByTestId(`filter-operator-${columnName}`)
        await operatorInput.fill('forgecode')

        await expect(screen.getByText('Equals: "forgecode"', { exact: false })).toBeVisible()

        const rowsWaiter = createApiResponseWaiter(browser, 'pg-meta', ref, 'query?key=table-rows-')
        await browser.keyboard.press('Enter')
        await rowsWaiter

        await expect(getFilterBarInput(screen)).toBeFocused()
        await expect(screen.getByRole('gridcell', 'forgecode', { exact: false })).toBeVisible()
        await expect(screen.getByRole('gridcell', 'other', { exact: false })).not.toBeVisible()
      } finally {
        await dropTable(tableName)
      }
    })

    test('Backspace on empty operator removes condition', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_op_bksp`
      const columnName = 'name'

      await createTable(tableName, columnName, [{ name: 'Alice' }])

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await selectColumnFilter({ screen, browser }, columnName)

        const operatorInput = screen.getByTestId(`filter-operator-${columnName}`)
        await operatorInput.fill('')
        await browser.keyboard.press('Backspace')

        await expect(screen.getByTestId(`filter-condition-${columnName}`)).not.toBeVisible()
      } finally {
        await dropTable(tableName)
      }
    })
  })

  test.describe('Keyboard Navigation - Value Input', () => {
    test('Enter on value moves focus to group freeform', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_val_enter`
      const columnName = 'name'

      await createTable(tableName, columnName, [{ name: 'Alice' }])

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilter({ screen, browser }, ref, columnName, '=', 'Alice')

        await expect(getFilterBarInput(screen)).toBeFocused()
      } finally {
        await dropTable(tableName)
      }
    })

    test('Backspace on empty value moves to operator', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_val_bksp`
      const columnName = 'name'

      await createTable(tableName, columnName, [{ name: 'Alice' }])

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await selectColumnFilter({ screen, browser }, columnName)
        await selectOperator({ screen, browser }, columnName, '=')

        await browser.keyboard.press('Backspace')

        await expect(screen.getByTestId(`filter-operator-${columnName}`)).toBeFocused()
      } finally {
        await dropTable(tableName)
      }
    })

    test('ArrowLeft at position 0 moves to previous condition value', async ({
      screen,
      browser,
      ref,
    }) => {
      const tableName = `${tableNamePrefix}_val_arrowl`

      await query(
        `CREATE TABLE IF NOT EXISTS ${tableName} (
          id bigint generated by default as identity primary key,
          first_name text,
          last_name text
        )`
      )
      await query(
        `INSERT INTO ${tableName} (first_name, last_name) VALUES ('Alice', 'Smith'), ('Bob', 'Jones')`
      )

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilter({ screen, browser }, ref, 'first_name', '=', 'Alice')
        await addFilter({ screen, browser }, ref, 'last_name', '=', 'Smith')

        const lastNameValue = screen.getByTestId('filter-value-last_name')
        await lastNameValue.click()
        // Drive the cursor to position 0 directly rather than via `Home` —
        // macOS Chromium doesn't honor the Home key inside text inputs (the
        // OS-level binding is Cmd+ArrowLeft / Fn+ArrowLeft).
        await setCursor(browser, 0)

        await browser.keyboard.press('ArrowLeft')

        await expect(screen.getByTestId('filter-value-first_name')).toBeFocused()
      } finally {
        await dropTable(tableName)
      }
    })

    test('ArrowRight at end moves to next condition or freeform', async ({
      screen,
      browser,
      ref,
    }) => {
      const tableName = `${tableNamePrefix}_val_arrowr`
      const columnName = 'name'

      await createTable(tableName, columnName, [{ name: 'Alice' }])

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilter({ screen, browser }, ref, columnName, '=', 'Alice')

        // Use keyboard to focus value: highlight condition then Enter to avoid re-opening dropdown
        const freeformInput = getFilterBarInput(screen)
        await freeformInput.click()
        await browser.keyboard.press('Backspace')
        await browser.keyboard.press('Enter')

        await expect(screen.getByTestId(`filter-value-${columnName}`)).toBeFocused()
        await browser.keyboard.press('End')
        await browser.keyboard.press('ArrowRight')

        await expect(freeformInput).toBeFocused()
      } finally {
        await dropTable(tableName)
      }
    })

    test('editing value in the middle preserves cursor position', async ({
      screen,
      browser,
      ref,
    }) => {
      const tableName = `${tableNamePrefix}_cursor_pos`
      const columnName = 'name'

      await createTable(tableName, columnName, [{ name: 'test' }])

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await selectColumnFilter({ screen, browser }, columnName)
        await selectOperator({ screen, browser }, columnName, '=')

        const valueInput = screen.getByTestId(`filter-value-${columnName}`)
        await valueInput.fill('HelloWorld')

        // See "ArrowLeft at position 0" — macOS Chromium ignores the Home
        // key inside text inputs, so set the cursor programmatically.
        await setCursor(browser, 5)
        await browser.keyboard.type('_Middle_')

        await expect(valueInput).toHaveValue('Hello_Middle_World')
      } finally {
        await dropTable(tableName)
      }
    })
  })

  test.describe('Boolean Column Filters', () => {
    test('filtering by true shows only true rows', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_bool_true`

      await query(
        `CREATE TABLE IF NOT EXISTS ${tableName} (
          id bigint generated by default as identity primary key,
          is_active boolean
        )`
      )
      await query(`INSERT INTO ${tableName} (is_active) VALUES (true), (false), (true)`)

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilterWithDropdownValue({ screen, browser }, ref, 'is_active', '=', 'true')

        const rows = browser.locator('[role="row"]')
        // Header row + 2 data rows with true
        await expect(rows).toHaveCount(3)
      } finally {
        await dropTable(tableName)
      }
    })

    test('filtering by false shows only false rows', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_bool_false`

      await query(
        `CREATE TABLE IF NOT EXISTS ${tableName} (
          id bigint generated by default as identity primary key,
          is_active boolean
        )`
      )
      await query(`INSERT INTO ${tableName} (is_active) VALUES (true), (false), (true)`)

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilterWithDropdownValue({ screen, browser }, ref, 'is_active', '=', 'false')

        const rows = browser.locator('[role="row"]')
        // Header row + 1 data row with false
        await expect(rows).toHaveCount(2)
      } finally {
        await dropTable(tableName)
      }
    })

    test('not equal operator with boolean filters correctly', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_bool_neq`

      await query(
        `CREATE TABLE IF NOT EXISTS ${tableName} (
          id bigint generated by default as identity primary key,
          is_active boolean
        )`
      )
      await query(`INSERT INTO ${tableName} (is_active) VALUES (true), (false), (true)`)

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilterWithDropdownValue({ screen, browser }, ref, 'is_active', '<>', 'true')

        const rows = browser.locator('[role="row"]')
        // Header row + 1 data row with false (not equal to true)
        await expect(rows).toHaveCount(2)
      } finally {
        await dropTable(tableName)
      }
    })
  })

  test.describe('Date Column Filters', () => {
    test('filtering by Today shows only today rows', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_date_today`
      const todayValue = getDateValue(0)
      const yesterdayValue = getDateValue(1)
      const lastWeekValue = getDateValue(7)

      await query(
        `CREATE TABLE IF NOT EXISTS ${tableName} (
          id bigint generated by default as identity primary key,
          created_at date
        )`
      )
      // Insert exact date strings computed from the test's `getDateValue`
      // (JS local TZ) rather than `CURRENT_DATE` (postgres session TZ ≈ UTC).
      // The studio's "Today" dropdown is built from JS local time too, so
      // aligning the inserted rows with the filter's expected value keeps
      // these tests deterministic across timezones — otherwise on non-UTC
      // hosts the local "today" can land on a different day than postgres'
      // CURRENT_DATE and the filter matches zero rows.
      await query(
        `INSERT INTO ${tableName} (created_at) VALUES
          ('${todayValue}'),
          ('${yesterdayValue}'),
          ('${lastWeekValue}')`
      )

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilterWithDropdownValue({ screen, browser }, ref, 'created_at', '=', todayValue)

        const rows = browser.locator('[role="row"]')
        await expect(rows).toHaveCount(2)
      } finally {
        await dropTable(tableName)
      }
    })

    test('filtering by Yesterday shows only yesterday rows', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_date_yest`
      const todayValue = getDateValue(0)
      const yesterdayValue = getDateValue(1)
      const lastWeekValue = getDateValue(7)

      await query(
        `CREATE TABLE IF NOT EXISTS ${tableName} (
          id bigint generated by default as identity primary key,
          created_at date
        )`
      )
      // See "filtering by Today" — align inserts with JS-local getDateValue.
      await query(
        `INSERT INTO ${tableName} (created_at) VALUES
          ('${todayValue}'),
          ('${yesterdayValue}'),
          ('${lastWeekValue}')`
      )

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilterWithDropdownValue(
          { screen, browser },
          ref,
          'created_at',
          '=',
          yesterdayValue
        )

        const rows = browser.locator('[role="row"]')
        await expect(rows).toHaveCount(2)
      } finally {
        await dropTable(tableName)
      }
    })

    test('filtering by Last 7 days with greater or equal operator', async ({
      screen,
      browser,
      ref,
    }) => {
      const tableName = `${tableNamePrefix}_date_7d`
      const todayValue = getDateValue(0)
      const threeDaysAgoValue = getDateValue(3)
      const last7DaysValue = getDateValue(7)
      const lastMonthValue = getDateValue(30)

      await query(
        `CREATE TABLE IF NOT EXISTS ${tableName} (
          id bigint generated by default as identity primary key,
          created_at date
        )`
      )
      // See "filtering by Today" — align inserts with JS-local getDateValue.
      await query(
        `INSERT INTO ${tableName} (created_at) VALUES
          ('${todayValue}'),
          ('${threeDaysAgoValue}'),
          ('${last7DaysValue}'),
          ('${lastMonthValue}')`
      )

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilterWithDropdownValue(
          { screen, browser },
          ref,
          'created_at',
          '>=',
          last7DaysValue
        )

        const rows = browser.locator('[role="row"]')
        await expect(rows).toHaveCount(4)
      } finally {
        await dropTable(tableName)
      }
    })

    test('date less than operator filters correctly', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_date_lt`
      const todayValue = getDateValue(0)
      const yesterdayValue = getDateValue(1)
      const lastWeekValue = getDateValue(7)

      await query(
        `CREATE TABLE IF NOT EXISTS ${tableName} (
          id bigint generated by default as identity primary key,
          created_at date
        )`
      )
      // See "filtering by Today" — align inserts with JS-local getDateValue.
      await query(
        `INSERT INTO ${tableName} (created_at) VALUES
          ('${todayValue}'),
          ('${yesterdayValue}'),
          ('${lastWeekValue}')`
      )

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilterWithDropdownValue({ screen, browser }, ref, 'created_at', '<', todayValue)

        const rows = browser.locator('[role="row"]')
        await expect(rows).toHaveCount(3)
      } finally {
        await dropTable(tableName)
      }
    })
  })

  test.describe('Timestamp Column Filters', () => {
    test('timestamp column shows date preset dropdown options', async ({
      screen,
      browser,
      ref,
    }) => {
      const tableName = `${tableNamePrefix}_ts_today`
      const todayValue = getDateValue(0)
      const yesterdayValue = getDateValue(1)
      const lastWeekValue = getDateValue(7)

      await query(
        `CREATE TABLE IF NOT EXISTS ${tableName} (
          id bigint generated by default as identity primary key,
          created_at timestamp
        )`
      )
      // See "filtering by Today" — pin timestamps to mid-day of each
      // JS-local date so the row falls on the correct calendar day from
      // postgres's perspective regardless of the host timezone.
      await query(
        `INSERT INTO ${tableName} (created_at) VALUES
          ('${todayValue} 12:00:00'),
          ('${yesterdayValue} 12:00:00'),
          ('${lastWeekValue} 12:00:00')`
      )

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilterWithDropdownValue({ screen, browser }, ref, 'created_at', '>=', todayValue)

        const rows = browser.locator('[role="row"]')
        await expect(rows).toHaveCount(2)
      } finally {
        await dropTable(tableName)
      }
    })
  })

  test.describe('Keyboard Navigation - Dropdown Values', () => {
    test('ArrowDown/Enter navigates and selects dropdown value option', async ({
      screen,
      browser,
      ref,
    }) => {
      const tableName = `${tableNamePrefix}_kb_dropdown`

      await query(
        `CREATE TABLE IF NOT EXISTS ${tableName} (
          id bigint generated by default as identity primary key,
          is_active boolean
        )`
      )
      await query(`INSERT INTO ${tableName} (is_active) VALUES (true), (false)`)

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await selectColumnFilter({ screen, browser }, 'is_active')
        await selectOperator({ screen, browser }, 'is_active', '=')

        await browser.keyboard.press('ArrowDown')
        await browser.keyboard.press('Enter')

        await expect(screen.getByTestId('filter-condition-is_active')).toBeVisible()
      } finally {
        await dropTable(tableName)
      }
    })

    test('Shift+Tab exits filter bar to previous DOM element', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_shifttab_exit`
      const columnName = 'name'

      await createTable(tableName, columnName, [{ name: 'Alice' }])

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilter({ screen, browser }, ref, columnName, '=', 'Alice')

        const freeformInput = getFilterBarInput(screen)
        await freeformInput.click()
        await expect(freeformInput).toBeFocused()

        await browser.keyboard.press('Shift+Tab')

        await expect(freeformInput).not.toBeFocused()
      } finally {
        await dropTable(tableName)
      }
    })
  })

  test.describe('IS NULL Filters', () => {
    test('IS NULL on a text column shows only null rows', async ({ screen, browser, ref }) => {
      const tableName = `${tableNamePrefix}_is_null_txt`

      await query(
        `CREATE TABLE IF NOT EXISTS ${tableName} (
          id bigint generated by default as identity primary key,
          name text
        )`
      )
      await query(`INSERT INTO ${tableName} (name) VALUES ('Alice'), (NULL), ('Charlie')`)

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilterWithDropdownValue({ screen, browser }, ref, 'name', 'is', 'null')

        const rows = browser.locator('[role="row"]')
        // Header row + 1 data row with NULL
        await expect(rows).toHaveCount(2)
      } finally {
        await dropTable(tableName)
      }
    })

    test('IS NOT NULL on a text column shows only non-null rows', async ({
      screen,
      browser,
      ref,
    }) => {
      const tableName = `${tableNamePrefix}_is_nnull_txt`

      await query(
        `CREATE TABLE IF NOT EXISTS ${tableName} (
          id bigint generated by default as identity primary key,
          name text
        )`
      )
      await query(`INSERT INTO ${tableName} (name) VALUES ('Alice'), (NULL), ('Charlie')`)

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilterWithDropdownValue({ screen, browser }, ref, 'name', 'is', 'not null')

        const rows = browser.locator('[role="row"]')
        // Header row + 2 data rows (Alice, Charlie)
        await expect(rows).toHaveCount(3)
      } finally {
        await dropTable(tableName)
      }
    })

    test('IS NULL on a timestamptz column shows only null rows', async ({
      screen,
      browser,
      ref,
    }) => {
      const tableName = `${tableNamePrefix}_is_null_ts`

      await query(
        `CREATE TABLE IF NOT EXISTS ${tableName} (
          id bigint generated by default as identity primary key,
          created_at timestamptz
        )`
      )
      await query(
        `INSERT INTO ${tableName} (created_at) VALUES (NOW()), (NULL), (NOW() - INTERVAL '1 day')`
      )

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilterWithDropdownValue({ screen, browser }, ref, 'created_at', 'is', 'null')

        const rows = browser.locator('[role="row"]')
        // Header row + 1 data row with NULL
        await expect(rows).toHaveCount(2)
      } finally {
        await dropTable(tableName)
      }
    })
  })

  test.describe('Filter Error Feedback', () => {
    test('invalid filter value shows friendly error and remove button clears filters', async ({
      screen,
      browser,
      ref,
    }) => {
      const tableName = `${tableNamePrefix}_err_fb`

      await createTable(tableName, 'name', [{ name: 'Alice' }, { name: 'Bob' }])

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        // Apply a filter using the 'is' operator with an invalid value
        // 'is' only accepts null/not null/true/false, so 'badvalue' triggers a syntax error
        await selectColumnFilter({ screen, browser }, 'name')
        await selectOperatorByClick(screen, 'name', 'is')

        const valueInput = screen.getByTestId('filter-value-name')
        const rowsWaiter = createApiResponseWaiter(browser, 'pg-meta', ref, 'query?key=table-rows-')
        await valueInput.fill('badvalue')
        await browser.keyboard.press('Enter')
        await rowsWaiter

        // Should show the friendly filter error, not the scary general error
        await expect(
          screen.getByText('No results found — check your filter values', { exact: false })
        ).toBeVisible({
          timeout: 10000,
        })
        await expect(
          screen.getByText("doesn't match the column's data type", { exact: false })
        ).toBeVisible()

        const removeButton = screen.getByRole('button', 'Remove filters', { exact: false })
        await expect(removeButton).toBeVisible()

        await removeButton.click()

        await expect(screen.getByTestId('filter-condition-name')).not.toBeVisible({
          timeout: 10000,
        })
        await expect(screen.getByRole('gridcell', 'Alice', { exact: false })).toBeVisible({
          timeout: 10000,
        })
        await expect(screen.getByRole('gridcell', 'Bob', { exact: false })).toBeVisible()
      } finally {
        await dropTable(tableName)
      }
    })
  })

  test.describe('Property Switching', () => {
    test('clicking property label opens picker and selecting new column switches the filter', async ({
      screen,
      browser,
      ref,
    }) => {
      const tableName = `${tableNamePrefix}_prop_switch`

      await query(
        `CREATE TABLE IF NOT EXISTS ${tableName} (
          id bigint generated by default as identity primary key,
          first_name text,
          last_name text
        )`
      )
      await query(
        `INSERT INTO ${tableName} (first_name, last_name) VALUES ('Alice', 'Smith'), ('Bob', 'Jones')`
      )

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilter({ screen, browser }, ref, 'first_name', '=', 'Alice')
        await expect(screen.getByTestId('filter-condition-first_name')).toBeVisible()

        await switchProperty(screen, 'first_name', 'last_name')

        await expect(screen.getByTestId('filter-condition-first_name')).not.toBeVisible()
        await expect(screen.getByTestId('filter-condition-last_name')).toBeVisible()
      } finally {
        await dropTable(tableName)
      }
    })

    test('switching between same-type columns preserves compatible operator and value', async ({
      screen,
      browser,
      ref,
    }) => {
      const tableName = `${tableNamePrefix}_prop_compat`

      await query(
        `CREATE TABLE IF NOT EXISTS ${tableName} (
          id bigint generated by default as identity primary key,
          first_name text,
          last_name text
        )`
      )
      await query(
        `INSERT INTO ${tableName} (first_name, last_name) VALUES ('Alice', 'Smith'), ('Bob', 'Smith'), ('Alice', 'Jones')`
      )

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilter({ screen, browser }, ref, 'first_name', '=', 'Alice')
        await expect(screen.getByRole('gridcell', 'Bob', { exact: false })).not.toBeVisible()

        // '=' is compatible with text→text, so operator and value ("Alice") are preserved
        const rowsWaiter = createApiResponseWaiter(browser, 'pg-meta', ref, 'query?key=table-rows-')
        await switchProperty(screen, 'first_name', 'last_name')
        await rowsWaiter

        // last_name = Alice matches no rows (last names are Smith/Jones)
        const rows = browser.locator('[role="row"]')
        await expect(rows).toHaveCount(1) // header only
      } finally {
        await dropTable(tableName)
      }
    })

    test('switching to column with incompatible operator resets operator', async ({
      screen,
      browser,
      ref,
    }) => {
      const tableName = `${tableNamePrefix}_prop_incompat`

      await query(
        `CREATE TABLE IF NOT EXISTS ${tableName} (
          id bigint generated by default as identity primary key,
          name text,
          is_active boolean
        )`
      )
      await query(
        `INSERT INTO ${tableName} (name, is_active) VALUES ('Alice', true), ('Bob', false)`
      )

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        // '~~' (Like) only exists on text columns, not boolean
        await selectColumnFilter({ screen, browser }, 'name')
        await selectOperatorByClick(screen, 'name', '~~')
        const valueInput = screen.getByTestId('filter-value-name')
        await valueInput.fill('Alice')
        await browser.keyboard.press('Enter')

        await switchProperty(screen, 'name', 'is_active')

        await expect(screen.getByTestId('filter-operator-is_active')).toBeFocused()
      } finally {
        await dropTable(tableName)
      }
    })

    test('Escape closes property picker without changing the filter', async ({
      screen,
      browser,
      ref,
    }) => {
      const tableName = `${tableNamePrefix}_prop_esc`
      const columnName = 'name'

      await createTable(tableName, columnName, [{ name: 'Alice' }, { name: 'Bob' }])

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilter({ screen, browser }, ref, columnName, '=', 'Alice')

        const conditionEl = screen.getByTestId(`filter-condition-${columnName}`)
        await conditionEl
          .getByRole('button', `Change property from ${columnName}`, { exact: false })
          .click()

        const searchInput = screen.getByTestId(`filter-property-search-${columnName}`)
        await expect(searchInput).toBeVisible()

        await browser.keyboard.press('Escape')

        await expect(screen.getByTestId(`filter-condition-${columnName}`)).toBeVisible()
        await expect(searchInput).not.toBeVisible()
      } finally {
        await dropTable(tableName)
      }
    })
  })

  test.describe('Stale Filter Cleanup', () => {
    test('stale filter on dropped column shows filter error with remove button', async ({
      screen,
      browser,
      ref,
    }) => {
      const tableName = `${tableNamePrefix}_stale_drop`

      await query(
        `CREATE TABLE IF NOT EXISTS ${tableName} (
          id bigint generated by default as identity primary key,
          first_name text,
          last_name text
        )`
      )
      await query(
        `INSERT INTO ${tableName} (first_name, last_name) VALUES ('Alice', 'Smith'), ('Bob', 'Jones')`
      )

      try {
        await setupFilterBarPage(browser, ref, toUrl(`/project/${ref}/editor?schema=public`))
        await navigateToTable({ screen, browser }, ref, tableName)

        await addFilter({ screen, browser }, ref, 'first_name', '=', 'Alice')
        await expect(screen.getByTestId('filter-condition-first_name')).toBeVisible()
        await expect(screen.getByRole('gridcell', 'Alice', { exact: false })).toBeVisible()
        await expect(screen.getByRole('gridcell', 'Bob', { exact: false })).not.toBeVisible()

        await query(`ALTER TABLE ${tableName} DROP COLUMN first_name`)

        // Wait for the filter bar's debounced URL sync (500ms) before reloading
        await browser.waitForURL(/filter=/, { timeout: 5000 })
        await browser.reload()

        await expect(
          screen.getByText('No results found — check your filter values', { exact: false })
        ).toBeVisible({
          timeout: 10000,
        })
        await expect(
          screen.getByText('Failed to retrieve rows from table', { exact: false })
        ).not.toBeVisible()

        const removeButton = screen.getByRole('button', 'Remove filters', { exact: false })
        await expect(removeButton).toBeVisible()
        await removeButton.click()

        await expect(screen.getByRole('gridcell', 'Smith', { exact: false })).toBeVisible({
          timeout: 10000,
        })
        await expect(screen.getByRole('gridcell', 'Jones', { exact: false })).toBeVisible()

        await expect(
          screen.getByText('No results found — check your filter values', { exact: false })
        ).not.toBeVisible()
      } finally {
        await dropTable(tableName)
      }
    })
  })
})
