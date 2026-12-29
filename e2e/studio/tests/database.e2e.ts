import { expect } from 'e2e'
import type { WebScreen } from '@e2e-dev/web'

import { expectClipboardValue } from './support/clipboard.ts'
import { createTable, dropTable, query } from '../utils/db/index.js'
import { dismissToastsIfAny } from './support/dismiss-toast.ts'
import { test, withSetupCleanup } from './support/test.ts'
import { createApiResponseWaiter, waitForApiResponse } from './support/wait-for-response.ts'

async function focusTableInVisualizer(screen: WebScreen, tableName: string) {
  await screen.getByTestId('find-table-selector').click()
  await screen.getByPlaceholder('Find table…', { exact: false }).fill(tableName)
  await screen.getByRole('option', tableName).click()
}

test.describe('Database', () => {
  test.describe('Schema Visualizer', () => {
    test('actions works as expected', async ({ screen, context, ref }) => {
      const databaseTableName = 'pw_database_schema_table'
      const databaseColumnName = 'pw_database_schema_column'
      await using _ = await withSetupCleanup(
        async () => {
          await createTable(databaseTableName, databaseColumnName)
        },
        async () => {
          await dropTable(databaseTableName)
        }
      )

      await screen.navigate(`/project/${ref}/database/schemas?schema=public`)

      // Gate on the UI, not the pg-meta XHR: under the TanStack build the
      // schema is delivered via the SSR stream, so a `waitForResponse` for the
      // `public-infinite_tables` query never fires client-side and times out.
      // Focusing the freshly-created table already auto-waits for the schema
      // (including the new table) to load in the visualizer.
      await focusTableInVisualizer(screen, databaseTableName)

      // validates table and column exists
      await expect(screen.getByText(databaseTableName)).toBeVisible()
      await expect(screen.getByText(databaseColumnName)).toBeVisible()

      // copies schema definition to clipboard
      await screen.getByRole('button', 'Copy as SQL', { exact: false }).click()
      await expect(screen.getByTestId('copy-sql-ready')).toBeVisible()
      //pg-meta does not guarantee column order within a table. So isolate this table's CREATE TABLE block and
      // assert each line is present regardless of column order.
      const expectedTableLines = [
        `CREATE TABLE public.${databaseTableName} (`,
        `  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,`,
        `  created_at timestamp with time zone DEFAULT now(),`,
        `  ${databaseColumnName} text,`,
        `  CONSTRAINT ${databaseTableName}_pkey PRIMARY KEY (id)`,
      ]
      await expect(async () => {
        const clipboard = await screen.evaluate(() => navigator.clipboard.readText())
        // The trailing " (" disambiguates from tables sharing this name as a prefix.
        const start = clipboard.indexOf(`CREATE TABLE public.${databaseTableName} (`)
        expect(start, 'clipboard should contain the table definition').toBeGreaterThanOrEqual(0)
        const block = clipboard.slice(start, clipboard.indexOf(');', start) + 2)
        for (const line of expectedTableLines) {
          expect(block).toContain(line)
        }
      }).toPass({ timeout: 2000 })

      await expect(screen.getByText('Successfully copied as SQL', { exact: false })).toBeVisible({
        timeout: 15000,
      })
      await dismissToastsIfAny(screen)
      await expect(screen.locator('[data-sonner-toast]')).toHaveCount(0)

      // downloads schema diagram when export is triggered
      await screen.getByRole('button', 'Export options', { exact: false }).click()
      const download = await context.waitForDownload(() =>
        screen.getByRole('menuitem', 'Download as PNG', { exact: false }).click()
      )
      expect(download.suggestedFilename).toContain('.png')

      await expect(
        screen.getByText('Successfully downloaded as PNG', { exact: false })
      ).toBeVisible({ timeout: 15000 })
      await dismissToastsIfAny(screen)
      await expect(screen.locator('[data-sonner-toast]')).toHaveCount(0)

      // changing schema -> auth
      await screen.getByTestId('schema-selector').click()
      await screen.getByRole('option', 'auth', { exact: false }).click()

      // No waitForResponse for auth-infinite_tables here: it fires on the
      // schema switch above and can resolve before a listener registered now
      // attaches (and is SSR-streamed under TanStack) — the same race that
      // flaked this test. focusTableInVisualizer below already auto-waits for
      // the auth schema's tables to load.
      for (const tableName of ['users', 'sso_providers', 'saml_providers']) {
        await focusTableInVisualizer(screen, tableName)
        await expect(screen.getByText(tableName)).toBeVisible()
      }
    })

    test('table actions work as expected', async ({ screen, context, ref }) => {
      const databaseTableName = 'pw_database_schema_table_actions'
      const databaseColumnName = 'pw_database_schema_column_table_actions'
      await using _ = await withSetupCleanup(
        async () => {
          await createTable(databaseTableName, databaseColumnName)
        },
        async () => {
          await dropTable(databaseTableName)
        }
      )
      await screen.navigate(`/project/${ref}/database/schemas?schema=public`)

      // Gate on the UI, not the pg-meta XHR: under the TanStack build the
      // schema is delivered via the SSR stream, so a `waitForResponse` for the
      // `public-infinite_tables` query never fires client-side and times out.
      // Focusing the freshly-created table already auto-waits for the schema
      // (including the new table) to load in the visualizer.
      await focusTableInVisualizer(screen, databaseTableName)

      // validates table and column exists
      await expect(screen.getByText(databaseTableName)).toBeVisible()
      // test we can edit the column
      const tableActionsButton = screen.getByRole('button', `${databaseTableName} actions`, {
        exact: false,
      })
      await tableActionsButton.click()
      const editTableMenuItem = screen.getByRole('menuitem', 'Edit table', { exact: false })
      await expect(editTableMenuItem).toBeVisible()
      await editTableMenuItem.press('Enter')
      await expect(editTableMenuItem).not.toBeVisible()
      const dialog = screen.getByRole('dialog')
      await expect(dialog).toBeVisible()
      await expect(dialog.getByText('timestamptz', { exact: false })).toBeVisible()
      // FIXME: For some reason, the dialog is not stable and rerenders, sometimes preventing the description to be filled
      await expect(async () => {
        const description = screen.getByLabel('Description', { exact: false })
        await description.fill('Bazinga')
        await expect(description).toHaveValue('Bazinga', { timeout: 500 })
      }).toPass()
      await screen.getByRole('button', 'Save', { exact: false }).click()
      await expect(
        screen.getByText(`Successfully updated ${databaseTableName}!`, { exact: false })
      ).toBeVisible()
      await expect(screen.getByRole('dialog')).not.toBeVisible()

      // test the schema view has been refreshed
      await tableActionsButton.click()
      await expect(editTableMenuItem).toBeVisible()
      await editTableMenuItem.press('Enter')
      await expect(editTableMenuItem).not.toBeVisible()
      await expect(screen.getByRole('dialog')).toBeVisible()
      await expect(screen.getByLabel('Description', { exact: false })).toHaveValue('Bazinga')
      await screen.getByRole('button', 'Cancel', { exact: false }).click()
      await expect(screen.getByRole('dialog')).not.toBeVisible()

      await tableActionsButton.click()
      const copyTableNameMenuItem = screen.getByRole('menuitem', 'Copy name', { exact: false })
      await expect(copyTableNameMenuItem).toBeVisible()
      await copyTableNameMenuItem.press('Enter')
      await expect(copyTableNameMenuItem).not.toBeVisible()
      await expectClipboardValue({ context, value: databaseTableName, exact: true })

      await tableActionsButton.click()
      const viewInTableEditorMenuItem = screen.getByRole('menuitem', 'View in Table Editor', {
        exact: false,
      })
      await expect(viewInTableEditorMenuItem).toBeVisible()
      await viewInTableEditorMenuItem.press('Enter')
      await screen.waitForURL(/.*\/editor\/\d+/)
      await expect(screen.getByRole('tab', databaseTableName, { exact: false })).toBeVisible()
    })

    test('columns actions work as expected', async ({ screen, context, ref }) => {
      const databaseTableName = 'pw_database_schema_columns_actions'
      const databaseColumnName = 'pw_database_schema_column_actions'
      await using _ = await withSetupCleanup(
        async () => {
          await createTable(databaseTableName, databaseColumnName)
        },
        async () => {
          await dropTable(databaseTableName)
        }
      )
      await screen.navigate(`/project/${ref}/database/schemas?schema=public`)

      // Gate on the UI, not the pg-meta XHR: under the TanStack build the
      // schema is delivered via the SSR stream, so a `waitForResponse` for the
      // `public-infinite_tables` query never fires client-side and times out.
      // Focusing the freshly-created table already auto-waits for the schema
      // (including the new table) to load in the visualizer.
      await focusTableInVisualizer(screen, databaseTableName)

      // validates table and column exists
      await expect(screen.getByText(databaseTableName)).toBeVisible()
      await expect(screen.getByText(databaseColumnName)).toBeVisible()
      // test we can edit the column
      const columnActionsButton = screen.getByRole(
        'button',
        `${databaseTableName} ${databaseColumnName} actions`,
        { exact: false }
      )
      await columnActionsButton.click()
      const editColumnMenuItem = screen.getByRole('menuitem', 'Edit column', { exact: false })
      await expect(editColumnMenuItem).toBeVisible()
      await editColumnMenuItem.press('Enter')
      await screen.getByLabel('Description', { exact: false }).fill('Bazinga')
      await screen.getByRole('button', 'Save', { exact: false }).click()
      await expect(
        screen.getByText(`Successfully updated column "${databaseColumnName}"`, { exact: false })
      ).toBeVisible()
      await expect(screen.getByRole('dialog')).not.toBeVisible()

      // test the schema view has been refreshed
      await columnActionsButton.click()
      await expect(editColumnMenuItem).toBeVisible()
      await editColumnMenuItem.press('Enter')
      await expect(screen.getByLabel('Description', { exact: false })).toHaveValue('Bazinga')
      await screen.getByRole('button', 'Cancel', { exact: false }).click()
      await expect(screen.getByRole('dialog')).not.toBeVisible()

      await columnActionsButton.click()
      const copyColumnNameMenuItem = screen.getByRole('menuitem', 'Copy name', { exact: false })
      await expect(copyColumnNameMenuItem).toBeVisible()
      await copyColumnNameMenuItem.press('Enter')
      await expectClipboardValue({ context, value: databaseColumnName, exact: true })
    })
  })

  test.describe('Tables', () => {
    test('actions works as expected', async ({ screen, context, ref }) => {
      const databaseTableName = 'pw_database_table_actions'
      const databaseColumnName = 'pw_database_column_actions'
      await using _ = await withSetupCleanup(
        async () => {
          await createTable(databaseTableName, databaseColumnName)
        },
        async () => {
          await dropTable(databaseTableName)
        }
      )
      const wait = createApiResponseWaiter(
        context,
        'pg-meta',
        ref,
        'query?key=entity-types-public-'
      )
      await screen.navigate(`/project/${ref}/database/tables?schema=public`)
      await wait

      // check new table button is present in public schema
      await expect(screen.getByRole('button', 'New table', { exact: false })).toBeVisible()

      // validates database name is present and has accurate number of columns
      const tableRow = screen
        .getByRole('row')
        .filter({ has: screen.getByText(databaseTableName) })
        .first()
      await expect(tableRow).toContainText(databaseTableName)
      await expect(tableRow.getByRole('cell').filter({ hasText: /^3$/ }).first()).toBeVisible()
      await expect(tableRow.getByRole('link', 'View columns', { exact: false })).toBeVisible()

      // change schema -> auth
      await screen.getByTestId('schema-selector').click()
      await screen.getByPlaceholder('Find schema...', { exact: false }).fill('auth')
      const authSchemaWait = createApiResponseWaiter(
        context,
        'pg-meta',
        ref,
        'query?key=entity-types-auth-'
      )
      await screen.getByRole('option', 'auth', { exact: false }).click()
      await authSchemaWait
      await expect(screen.getByText('sso_providers', { exact: false })).toBeVisible()
      // check new table button is not present in other schemas
      await expect(screen.getByRole('button', 'New table', { exact: false })).not.toBeVisible()

      // filter by querying
      await screen.getByRole('textbox', 'Search for a table', { exact: false }).fill('mfa')
      await expect(screen.getByText('sso_providers', { exact: false })).not.toBeVisible()
      await expect(screen.getByText('mfa_factors', { exact: false })).toBeVisible()
    })

    test('CRUD operations and copy works as expected', async ({ screen, context, ref }) => {
      const databaseTableName = 'pw_database_table_crud_table'
      const databaseTableNameNew = 'pw_database_table_crud_new'
      const databaseTableNameUpdated = 'pw_database_table_crud_updated'
      const databaseTableNameDuplicate = 'pw_database_table_crud_duplicate'
      const databaseColumnName = 'pw_database_column_table_crud'

      await using _ = await withSetupCleanup(
        async () => {
          await createTable(databaseTableName, databaseColumnName)
        },
        async () => {
          // Cleanup the table in case the test failed at some point
          await dropTable(databaseTableName)
          await dropTable(databaseTableNameNew)
          await dropTable(databaseTableNameUpdated)
          await dropTable(databaseTableNameDuplicate)
        }
      )
      const databaseLoadWait = createApiResponseWaiter(
        context,
        'pg-meta',
        ref,
        'query?key=entity-types-public-'
      )
      await screen.navigate(`/project/${ref}/database/tables?schema=public`)
      // Wait for database tables to be populated
      await databaseLoadWait

      // create a new table
      await screen.getByRole('button', 'New table', { exact: false }).click()
      await expect(screen.getByRole('dialog')).toBeVisible()
      await screen.getByLabel('Name').fill(databaseTableNameNew)
      const createTableWait = createApiResponseWaiter(
        context,
        'pg-meta',
        ref,
        'query?key=table-create'
      )
      await screen.getByRole('button', 'Save', { exact: false }).click()

      // validate table creation
      await createTableWait
      await expect(screen.getByRole('dialog')).not.toBeVisible()

      await expect(screen.getByText(databaseTableNameNew)).toBeVisible()
      await expect(
        screen.getByText('Table pw_database_table_crud_new is good to go!', { exact: false })
      ).toBeVisible()
      await screen.getByRole('button', 'Close toast', { exact: false }).click()

      // edit a new table
      await screen
        .getByRole('row', databaseTableNameNew, { exact: false })
        .getByRole('button', `Table ${databaseTableNameNew} actions`, { exact: false })
        .click()
      await screen.getByRole('menuitem', 'Edit table', { exact: false }).click()
      await expect(screen.getByRole('dialog')).toBeVisible()
      await expect(
        screen.getByText(`Update table ${databaseTableNameNew}`, { exact: false })
      ).toBeVisible()
      // Ensure table data is loaded
      await expect(screen.getByLabel('Name')).toHaveValue(databaseTableNameNew)
      await screen.getByLabel('Name').fill(databaseTableNameUpdated)
      const updateTableWait = createApiResponseWaiter(
        context,
        'pg-meta',
        ref,
        'query?key=table-update'
      )
      await screen.getByRole('button', 'Save', { exact: false }).click()

      // validate table update — the toBeVisible assertion below already waits
      // for the list to refetch, so no racy post-mutation waitForResponse here.
      await updateTableWait
      await expect(
        screen.getByRole('row').filter({ has: screen.getByText(databaseTableNameUpdated) })
      ).toBeVisible()
      await expect(
        screen.getByText(`Successfully updated ${databaseTableNameUpdated}!`, { exact: false })
      ).toBeVisible()
      await screen.getByRole('button', 'Close toast', { exact: false }).click()
      await expect(screen.getByRole('dialog')).not.toBeVisible()

      // duplicate table
      await screen
        .getByRole('row', databaseTableNameUpdated, { exact: false })
        .getByRole('button', `Table ${databaseTableNameUpdated} actions`, { exact: false })
        .click()
      await screen.getByRole('menuitem', 'Duplicate Table', { exact: false }).click()
      await expect(screen.getByRole('dialog')).toBeVisible()
      await screen.getByLabel('Name', { exact: false }).fill(databaseTableNameDuplicate)
      await screen.getByLabel('Description', { exact: false }).fill('')
      const duplicateTableWait = createApiResponseWaiter(context, 'pg-meta', ref, 'query?key=')
      await screen.getByRole('button', 'Save', { exact: false }).click()

      // validate table duplicate — the toBeVisible assertion below already
      // waits for the list to refetch, so no racy post-mutation wait here.
      await duplicateTableWait
      await expect(
        screen.getByRole('row').filter({ has: screen.getByText(databaseTableNameDuplicate) })
      ).toBeVisible()
      await expect(
        screen.getByText(
          `Table ${databaseTableNameUpdated} has been successfully duplicated into ${databaseTableNameDuplicate}!`,
          { exact: false }
        )
      ).toBeVisible()
      await screen.getByRole('button', 'Close toast', { exact: false }).click()
      await expect(screen.getByRole('dialog')).not.toBeVisible()

      // delete tables
      await screen
        .getByRole('row', databaseTableNameUpdated, { exact: false })
        .getByRole('button', `Table ${databaseTableNameUpdated} actions`, { exact: false })
        .click()
      await screen.getByRole('menuitem', 'Delete table', { exact: false }).click()
      await expect(screen.getByRole('dialog')).toBeVisible()
      await screen.getByRole('checkbox', 'Drop table with cascade?', { exact: false }).check()
      const deleteDuplicateWait = createApiResponseWaiter(
        context,
        'pg-meta',
        ref,
        'query?key=table-delete'
      )
      await screen.getByRole('button', 'Delete', { exact: false }).click()
      await deleteDuplicateWait
      await expect(screen.getByRole('dialog')).not.toBeVisible()

      await screen
        .getByRole('row', databaseTableNameDuplicate, { exact: false })
        .getByRole('button', `Table ${databaseTableNameDuplicate} actions`, { exact: false })
        .click()
      await screen.getByRole('menuitem', 'Delete table', { exact: false }).click()
      await expect(screen.getByRole('dialog')).toBeVisible()
      await screen.getByRole('checkbox', 'Drop table with cascade?', { exact: false }).check()
      const deleteUpdatedWait = createApiResponseWaiter(
        context,
        'pg-meta',
        ref,
        'query?key=table-delete'
      )
      await screen.getByRole('button', 'Delete', { exact: false }).click()
      await deleteUpdatedWait
      await expect(screen.getByRole('dialog')).not.toBeVisible()

      // validate navigating to table editor from database table page
      await screen
        .getByRole('row', databaseTableName, { exact: false })
        .getByRole('button')
        .last()
        .click()
      await screen.getByRole('menuitem', 'View in Table Editor', { exact: false }).click()
      await screen.waitForURL(/.*\/editor\/\d+/)
    })
  })

  test.describe('Tables columns', () => {
    test('can view, create, update, delete, and filter table columns', async ({
      screen,
      context,
      ref,
    }) => {
      const databaseTableName = 'pw_database_columns_table'
      const databaseColumnName = 'pw_database_column_crud'
      const databaseColumnName2 = 'pw_database_column_crud_2'
      const databaseColumnName3 = 'pw_database_column_crud_3'

      await using _ = await withSetupCleanup(
        async () => {
          await createTable(databaseTableName, databaseColumnName)
        },
        async () => {
          await dropTable(databaseTableName)
        }
      )

      const databaseWait = createApiResponseWaiter(
        context,
        'pg-meta',
        ref,
        'query?key=entity-types-public-'
      )
      await screen.navigate(`/project/${ref}/database/tables?schema=public`)

      // Wait for database tables to be populated
      await databaseWait

      // navigate to table columns
      const databaseRow = screen.getByRole('row', databaseTableName, { exact: false })
      await databaseRow.getByRole('link', 'View columns', { exact: false }).click()
      await screen.waitForURL(/.*\/database\/tables\/\d+/)

      // validate and display everything correctly
      const columnDatabaseRow = screen.getByRole('row', databaseColumnName, { exact: false })
      await expect(columnDatabaseRow).toContainText(databaseColumnName)
      await expect(columnDatabaseRow).toContainText('text')

      // create a new table column
      await screen.getByRole('button', 'New column', { exact: false }).click()
      await expect(screen.getByRole('dialog')).toBeVisible()
      await screen.getByLabel('name', { exact: false }).fill(databaseColumnName2)
      await screen.getByText('Choose a column type...', { exact: false }).click()
      await screen.getByText('numeric').click()
      const columnCreateWait = createApiResponseWaiter(
        context,
        'pg-meta',
        ref,
        'query?key=column-create'
      )
      const columnCreateRefreshWait = createApiResponseWaiter(
        context,
        'pg-meta',
        ref,
        'query?key=table-editor-'
      )
      await screen.getByRole('button', 'Save', { exact: false }).click()

      // wait for response + validate
      await columnCreateWait
      await columnCreateRefreshWait
      await expect(screen.getByRole('dialog')).not.toBeVisible()

      const columnDatabase2Row = screen.getByRole('row', databaseColumnName2, { exact: false })
      await expect(columnDatabase2Row).toContainText(databaseColumnName2)
      await expect(columnDatabase2Row).toContainText('numeric')

      // update table column
      await columnDatabase2Row.getByRole('button', 'Edit', { exact: false }).click()
      await expect(screen.getByRole('dialog')).toBeVisible()
      await screen.getByLabel('name', { exact: false }).fill(databaseColumnName3)
      const columnUpdateWait = createApiResponseWaiter(
        context,
        'pg-meta',
        ref,
        'query?key=column-update'
      )
      const columnUpdateRefreshWait = createApiResponseWaiter(
        context,
        'pg-meta',
        ref,
        'query?key=table-editor-'
      )
      await screen.getByRole('button', 'Save', { exact: false }).click()

      // wait for response + validate
      await columnUpdateWait
      await columnUpdateRefreshWait
      await expect(screen.getByRole('dialog')).not.toBeVisible()

      // delete table column
      const columnDatabase3Row = screen.getByRole('row', databaseColumnName3, { exact: false })
      await columnDatabase3Row.getByRole('button').last().click()
      await screen.getByRole('menuitem', 'Delete column', { exact: false }).click()
      await screen.getByRole('checkbox', 'Drop column with cascade?', { exact: false }).check()
      const columnDeleteWait = createApiResponseWaiter(
        context,
        'pg-meta',
        ref,
        'query?key=column-delete'
      )
      const columnDeleteRefreshWait = createApiResponseWaiter(
        context,
        'pg-meta',
        ref,
        'query?key=table-editor-'
      )
      await screen.getByRole('button', 'Delete', { exact: false }).click()

      // wait for response + validate
      await columnDeleteWait
      await columnDeleteRefreshWait
      await expect(
        screen.getByText(`Successfully deleted column "${databaseColumnName3}"`, { exact: false }),
        'Delete confirmation toast should be visible'
      ).toBeVisible()

      // test filtering columns
      await screen.getByRole('textbox', 'Filter columns', { exact: false }).fill('id')
      await expect(screen.getByRole('row', 'id', { exact: false })).toBeVisible()
      await expect(screen.getByRole('row', databaseColumnName, { exact: false })).not.toBeVisible()
    })
  })

  test.describe('Triggers', () => {
    test('actions works as expected', async ({ screen, context, ref }) => {
      const triggersLoadWait = createApiResponseWaiter(
        context,
        'pg-meta',
        ref,
        'query?key=triggers'
      )
      await screen.navigate(`/project/${ref}/database/triggers?schema=public`)

      // Wait for database triggers to be populated
      await triggersLoadWait

      const newTriggerButton = screen.getByRole('button', 'New trigger', { exact: false }).first()
      // create new trigger button to exist in public schema
      await expect(newTriggerButton).toBeVisible()

      // change schema -> realtime
      await screen.getByTestId('schema-selector').click()
      await screen.getByPlaceholder('Find schema...', { exact: false }).fill('realtime')
      await screen.getByRole('option', 'realtime').click()
      await expect(screen.getByText('tr_check_filters', { exact: false })).toBeVisible()
      // create new trigger button does not exist in other schemas
      await expect(screen.getByRole('button', 'New trigger', { exact: false })).not.toBeVisible()

      // filter by querying
      await screen.getByRole('textbox', 'Search for a trigger', { exact: false }).fill('abc')
      await expect(screen.getByText('tr_check_filters', { exact: false })).not.toBeVisible()
    })

    test('CRUD operations works as expected', async ({ screen, context, ref }) => {
      const databaseTableName = 'pw_database_trigger_table'
      const databaseColumnName = 'pw_database_column_trigger'
      const databaseTriggerName = 'pw_database_trigger'
      const databaseTriggerNameUpdated = 'pw_database_trigger_updated'

      await using _ = await withSetupCleanup(
        async () => {
          await createTable(databaseTableName, databaseColumnName)
        },
        async () => {
          await query(`drop trigger if exists ${databaseTriggerName} on ${databaseTableName};`)
          await query(
            `drop trigger if exists ${databaseTriggerNameUpdated} on ${databaseTableName};`
          )
          await dropTable(databaseTableName)
        }
      )

      const triggersCrudLoadWait = createApiResponseWaiter(
        context,
        'pg-meta',
        ref,
        'query?key=triggers'
      )
      await screen.navigate(`/project/${ref}/database/triggers?schema=public`)

      // Wait for database triggers to be populated
      await triggersCrudLoadWait

      // create new trigger
      await screen.getByRole('button', 'New trigger', { exact: false }).first().click()
      await screen
        .getByRole('textbox', 'Name of trigger', { exact: false })
        .fill(databaseTriggerName)
      await screen.getByRole('combobox').first().click()
      await screen.getByRole('option', `public.${databaseTableName}`).click()
      await screen.getByRole('checkbox').first().click()
      await screen.getByRole('checkbox').nth(1).click()
      await screen.getByRole('checkbox').nth(2).click()
      await screen.getByRole('button', 'Choose a function to trigger', { exact: false }).click()
      await screen.locator('p').filter({ hasText: 'subscription_check_filters' }).click()
      const triggerCreateWait = createApiResponseWaiter(
        context,
        'pg-meta',
        ref,
        'query?key=trigger-create'
      )
      await screen.getByRole('button', /^(Create|Save) trigger$/).click()

      // validate trigger creation
      await triggerCreateWait
      await expect(
        screen.getByText(`Successfully created trigger`, { exact: false }),
        'Trigger creation confirmation toast should be visible'
      ).toBeVisible({
        timeout: 50000,
      })
      const triggerRow = screen.getByRole('row', databaseTriggerName, { exact: false })
      await expect(triggerRow).toContainText('subscription_check_filters')
      await expect(triggerRow).toContainText(databaseTriggerName)

      // update trigger
      await triggerRow.getByRole('button', /actions$/i).click()
      await screen.getByRole('menuitem', 'Edit trigger', { exact: false }).click()
      await screen
        .getByRole('textbox', 'Name of trigger', { exact: false })
        .fill(databaseTriggerNameUpdated)
      const triggerUpdateWait = createApiResponseWaiter(
        context,
        'pg-meta',
        ref,
        'query?key=trigger-update'
      )
      await screen.getByRole('button', /^(Create|Save) trigger$/).click()

      // validate trigger update
      await triggerUpdateWait
      await expect(
        screen.getByText(`Successfully updated trigger`, { exact: false }),
        'Trigger updated confirmation toast should be visible'
      ).toBeVisible({
        timeout: 50000,
      })
      const updatedTriggerRow = screen.getByRole('row', databaseTriggerNameUpdated, {
        exact: false,
      })
      await expect(updatedTriggerRow).toContainText('subscription_check_filters')
      await expect(updatedTriggerRow).toContainText(databaseTriggerNameUpdated)

      // delete trigger
      await updatedTriggerRow.getByRole('button', /actions$/i).click()
      await screen.getByRole('menuitem', 'Delete trigger', { exact: false }).click()
      await screen
        .getByPlaceholder('Type in name of trigger', { exact: false })
        .fill(databaseTriggerNameUpdated)
      await screen
        .getByRole('button', `Delete trigger ${databaseTriggerNameUpdated}`, { exact: false })
        .click()
      await expect(
        screen.getByText(`Successfully removed ${databaseTriggerNameUpdated}`, { exact: false }),
        'Delete confirmation toast should be visible'
      ).toBeVisible({
        timeout: 50000,
      })
    })
  })

  test.describe('Database Indexes', () => {
    test('actions works as expected', async ({ screen, context, ref }) => {
      const indexesLoadWait = createApiResponseWaiter(
        context,
        'pg-meta',
        ref,
        'query?key=indexes-public'
      )
      await screen.navigate(`/project/${ref}/database/indexes?schema=public`)

      // Wait for database indexes to be populated
      await indexesLoadWait

      // create new index button exists in public schema
      await expect(screen.getByRole('button', 'Create index', { exact: false })).toBeVisible()

      // change schema -> auth
      await screen.getByTestId('schema-selector').click()
      await screen.getByPlaceholder('Find schema...', { exact: false }).fill('auth')
      await screen.getByRole('option', 'auth', { exact: false }).click()

      const ssoProvidersPkeyRow = screen.getByRole('row', 'sso_providers_pkey', { exact: false })
      const confirmationTokenIdxRow = screen.getByRole('row', 'confirmation_token_idx', {
        exact: false,
      })
      const createIndexButton = screen.getByRole('button', 'Create index', { exact: false }).first()

      await expect(ssoProvidersPkeyRow).toBeVisible()
      await expect(confirmationTokenIdxRow).toBeVisible()
      // create new index button does not exist in other schemas
      await expect(createIndexButton).not.toBeVisible()

      // filter by querying
      await screen.getByRole('textbox', 'Search for an index', { exact: false }).fill('users')

      await expect(screen.getByText('sso_providers_pkey', { exact: false })).not.toBeVisible()
      await expect(screen.getByText('confirmation_token_idx', { exact: false })).toBeVisible()

      // check index definition
      await screen
        .getByRole('row', 'confirmation_token_idx', { exact: false })
        .getByRole('button')
        .last()
        .click()
      await expect(
        screen.getByText(
          `CREATE UNIQUE INDEX confirmation_token_idx ON auth.users USING btree (confirmation_token) WHERE ((confirmation_token)::text !~ '^[0-9 ]*$'::text)`,
          { exact: false }
        )
      ).toBeVisible()
    })

    test('CRUD operations works as expected', async ({ screen, context, ref }) => {
      const databaseTableName = 'pw_database_indexes_table'
      const databaseColumnName = 'pw_database_column_index'
      const databaseIndexName = 'pw_database_index'

      await using _ = await withSetupCleanup(
        async () => {
          await createTable(databaseTableName, databaseColumnName)
        },
        async () => {
          await query(`drop index if exists ${databaseIndexName};`)
          await dropTable(databaseTableName)
        }
      )
      const indexWait = waitForApiResponse(context, 'pg-meta', ref, 'query?key=indexes-public')
      await screen.navigate(`/project/${ref}/database/indexes?schema=public`)

      // Wait for database indexes to be populated
      await indexWait

      // create new index
      await screen.getByRole('button', 'Create index', { exact: false }).click()
      await screen.getByRole('button', 'Select a table', { exact: false }).click()

      const columnsWait = waitForApiResponse(
        context,
        'pg-meta',
        ref,
        `query?key=table-columns-public-${databaseTableName}`
      )
      await screen.getByRole('option', databaseTableName).click()
      await columnsWait

      await screen.getByRole('combobox', 'Select up to 32 columns', { exact: false }).click()
      await screen.getByRole('option', databaseColumnName, { exact: false }).click()
      await screen.getByRole('button', 'Create index', { exact: false }).click()
      await expect(
        screen.getByText(`Successfully created index`, { exact: false }),
        'Index creation confirmation toast should be visible.'
      ).toBeVisible({ timeout: 50000 })
      await expect(screen.getByText(`${databaseTableName}_${databaseColumnName}_idx`)).toBeVisible()

      // check index definition
      const newIndexRow = screen.getByRole(
        'row',
        `${databaseTableName}_${databaseColumnName}_idx`,
        { exact: false }
      )
      await newIndexRow.getByRole('button', 'View definition', { exact: false }).click()
      await expect(
        screen.getByText(
          `CREATE INDEX ${databaseTableName}_${databaseColumnName}_idx ON public.${databaseTableName} USING btree (${databaseColumnName})`,
          { exact: false }
        )
      ).toBeVisible()
      await screen.getByRole('button', 'Cancel', { exact: false }).click()

      // delete the index
      await newIndexRow.getByRole('button', 'Delete index', { exact: false }).click()
      const indexDeleteWait = createApiResponseWaiter(context, 'pg-meta', ref, 'query?key=indexes')
      await screen.getByRole('button', 'Confirm delete', { exact: false }).click()
      await indexDeleteWait
      await expect(
        screen.getByText('Successfully deleted index', { exact: false }),
        'Index deletion confirmation toast should be visible'
      ).toBeVisible({ timeout: 50000 })
    })
  })

  test.describe('Roles', () => {
    test('actions works as expected', async ({ screen, context, ref }) => {
      const rolesLoadWait = createApiResponseWaiter(
        context,
        'pg-meta',
        ref,
        'query?key=database-roles'
      )
      await screen.navigate(`/project/${ref}/database/roles`)

      // Wait for database roles list to be populated
      await rolesLoadWait

      // filter between active and all roles
      await screen.getByRole('button', 'Active roles', { exact: false }).click()
      await expect(screen.getByRole('button', 'supabase_admin', { exact: false })).toBeVisible()
      await expect(screen.getByRole('button', 'authenticator', { exact: false })).toBeVisible()

      // filter by querying
      await screen.getByRole('textbox', 'Search for a role', { exact: false }).fill('supabase')
      await expect(screen.getByRole('button', 'supabase_admin', { exact: false })).toBeVisible()
      await expect(screen.getByRole('button', 'authenticator', { exact: false })).not.toBeVisible()
    })

    test('CRUD operations works as expected', async ({ screen, context, ref }) => {
      const databaseRoleName = 'pw_database_role'
      const databaseRolesWait = createApiResponseWaiter(
        context,
        'pg-meta',
        ref,
        'query?key=database-roles'
      )
      await screen.navigate(`/project/${ref}/database/roles`)

      // Wait for database roles to be populated
      await databaseRolesWait

      // delete role if exists
      const exists =
        (await screen.getByRole('button', databaseRoleName, { exact: false }).count()) > 0
      if (exists) {
        await screen.getByRole('button', `${databaseRoleName} actions`, { exact: false }).click()
        await screen.getByRole('menuitem', 'Delete', { exact: false }).click()
        await screen.getByRole('button', 'Submit', { exact: false }).click()
        await expect(
          screen.getByText(`Successfully deleted role`, { exact: false }),
          'Delete confirmation toast should be visible'
        ).toBeVisible({ timeout: 50000 })
      }

      // create new role
      await screen.getByRole('button', 'Add role', { exact: false }).click()
      await screen.getByRole('textbox', 'Name', { exact: false }).fill(databaseRoleName)
      await screen.getByRole('switch').nth(0).click()
      await screen.getByRole('switch').nth(1).click()
      await screen.getByRole('switch').nth(2).click()

      // the password field only shows once login is enabled
      await expect(screen.getByLabel('Password')).toBeVisible()
      // e2e never reads a password field through a locator, so read only its length from the page
      const passwordLength = () =>
        screen.evaluate(
          () => document.querySelector<HTMLInputElement>('input[name="password"]')!.value.length
        )
      expect(await passwordLength()).toBe(0)
      await screen.getByRole('button', 'Generate a password', { exact: false }).click()
      await expect
        .poll(passwordLength, { message: 'Generated password should fill the field' })
        .toBeGreaterThan(0)
      await expect(screen.getByText('Password generated', { exact: false })).toBeAttached()

      await screen.getByRole('button', 'Save', { exact: false }).click()
      await expect(
        screen.getByText(`Successfully created new role: ${databaseRoleName}`, { exact: false }),
        'Create confirmation toast should be visible'
      ).toBeVisible({ timeout: 50000 })

      // delete a role
      await screen.getByRole('button', `${databaseRoleName} actions`, { exact: false }).click()
      await screen.getByRole('menuitem', 'Delete', { exact: false }).click()
      const roleDeleteWait = createApiResponseWaiter(
        context,
        'pg-meta',
        ref,
        'query?key=roles-delete'
      )
      await screen.getByRole('button', 'Submit', { exact: false }).click()
      await roleDeleteWait
      await expect(
        screen.getByText(`Successfully deleted role`, { exact: false }),
        'Delete confirmation toast should be visible'
      ).toBeVisible({ timeout: 50000 })
    })
  })
})

