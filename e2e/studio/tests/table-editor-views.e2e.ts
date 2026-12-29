import crypto from 'node:crypto'
import { expect } from 'e2e'
import type { WebContext, WebScreen } from '@e2e-dev/web'

import {
  createMaterializedView,
  createTable,
  createView,
  dropMaterializedView,
  dropTable,
  dropView,
} from '../utils/db/queries.js'
import { test } from './support/test.ts'
import { createApiResponseWaiter, waitForApiResponse } from './support/wait-for-response.ts'

/**
 * Opens the entity context menu in the table editor sidebar.
 * The entity must be the currently-selected one (canEdit = isActive && !isLocked).
 */
const openEntityContextMenu = async (screen: WebScreen, entityName: string) => {
  const entityButton = screen.getByRole('button', `View ${entityName}`)
  // Interact at the row's left padding: the centre can land on the Unrestricted badge, whose
  // right-side tooltip then covers the menu button and intercepts the click
  await entityButton.click({ position: { x: 4, y: 14 } })
  const menuButton = entityButton.getByRole('button', `More options for ${entityName}`)
  await expect(menuButton).toBeVisible({ timeout: 30000 })
  await menuButton.click()
}

const goToTableEditor = async (context: WebContext, ref: string) => {
  const tableLoadWait = createApiResponseWaiter(
    context,
    'pg-meta',
    ref,
    'query?key=entity-types-public-'
  )
  await context.screen.navigate(`/project/${ref}/editor?schema=public`)
  await tableLoadWait
}

const uniqueSuffix = () => crypto.randomBytes(4).toString('hex')

/**
 * Each test owns its own base table + view so tests can run in parallel without
 * stomping on each other's DB state. Use with `await using fixture = ...` so
 * cleanup runs whether the test passes or fails.
 */
const setupViewFixture = async (
  rows: Array<Record<string, string>> = [{ note: 'alpha' }, { note: 'beta' }]
) => {
  const suffix = uniqueSuffix()
  const baseTable = `pw_view_menu_base_${suffix}`
  const viewName = `pw_view_menu_view_${suffix}`
  await createTable(baseTable, 'note', rows)
  await createView(viewName, `SELECT id, note FROM public.${baseTable}`)
  return {
    baseTable,
    viewName,
    async [Symbol.asyncDispose]() {
      await dropView(viewName)
      await dropTable(baseTable)
    },
  }
}

const setupMaterializedViewFixture = async (
  rows: Array<Record<string, string>> = [{ note: 'alpha' }, { note: 'beta' }]
) => {
  const suffix = uniqueSuffix()
  const baseTable = `pw_mv_menu_base_${suffix}`
  const mvName = `pw_mv_menu_view_${suffix}`
  await createTable(baseTable, 'note', rows)
  await createMaterializedView(mvName, `SELECT id, note FROM public.${baseTable}`)
  return {
    baseTable,
    mvName,
    async [Symbol.asyncDispose]() {
      await dropMaterializedView(mvName)
      await dropTable(baseTable)
    },
  }
}

test.describe('table editor — view context menu', () => {
  test('copy view definition copies CREATE VIEW statement to clipboard', async ({
    screen,
    context,
    ref,
  }) => {
    await using fixture = await setupViewFixture()
    await goToTableEditor(context, ref)

    await openEntityContextMenu(screen, fixture.viewName)

    const definitionWait = waitForApiResponse(context, 'pg-meta', ref, 'query?key=view-definition-')
    await screen.getByRole('menuitem', 'Copy definition', { exact: false }).click()
    await definitionWait

    await expect(
      screen.getByText('View definition copied to clipboard', { exact: false }),
      'success toast should appear after copy'
    ).toBeVisible({ timeout: 15000 })

    const clipboardText: string = await screen.evaluate(() => navigator.clipboard.readText())
    expect(clipboardText.toLowerCase()).toContain(`create view`)
    expect(clipboardText.toLowerCase()).toContain(fixture.viewName.toLowerCase())
  })

  test('export view as CSV shows confirmation reason and downloads', async ({
    screen,
    context,
    ref,
  }) => {
    await using fixture = await setupViewFixture()
    await goToTableEditor(context, ref)

    await openEntityContextMenu(screen, fixture.viewName)
    const exportItem = screen.getByRole('menuitem', 'Export data', { exact: false })
    await expect(exportItem).toBeVisible()
    await exportItem.hover()
    await expect(exportItem).toHaveAttribute('data-state', /open/)
    await screen.getByRole('menuitem', 'Export view as CSV', { exact: false }).click()

    // Confirmation modal appears with reason text — guards the shared-component fix.
    await expect(
      screen.getByText('Confirm to export data', { exact: false }),
      'export confirmation dialog should appear'
    ).toBeVisible({ timeout: 15000 })
    await expect(
      screen.getByText(/Exporting a view may cause consistency issues/i),
      'confirmation reason text should be visible inside the modal'
    ).toBeVisible()

    const download = await context.waitForDownload(() =>
      screen.getByRole('button', 'Submit', { exact: false }).click()
    )
    expect(download.suggestedFilename).toContain('.csv')
  })

  test('export view as SQL shows confirmation and downloads', async ({ screen, context, ref }) => {
    await using fixture = await setupViewFixture()
    await goToTableEditor(context, ref)

    await openEntityContextMenu(screen, fixture.viewName)
    const exportItem = screen.getByRole('menuitem', 'Export data', { exact: false })
    await expect(exportItem).toBeVisible()
    await exportItem.hover()
    await expect(exportItem).toHaveAttribute('data-state', /open/)
    await screen.getByRole('menuitem', 'Export view as SQL', { exact: false }).click()

    await expect(
      screen.getByText('Confirm to export data', { exact: false }),
      'export confirmation dialog should appear'
    ).toBeVisible({ timeout: 15000 })

    const download = await context.waitForDownload(() =>
      screen.getByRole('button', 'Submit', { exact: false }).click()
    )
    expect(download.suggestedFilename).toContain('.sql')
  })

  test('delete view runs DROP VIEW and removes it from the sidebar', async ({
    screen,
    context,
    ref,
  }) => {
    await using fixture = await setupViewFixture([{ note: 'alpha' }])
    await goToTableEditor(context, ref)

    await openEntityContextMenu(screen, fixture.viewName)
    await screen.getByRole('menuitem', 'Delete view', { exact: false }).click()

    await expect(
      screen.getByRole('heading', `Confirm deletion of view "${fixture.viewName}"`, {
        exact: false,
      }),
      'confirm dialog title should include the view name'
    ).toBeVisible({ timeout: 15000 })

    const deletePromise = waitForApiResponse(context, 'pg-meta', ref, 'query?key=view-delete-', {
      method: 'POST',
    })
    const entityTypesPromise = waitForApiResponse(
      context,
      'pg-meta',
      ref,
      'query?key=entity-types-'
    )
    await screen.getByRole('button', 'Delete').click()
    await Promise.all([deletePromise, entityTypesPromise])

    await expect
      .poll(async () => await screen.getByRole('button', `View ${fixture.viewName}`).count(), {
        message: 'view should be removed from the sidebar after delete',
      })
      .toBe(0)
  })
})

