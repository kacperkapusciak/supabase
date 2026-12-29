import { expect } from 'e2e'
import type { WebScreen } from '@e2e-dev/web'
import type { Web } from './support/test.ts'

import { dropTable, query } from '../utils/db/index.js'
import { dismissToastsIfAny } from './support/dismiss-toast.ts'
import { openTableContextMenu } from './support/table-helpers.ts'
import { test, withSetupCleanup } from './support/test.ts'
import { createApiResponseWaiter, waitForTableToLoad } from './support/wait-for-response.ts'

const TABLE_NAME_PREFIX = 'pw_api_access'

/**
 * Verifies that the table has the expected API privileges for anon and authenticated roles.
 * Uses the database utility to query privileges directly.
 */
async function verifyTablePrivileges(
  schemaName: string,
  tableName: string,
  expectedPrivileges: {
    anon: Array<string>
    authenticated: Array<string>
  }
) {
  const results = await query<{ grantee: string; privilege_type: string }>(
    `SELECT grantee, privilege_type
     FROM information_schema.role_table_grants
     WHERE table_schema = $1
       AND table_name = $2
       AND grantee IN ('anon', 'authenticated')
       AND privilege_type IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE')
     ORDER BY grantee, privilege_type`,
    [schemaName, tableName]
  )

  // Group privileges by grantee
  const actualPrivileges: Record<string, Array<string>> = {
    anon: [],
    authenticated: [],
  }

  for (const row of results) {
    if (row.grantee === 'anon' || row.grantee === 'authenticated') {
      actualPrivileges[row.grantee].push(row.privilege_type)
    }
  }

  // Sort for comparison
  actualPrivileges.anon.sort()
  actualPrivileges.authenticated.sort()
  const sortedExpected = {
    anon: [...expectedPrivileges.anon].sort(),
    authenticated: [...expectedPrivileges.authenticated].sort(),
  }

  expect(actualPrivileges.anon).toEqual(sortedExpected.anon)
  expect(actualPrivileges.authenticated).toEqual(sortedExpected.authenticated)
}

/**
 * Locates the API access toggle switch for Data API access.
 * Only present when creating or duplicating a table (not when editing).
 */
function getApiAccessSwitch({ screen }: Web) {
  const dataApiSection = screen
    .locator('[data-testid="table-editor-side-panel"] div')
    .filter({ hasText: 'Data API access' })
    .filter({ has: screen.getByRole('switch') })
  return dataApiSection.getByRole('switch')
}

/**
 * Locates the "Manage access" link shown when editing an existing table.
 * Links out to the API settings page.
 */
function getManageAccessLink(screen: WebScreen) {
  const sidePanel = screen.getByTestId('table-editor-side-panel')
  return sidePanel.getByRole('link', 'Manage access', { exact: false })
}