test.describe('Database Extensions', { serial: true }, () => {
  const EXTENSION_NAME = 'pgtap'

  test('can enable an extension', async ({ screen, context, ref }) => {
    await query(`DROP EXTENSION IF EXISTS ${EXTENSION_NAME} CASCADE;`)

    const extensionsWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=database-extensions'
    )
    await screen.navigate(`/project/${ref}/database/extensions`)
    await extensionsWait

    await screen.getByPlaceholder('Search for an extension', { exact: false }).fill(EXTENSION_NAME)

    const row = screen.getByRole('row').filter({ hasText: EXTENSION_NAME }).first()
    await expect(row, 'Extension row should be visible').toBeVisible()

    await row.getByRole('switch').click()

    const dialog = screen.getByRole('dialog')
    await expect(dialog, 'Enable extension dialog should be visible').toBeVisible()
    await expect(
      dialog.getByRole('heading', `Enable ${EXTENSION_NAME}`),
      'Dialog title should match extension name'
    ).toBeVisible()
    await expect(
      dialog.getByTestId('enable-extension-schema'),
      'Dialog should show the extension will be installed in the extensions schema'
    ).toHaveText('extensions')

    const enableWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=extension-create'
    )
    const refetchWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=database-extensions'
    )
    await dialog.getByRole('button', 'Enable').click()
    await enableWait
    await refetchWait

    await expect(
      screen.getByText(`Extension "${EXTENSION_NAME}" is now enabled`, { exact: false }),
      'Success toast should appear after enabling extension'
    ).toBeVisible({ timeout: 15000 })

    await expect(
      row.getByRole('switch'),
      'Extension switch should be checked after enabling'
    ).toBeChecked()
  })

  test('can disable an extension', async ({ screen, context, ref }) => {
    const extensionsWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=database-extensions'
    )
    await screen.navigate(`/project/${ref}/database/extensions`)
    await extensionsWait

    await screen.getByPlaceholder('Search for an extension', { exact: false }).fill(EXTENSION_NAME)

    const row = screen.getByRole('row').filter({ hasText: EXTENSION_NAME }).first()
    await expect(row, 'Extension row should be visible').toBeVisible()

    await row.getByRole('switch').click()

    const dialog = screen.getByRole('dialog')
    await expect(dialog, 'Disable confirmation dialog should be visible').toBeVisible()
    await expect(
      dialog.getByText('Confirm to disable extension', { exact: false }),
      'Dialog title should be correct'
    ).toBeVisible()

    const disableWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      `query?key=extension-delete-${EXTENSION_NAME}`
    )
    const refetchWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=database-extensions'
    )
    await screen.getByRole('button', 'Disable', { exact: false }).click()
    await disableWait
    await refetchWait

    await expect(
      screen.getByText(`${EXTENSION_NAME} is off.`, { exact: false }),
      'Success toast should appear after disabling extension'
    ).toBeVisible({ timeout: 15000 })

    await expect(
      row.getByRole('switch'),
      'Extension switch should be unchecked after disabling'
    ).not.toBeChecked()
  })

  test('shows the fixed default schema for extensions that require one', async ({
    screen,
    context,
    ref,
  }) => {
    const FIXED_SCHEMA_EXTENSION = 'pgmq'
    const FIXED_SCHEMA = 'pgmq'

    await query(`DROP EXTENSION IF EXISTS ${FIXED_SCHEMA_EXTENSION} CASCADE;`)

    const extensionsWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=database-extensions'
    )
    await screen.navigate(`/project/${ref}/database/extensions`)
    await extensionsWait

    await screen
      .getByPlaceholder('Search for an extension', { exact: false })
      .fill(FIXED_SCHEMA_EXTENSION)

    const row = screen.getByRole('row').filter({ hasText: FIXED_SCHEMA_EXTENSION }).first()
    await expect(row, 'Extension row should be visible').toBeVisible()
    await row.getByRole('switch').click()

    const dialog = screen.getByRole('dialog')
    await expect(dialog, 'Enable extension dialog should be visible').toBeVisible()

    // Schema selector (combobox) should NOT be present
    await expect(
      dialog.getByRole('combobox'),
      'Schema selector should not be present'
    ).not.toBeVisible()

    // The fixed schema should be shown as the schema the extension will be installed in
    await expect(
      dialog.getByTestId('enable-extension-schema'),
      'Dialog should display the required schema name'
    ).toHaveText(FIXED_SCHEMA)

    // Cancel without enabling
    await dialog.getByRole('button', 'Cancel', { exact: false }).click()
    await expect(dialog, 'Dialog should be closed after canceling').not.toBeVisible()
  })
})