test.describe('table editor — materialized view context menu', () => {
  test('copy materialized view definition copies CREATE statement to clipboard', async ({
    screen,
    context,
    ref,
  }) => {
    await using fixture = await setupMaterializedViewFixture()
    await goToTableEditor(context, ref)

    await openEntityContextMenu(screen, fixture.mvName)

    const definitionWait = waitForApiResponse(context, 'pg-meta', ref, 'query?key=view-definition-')
    await screen.getByRole('menuitem', 'Copy definition', { exact: false }).click()
    await definitionWait

    await expect(
      screen.getByText('Materialized view definition copied to clipboard', { exact: false })
    ).toBeVisible({
      timeout: 15000,
    })

    const clipboardText: string = await screen.evaluate(() => navigator.clipboard.readText())
    expect(clipboardText.toLowerCase()).toContain('create materialized view')
    expect(clipboardText.toLowerCase()).toContain(fixture.mvName.toLowerCase())
  })

  test('export materialized view as CSV shows confirmation and downloads', async ({
    screen,
    context,
    ref,
  }) => {
    await using fixture = await setupMaterializedViewFixture()
    await goToTableEditor(context, ref)

    await openEntityContextMenu(screen, fixture.mvName)
    const exportItem = screen.getByRole('menuitem', 'Export data', { exact: false })
    await expect(exportItem).toBeVisible()
    await exportItem.hover()
    await expect(exportItem).toHaveAttribute('data-state', /open/)
    await screen.getByRole('menuitem', 'Export view as CSV', { exact: false }).click()

    await expect(
      screen.getByText(/Exporting a materialized view may cause performance issues/i),
      'materialized view-specific confirmation reason should appear'
    ).toBeVisible({ timeout: 15000 })

    const download = await context.waitForDownload(() =>
      screen.getByRole('button', 'Submit', { exact: false }).click()
    )
    expect(download.suggestedFilename).toContain('.csv')
  })

  test('delete materialized view runs DROP and removes it from the sidebar', async ({
    screen,
    context,
    ref,
  }) => {
    await using fixture = await setupMaterializedViewFixture()
    await goToTableEditor(context, ref)

    await openEntityContextMenu(screen, fixture.mvName)
    await screen.getByRole('menuitem', 'Delete view', { exact: false }).click()

    await expect(
      screen.getByRole('heading', `Confirm deletion of materialized view "${fixture.mvName}"`, {
        exact: false,
      })
    ).toBeVisible({ timeout: 15000 })

    const deletePromise = waitForApiResponse(
      context,
      'pg-meta',
      ref,
      'query?key=materialized-view-delete-',
      { method: 'POST' }
    )
    const entityTypesPromise = waitForApiResponse(
      context,
      'pg-meta',
      ref,
      'query?key=entity-types-'
    )
    await screen.getByRole('button', 'Delete').click()
    await Promise.all([deletePromise, entityTypesPromise])

    await expect
      .poll(async () => await screen.getByRole('button', `View ${fixture.mvName}`).count())
      .toBe(0)
  })
})