test.describe('API Access Toggle', () => {
  test.beforeEach(async ({ screen, context, ref }) => {
    const loadPromise = waitForTableToLoad(context, ref)
    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await loadPromise
  })

  test('API access is default on for a new table', async ({ screen, context, ref }) => {
    const tableName = `${TABLE_NAME_PREFIX}_default_on`
    await using _ = await withSetupCleanup(
      async () => {
        // Nothing
      },
      async () => {
        await dropTable(tableName)
      }
    )
    // Open new table dialog
    await screen.getByRole('button', 'New table').click()
    await expect(screen.getByTestId('table-editor-side-panel')).toBeVisible()

    // Fill in table name
    await screen.getByTestId('table-name-input').fill(tableName)

    // Verify the toggle is checked by default
    const toggle = getApiAccessSwitch({ screen, context })
    await expect(toggle).toBeChecked()

    // Create the table
    const createTablePromise = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=table-create'
    )
    await screen.getByRole('button', 'Save', { exact: false }).click()
    await createTablePromise

    // Wait for success toast which indicates all operations are complete
    await expect(
      screen.getByText(`Table ${tableName} is good to go!`, { exact: false }),
      'Success toast should appear after table creation'
    ).toBeVisible({ timeout: 15000 })

    // Dismiss toast to prevent it from blocking subsequent interactions
    await dismissToastsIfAny(screen)

    await screen.locator('[data-testid="table-editor-side-panel"]').waitFor({ state: 'detached' })

    // Verify table was created
    await expect(
      screen.getByRole('button', `View ${tableName}`),
      'Table should be visible after creation'
    ).toBeVisible()

    // Verify all API access privileges were granted
    await verifyTablePrivileges('public', tableName, {
      anon: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
      authenticated: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
    })
  })

  test('can toggle API access off for a new table', async ({ screen, context, ref }) => {
    const tableName = `${TABLE_NAME_PREFIX}_toggle_off`
    await using _ = await withSetupCleanup(
      async () => {
        // Nothing
      },
      async () => {
        await dropTable(tableName)
      }
    )

    // Open new table dialog
    await screen.getByRole('button', 'New table').click()
    await expect(screen.getByTestId('table-editor-side-panel')).toBeVisible()

    // Fill in table name
    await screen.getByTestId('table-name-input').fill(tableName)

    // Toggle API access off
    const toggle = getApiAccessSwitch({ screen, context })
    await expect(toggle).toBeChecked()
    await toggle.click()
    await expect(toggle, 'Toggle should be unchecked after clicking').not.toBeChecked()

    // Create the table
    const createTablePromise = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=table-create'
    )
    await screen.getByRole('button', 'Save', { exact: false }).click()
    await createTablePromise

    // Wait for success toast which indicates all operations are complete
    await expect(
      screen.getByText(`Table ${tableName} is good to go!`, { exact: false }),
      'Success toast should appear after table creation'
    ).toBeVisible({ timeout: 15000 })

    // Dismiss toast to prevent it from blocking subsequent interactions
    await dismissToastsIfAny(screen)

    await screen.locator('[data-testid="table-editor-side-panel"]').waitFor({ state: 'detached' })

    // Verify table was created
    await expect(
      screen.getByRole('button', `View ${tableName}`),
      'Table should be visible after creation'
    ).toBeVisible()

    // Verify no API access privileges were granted
    await verifyTablePrivileges('public', tableName, {
      anon: [],
      authenticated: [],
    })
  })

  test('shows Manage access link when editing an existing table', async ({
    screen,
    context,
    ref,
  }) => {
    const tableName = `${TABLE_NAME_PREFIX}_edit`
    await using _ = await withSetupCleanup(
      async () => {
        // Nothing
      },
      async () => {
        await dropTable(tableName)
      }
    )
    // Create a table first
    await screen.getByRole('button', 'New table').click()
    await expect(screen.getByTestId('table-editor-side-panel')).toBeVisible()
    await screen.getByTestId('table-name-input').fill(tableName)

    const createPromise = createApiResponseWaiter(context, 'pg-meta', ref, 'query?key=table-create')
    await screen.getByRole('button', 'Save', { exact: false }).click()
    await createPromise

    await expect(
      screen.getByText(`Table ${tableName} is good to go!`, { exact: false }),
      'Success toast should appear after table creation'
    ).toBeVisible({ timeout: 15000 })

    await dismissToastsIfAny(screen)
    await screen.locator('[data-testid="table-editor-side-panel"]').waitFor({ state: 'detached' })
    await expect(screen.getByRole('button', `View ${tableName}`)).toBeVisible()

    // Navigate back and open the edit panel
    const loadPromise = waitForTableToLoad(context, ref)
    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await loadPromise

    const navigationPromise = screen.waitForURL(/\/editor\/\d+\?schema=public$/)
    await screen.getByRole('button', `View ${tableName}`).click()
    await navigationPromise

    await openTableContextMenu(screen, tableName)
    await screen.getByRole('menuitem', 'Edit table', { exact: false }).click()
    await expect(screen.getByTestId('table-editor-side-panel')).toBeVisible()

    // Data API access section is visible
    await expect(
      screen.getByText('Data API access', { exact: false }),
      'Data API access label should be visible in edit mode'
    ).toBeVisible()

    // In edit mode the panel shows a "Manage access" link instead of a toggle switch
    const manageAccessLink = getManageAccessLink(screen)
    await expect(
      manageAccessLink,
      'Manage access link should be visible in edit mode'
    ).toBeVisible()
  })

  test('preserves API grants when editing non-privilege table properties', async ({
    screen,
    context,
    ref,
  }) => {
    const tableName = `${TABLE_NAME_PREFIX}_preserve_grants`
    await using _ = await withSetupCleanup(
      async () => {
        // Nothing
      },
      async () => {
        await dropTable(tableName)
      }
    )
    // Step 1: Create a table with API access on (default — full grants)
    await screen.getByRole('button', 'New table').click()
    await expect(screen.getByTestId('table-editor-side-panel')).toBeVisible()
    await screen.getByTestId('table-name-input').fill(tableName)

    // Verify toggle is on by default
    const toggle = getApiAccessSwitch({ screen, context })
    await expect(toggle).toBeChecked()

    let createPromise = createApiResponseWaiter(context, 'pg-meta', ref, 'query?key=table-create')
    await screen.getByRole('button', 'Save', { exact: false }).click()
    await createPromise

    await expect(
      screen.getByText(`Table ${tableName} is good to go!`, { exact: false }),
      'Success toast should appear after table creation'
    ).toBeVisible({ timeout: 15000 })

    await screen.locator('[data-testid="table-editor-side-panel"]').waitFor({ state: 'detached' })
    await expect(screen.getByRole('button', `View ${tableName}`)).toBeVisible()

    // Verify full privileges were granted
    await verifyTablePrivileges('public', tableName, {
      anon: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
      authenticated: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
    })

    // Step 2: Navigate back and edit only the description
    let loadPromise = waitForTableToLoad(context, ref)
    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await loadPromise

    await screen.getByRole('button', `View ${tableName}`).click()
    await screen.waitForURL(/\/editor\/\d+\?schema=public$/)

    await openTableContextMenu(screen, tableName)
    await screen.getByRole('menuitem', 'Edit table', { exact: false }).click()
    await expect(screen.getByTestId('table-editor-side-panel')).toBeVisible()

    const descriptionInput = screen
      .getByTestId('table-editor-side-panel')
      .getByPlaceholder('Optional', { exact: false })
    await descriptionInput.fill('Test description for grant preservation')

    const updatePromise = createApiResponseWaiter(context, 'pg-meta', ref, 'query?key=table-update')
    await screen.getByRole('button', 'Save', { exact: false }).click()
    await updatePromise

    await expect(
      screen.getByText(`Successfully updated ${tableName}!`, { exact: false }),
      'Success toast should appear after table update'
    ).toBeVisible({ timeout: 15000 })

    await screen.locator('[data-testid="table-editor-side-panel"]').waitFor({ state: 'detached' })

    // Step 3: Verify the full privileges are unchanged after the description edit
    await verifyTablePrivileges('public', tableName, {
      anon: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
      authenticated: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
    })
  })
})