test.describe('Database Enumerated Types', () => {
  test('actions works as expected', async ({ screen, ref }) => {
    // Wait for database enumerated types to be populated
    // await waitForApiResponse(page, 'pg-meta', ref, 'query?key=schemas')
    await screen.navigate(`/project/${ref}/database/types?schema=public`, {
      waitUntil: 'networkidle',
    })

    // create new type button exists in public schema
    await expect(screen.getByRole('button', 'Create type', { exact: false })).toBeVisible()

    // filter by schema
    await screen.getByTestId('schema-selector').click()
    await screen.getByPlaceholder('Find schema...', { exact: false }).fill('auth')
    await screen.getByRole('option', 'auth', { exact: false }).click()

    await expect(screen.getByText('factor_type', { exact: false })).toBeVisible()
    await expect(screen.getByText('code_challenge_method', { exact: false })).toBeVisible()
    // create new type button does not exist in other schemas
    await expect(screen.getByRole('button', 'Create type', { exact: false })).not.toBeVisible()

    // filter by querying
    await screen.getByRole('textbox', 'Search for a type', { exact: false }).fill('code')
    await expect(screen.getByText('factor_type', { exact: false })).not.toBeVisible()
    await expect(screen.getByText('code_challenge_method', { exact: false })).toBeVisible()
  })

  test('CRUD operations works as expected', async ({ screen, context, ref }) => {
    const databaseEnumName = 'pw_database_enum'
    const databaseEnumValue1Name = 'pw_database_value1'
    const databaseEnumValue2Name = 'pw_database_value2'
    const databaseEnumValue3Name = 'pw_database_value3'
    const quotedEnumName = 'pw_database_enum_"quoted"'
    const updatedQuotedEnumName = 'pw_database_enum_"updated"'
    const quotedEnumValue1Name = 'pw_database_value_"double"'
    const quotedEnumValue2Name = `pw_database_value's_apostrophe`
    const quotedEnumValue3Name = `pw_database_value_"combo"'s`
    const quotedEnumTypes = [quotedEnumName, updatedQuotedEnumName].map(
      (name) => `public."${name.replaceAll('"', '""')}"`
    )

    await using _ = await withSetupCleanup(
      async () => {
        for (const typeName of quotedEnumTypes) {
          await query(`drop type if exists ${typeName};`)
        }
      },
      async () => {
        for (const typeName of quotedEnumTypes) {
          await query(`drop type if exists ${typeName};`)
        }
      }
    )

    await screen.navigate(`/project/${ref}/database/types?schema=public`, {
      waitUntil: 'networkidle',
    })

    // if enum exists, delete it.
    if ((await screen.getByRole('cell', databaseEnumName).count()) > 0) {
      await screen
        .getByRole('row', `public ${databaseEnumName}`, { exact: false })
        .getByRole('button')
        .click()
      await screen.getByRole('menuitem', 'Delete type', { exact: false }).click()
      await screen.getByRole('heading', 'Confirm to delete enumerated', { exact: false }).click()
      await screen.getByRole('button', 'Confirm delete', { exact: false }).click()
      await expect(
        screen.getByText(`Successfully deleted type "${databaseEnumName}"`, { exact: false })
      ).toBeVisible()
    }

    // create a new enum
    await screen.getByRole('button', 'Create type', { exact: false }).click()
    await screen.getByRole('textbox', 'Name', { exact: false }).fill(databaseEnumName)
    await screen.getByRole('button', 'Create type', { exact: false }).click()
    await screen.locator('input[name="values.0.value"]').fill(databaseEnumValue1Name)
    await screen.getByRole('button', 'Add value', { exact: false }).click()
    await screen.locator('input[name="values.1.value"]').fill(databaseEnumValue2Name)
    const enumCreateWait = createApiResponseWaiter(context, 'pg-meta', ref, 'query?key=types')
    await screen.getByRole('button', 'Create type', { exact: false }).click()

    // Wait for enum response to be completed and validate it
    await enumCreateWait
    const enumRow = screen.getByRole('row', `${databaseEnumName}`, { exact: false })
    await expect(enumRow).toContainText(databaseEnumName)
    await expect(enumRow).toContainText(`${databaseEnumValue1Name}, ${databaseEnumValue2Name}`)

    // update enum
    await enumRow.getByRole('button').click()
    await screen.getByRole('menuitem', 'Edit type', { exact: false }).click()
    await screen.getByRole('button', 'Add value', { exact: false }).click()
    await screen.locator('input[name="values.2.updatedValue"]').fill(databaseEnumValue3Name)
    await screen.getByRole('button', 'Update type', { exact: false }).click()
    const updatedEnumRow = screen.getByRole('row', `${databaseEnumName}`, { exact: false })
    await expect(updatedEnumRow).toContainText(
      `${databaseEnumValue1Name}, ${databaseEnumValue2Name}, ${databaseEnumValue3Name}`
    )

    // delete enum
    await updatedEnumRow.getByRole('button').click()
    await screen.getByRole('menuitem', 'Delete type', { exact: false }).click()
    await screen.getByRole('heading', 'Confirm to delete enumerated', { exact: false }).click()
    await screen.getByRole('button', 'Confirm delete', { exact: false }).click()
    await expect(
      screen.getByText(`Successfully deleted type "${databaseEnumName}"`, { exact: false })
    ).toBeVisible({
      timeout: 50000,
    })

    await screen.getByRole('button', 'Create type', { exact: false }).click()
    await screen.getByRole('textbox', 'Name', { exact: false }).fill(quotedEnumName)
    await screen.locator('input[name="values.0.value"]').fill(quotedEnumValue1Name)
    await screen.getByRole('button', 'Add value', { exact: false }).click()
    await screen.locator('input[name="values.1.value"]').fill(quotedEnumValue2Name)
    const quotedEnumCreateWait = createApiResponseWaiter(context, 'pg-meta', ref, 'query?key=types')
    await screen.getByRole('button', 'Create type', { exact: false }).click()

    await quotedEnumCreateWait
    const quotedEnumRow = screen.getByRole('row', `${quotedEnumName}`, { exact: false })
    await expect(quotedEnumRow).toContainText(quotedEnumName)
    await expect(quotedEnumRow).toContainText(`${quotedEnumValue1Name}, ${quotedEnumValue2Name}`)

    await quotedEnumRow.getByRole('button').click()
    await screen.getByRole('menuitem', 'Edit type', { exact: false }).click()
    await screen.getByRole('textbox', 'Name', { exact: false }).fill(updatedQuotedEnumName)
    await screen.getByRole('button', 'Add value', { exact: false }).click()
    await screen.locator('input[name="values.2.updatedValue"]').fill(quotedEnumValue3Name)
    await screen.getByRole('button', 'Update type', { exact: false }).click()
    const updatedQuotedEnumRow = screen.getByRole('row', `${updatedQuotedEnumName}`, {
      exact: false,
    })
    await expect(updatedQuotedEnumRow).toContainText(updatedQuotedEnumName)
    await expect(updatedQuotedEnumRow).toContainText(
      `${quotedEnumValue1Name}, ${quotedEnumValue2Name}, ${quotedEnumValue3Name}`
    )

    await updatedQuotedEnumRow.getByRole('button').click()
    await screen.getByRole('menuitem', 'Delete type', { exact: false }).click()
    await screen.getByRole('heading', 'Confirm to delete enumerated', { exact: false }).click()
    await screen.getByRole('button', 'Confirm delete', { exact: false }).click()
    await expect(
      screen.getByText(`Successfully deleted type "${updatedQuotedEnumName}"`, { exact: false })
    ).toBeVisible({
      timeout: 50000,
    })
  })
})

