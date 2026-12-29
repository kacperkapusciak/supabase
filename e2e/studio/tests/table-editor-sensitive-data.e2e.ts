import crypto from 'node:crypto'
import { expect } from 'e2e'
import type { WebScreen } from '@e2e-dev/web'
import type { Web } from './support/test.ts'

import { createTable, dropTable, query } from '../utils/db/index.js'
import { test } from './support/test.ts'
import { waitForGridDataToLoad } from './support/wait-for-response.ts'

const uniqueSuffix = () => crypto.randomBytes(4).toString('hex')

const SENSITIVE_MARKER = '[SENSITIVE]'
const MASKED_VALUE = '••••••••'
const SECRET_VALUE = 'super_secret_value'
const PUBLIC_VALUE = 'public_value'

/**
 * Creates a table with two columns:
 *  - `public_col` (plain text)
 *  - `secret_col` (text, comment contains [SENSITIVE] so it is masked by default)
 * Inserts one row so the grid has data to assert against.
 */
const setupSensitiveFixture = async () => {
  const suffix = uniqueSuffix()
  const tableName = `pw_sensitive_${suffix}`

  await createTable(tableName, 'public_col', [{ public_col: PUBLIC_VALUE }])
  await query(`ALTER TABLE public.${tableName} ADD COLUMN secret_col text`, [])
  await query(`COMMENT ON COLUMN public.${tableName}.secret_col IS '${SENSITIVE_MARKER}'`, [])
  await query(`UPDATE public.${tableName} SET secret_col = $1`, [SECRET_VALUE])

  return {
    tableName,
    async [Symbol.asyncDispose]() {
      await dropTable(tableName)
    },
  }
}

const goToTable = async ({ screen, context }: Web, ref: string, tableName: string) => {
  await screen.navigate(`/project/${ref}/editor?schema=public`)
  const gridDataPromise = waitForGridDataToLoad(context, ref)
  await screen.getByRole('button', `View ${tableName}`).click()
  await screen.waitForURL(/\/editor\/\d+\?schema=public$/)
  await gridDataPromise
}

const openColumnMenu = async (screen: WebScreen, colName: string) => {
  await screen
    .getByRole('columnheader', colName, { exact: false })
    .getByRole('button', `Column ${colName} actions`, { exact: false })
    .click()
}

test.describe('table editor — sensitive data masking', () => {
  test('sensitive column shows masked value in grid by default', async ({
    screen,
    context,
    ref,
  }) => {
    await using fixture = await setupSensitiveFixture()
    await goToTable({ screen, context }, ref, fixture.tableName)

    await expect(
      screen.getByRole('gridcell', PUBLIC_VALUE, { exact: false }),
      'public column value should be visible'
    ).toBeVisible()

    await expect(
      screen.getByRole('gridcell', MASKED_VALUE, { exact: false }),
      'sensitive column should show masked value'
    ).toBeVisible()

    await expect(
      screen.getByRole('gridcell', SECRET_VALUE, { exact: false }),
      'actual sensitive value should not be visible'
    ).not.toBeVisible()
  })

  test('column menu shows "Show data" only for sensitive columns', async ({
    screen,
    context,
    ref,
  }) => {
    await using fixture = await setupSensitiveFixture()
    await goToTable({ screen, context }, ref, fixture.tableName)

    await openColumnMenu(screen, 'secret_col')
    await expect(
      screen.getByRole('menuitem', 'Show data', { exact: false }),
      '"Show data" should appear in the menu for a sensitive column'
    ).toBeVisible()
    await screen.keyboard.press('Escape')

    await openColumnMenu(screen, 'public_col')
    await expect(
      screen.getByRole('menuitem', 'Show data', { exact: false }),
      '"Show data" should not appear for a non-sensitive column'
    ).not.toBeVisible()
    await screen.keyboard.press('Escape')
  })

  test('"Show data" menu item is disabled while column is temporarily revealed', async ({
    screen,
    context,
    ref,
  }) => {
    await using fixture = await setupSensitiveFixture()
    await goToTable({ screen, context }, ref, fixture.tableName)

    // Reveal the sensitive data
    await openColumnMenu(screen, 'secret_col')
    await screen.getByRole('menuitem', 'Show data', { exact: false }).click()

    // Wait for the dropdown to fully unmount before reopening it — a trigger
    // click that lands while the previous menu is still closing is dropped
    await screen.getByRole('menu').waitFor({ state: 'detached' })

    await openColumnMenu(screen, 'secret_col')

    // ColumnMenu.tsx relabels the item to "Data revealed (5s)" while the
    // column is temporarily revealed, so it must be located by that name here
    await expect(
      screen.getByRole('menuitem', 'Data revealed (5s)', { exact: false }),
      '"Show data" menu item should be disabled while column is temporarily revealed'
    ).toBeDisabled({ timeout: 2000 })

    await screen.keyboard.press('Escape')
  })

  test('sensitive data is automatically masked again after 5 seconds', async ({
    screen,
    context,
    ref,
  }) => {
    await using fixture = await setupSensitiveFixture()
    await goToTable({ screen, context }, ref, fixture.tableName)

    // Reveal the sensitive data
    await openColumnMenu(screen, 'secret_col')
    await screen.getByRole('menuitem', 'Show data', { exact: false }).click()

    await expect(
      screen.getByRole('gridcell', SECRET_VALUE, { exact: false }),
      'actual value should be visible after reveal'
    ).toBeVisible({ timeout: 5000 })

    // The temporary reveal expires after 5s; the assertion retries until then
    await expect(
      screen.getByRole('gridcell', MASKED_VALUE, { exact: false }),
      'sensitive value should be masked again after 5 seconds'
    ).toBeVisible({ timeout: 10_000 })

    await expect(
      screen.getByRole('gridcell', SECRET_VALUE, { exact: false }),
      'actual sensitive value should no longer be visible'
    ).not.toBeVisible()
  })

  test('copying a cell from a sensitive column shows a warning toast', async ({
    screen,
    context,
    ref,
  }) => {
    await using fixture = await setupSensitiveFixture()
    await goToTable({ screen, context }, ref, fixture.tableName)

    // Reveal first so there is actual text in the cell to right-click
    await openColumnMenu(screen, 'secret_col')
    await screen.getByRole('menuitem', 'Show data', { exact: false }).click()
    await expect(screen.getByRole('gridcell', SECRET_VALUE, { exact: false })).toBeVisible({
      timeout: 5000,
    })

    const cell = screen.getByRole('gridcell', SECRET_VALUE, { exact: false })
    await cell.secondaryTap()
    await screen.getByRole('menuitem', 'Copy cell', { exact: false }).click()

    await expect(
      screen.getByText('Copied sensitive data to clipboard', { exact: false }),
      'warning toast should appear when copying a sensitive cell'
    ).toBeVisible({ timeout: 10000 })
  })

  test('copying a row that contains a sensitive column shows a warning toast', async ({
    screen,
    context,
    ref,
  }) => {
    await using fixture = await setupSensitiveFixture()
    await goToTable({ screen, context }, ref, fixture.tableName)

    const cell = screen.getByRole('gridcell', PUBLIC_VALUE, { exact: false })
    await cell.secondaryTap()
    await screen.getByRole('menuitem', 'Copy row', { exact: false }).click()

    await expect(
      screen.getByText('Copied row containing sensitive data to clipboard', { exact: false }),
      'warning toast should appear when copying a row with a sensitive column'
    ).toBeVisible({ timeout: 10000 })
  })
})