test.describe('Database Functions', () => {
  test('actions works as expected', async ({ screen, ref }) => {
    // Wait for database functions to be populated
    await screen.navigate(`/project/${ref}/database/functions?schema=public`, {
      waitUntil: 'networkidle',
    })

    // create a new function button exists in public schema
    const newFunctionButton = screen.getByRole('button', 'New function', { exact: false }).first()
    await expect(newFunctionButton).toBeVisible()

    // change schema -> auth
    await screen.getByTestId('schema-selector').click()
    await screen.getByPlaceholder('Find schema...', { exact: false }).fill('auth')
    await screen.getByRole('option', 'auth', { exact: false }).click()
    await expect(screen.getByText('email', { exact: false })).toBeVisible()
    await expect(screen.getByText('jwt', { exact: false })).toBeVisible()
    // create a new function button does not exist in other schemas
    await expect(screen.getByRole('button', 'New function', { exact: false })).not.toBeVisible()

    // filter by querying
    await screen.getByRole('textbox', 'Search for a function', { exact: false }).fill('email')
    await expect(screen.getByText('email', { exact: false })).toBeVisible()
    await expect(screen.getByText('jwt', { exact: false })).not.toBeVisible()
  })

  test('CRUD operations works as expected', async ({ screen, context, ref }) => {
    const databaseFunctionName = 'pw_database_function'
    const databaseFunctionNameUpdated = 'pw_database_function_updated'

    await using _ = await withSetupCleanup(
      async () => {
        // Nothing
      },
      async () => {
        await query(`drop function if exists ${databaseFunctionName}`)
        await query(`drop function if exists ${databaseFunctionNameUpdated}`)
      }
    )

    // Wait for database functions to be populated
    await screen.navigate(`/project/${ref}/database/functions?schema=public`, {
      waitUntil: 'networkidle',
    })

    // create new function
    await screen.getByRole('button', 'New function', { exact: false }).first().click()
    await screen
      .getByRole('textbox', 'Name of function', { exact: false })
      .fill(databaseFunctionName)
    const editor = screen.locator('.view-lines')
    await editor.click()
    await screen.keyboard.type(`BEGIN\nEND;`)
    await expect(screen.locator('.view-lines')).toHaveText(`BEGIN END;`)
    const functionCreateWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=functions-create'
    )
    const functionCreateRefreshWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=database-functions'
    )
    await screen.getByRole('button', 'Create function', { exact: false }).click()

    // validate function creation
    await functionCreateWait
    await functionCreateRefreshWait
    await expect(
      screen.getByText(`Successfully created function`, { exact: false }),
      'Trigger creation confirmation toast should be visible'
    ).toBeVisible({
      timeout: 50000,
    })
    const functionRow = screen.getByRole('row', databaseFunctionName, { exact: false })
    await expect(functionRow).toContainText(databaseFunctionName)

    // update function
    await functionRow.getByRole('button', /actions$/i).click()
    await screen.getByRole('menuitem', 'Edit function').click()
    await screen
      .getByRole('textbox', 'Name of function', { exact: false })
      .fill(databaseFunctionNameUpdated)
    const functionUpdateWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=functions-update'
    )
    await screen.getByRole('button', 'Save function', { exact: false }).click()

    // validate function update
    await functionUpdateWait
    await expect(
      screen.getByText(`Successfully updated function ${databaseFunctionNameUpdated}`, {
        exact: false,
      }),
      'Function updated confirmation toast should be visible'
    ).toBeVisible({
      timeout: 50000,
    })
    const updatedFunctionRow = screen.getByRole('row', databaseFunctionNameUpdated, {
      exact: false,
    })
    await expect(updatedFunctionRow).toContainText(databaseFunctionNameUpdated)

    // delete function
    await updatedFunctionRow.getByRole('button', /actions$/i).click()
    await screen.getByRole('menuitem', 'Delete function', { exact: false }).click()
    await screen
      .getByPlaceholder('Type in name of function', { exact: false })
      .fill(databaseFunctionNameUpdated)
    const functionDeleteWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=functions-delete'
    )
    await screen
      .getByRole('button', `Delete function ${databaseFunctionNameUpdated}`, { exact: false })
      .click()
    await functionDeleteWait
    await expect(
      screen.getByText(`Successfully removed function ${databaseFunctionNameUpdated}`, {
        exact: false,
      }),
      'Delete confirmation toast should be visible'
    ).toBeVisible({
      timeout: 50000,
    })
  })
})
