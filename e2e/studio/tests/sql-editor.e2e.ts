import { setTimeout } from 'node:timers/promises'
import fs from 'fs'
import { expect } from 'e2e'
import type { WebContext, WebRoute } from '@e2e-dev/web'
import type { Web } from './support/test.ts'

import { env } from '../env.config.js'
import { expectClipboardValue } from './support/clipboard.ts'
import { dropTable, query } from '../utils/db/index.js'
import { isCLI } from '../utils/is-cli.js'
import { uniqueId, test } from './support/test.ts'
import { waitForApiResponseWithTimeout } from './support/wait-for-response-with-timeout.ts'
import { waitForApiResponse } from './support/wait-for-response.ts'
import { recordRequests } from './support/record-requests.ts'

const pasteText = async (context: WebContext, text: string) => {
  await context.screen.evaluate(
    (text) => navigator.clipboard.writeText(text).then(() => null),
    text
  )
  await context.screen.keyboard.press('ControlOrMeta+KeyV')
}

const sqlSnippetName = 'pw_sql_snippet'
const sqlSnippetNameDuplicate = 'pw_sql_snippet (Duplicate)'
const sqlSnippetNameFolder = 'pw_sql_snippet_folder'
const sqlSnippetNameFavorite = 'pw_sql_snippet_favorite'
const sqlSnippetNameShare = 'pw_sql_snippet_share'
const sqlFolderName = 'pw_sql_folder'
const sqlFolderNameUpdated = 'pw_sql_folder_updated'
const newSqlSnippetName = 'Untitled query'

/**
 * Due to how sql editor is created, it's very annoying to test SQL editor in staging, I've created various workarounds to help mitigate flaky tests as much as possible.
 *
 * List of problems:
 * 1. The connection string loading is very intermitten which leads to results not showing on the results tab. Sometimes it loads and sometimes it doesn't.
 *    > I've created a workaround by waiting for the api call which loads the connection string, and also ignore the error if the API call after 3 seconds. (Assuming that the connection string is already loaded)
 * 2. The only way to access actions in the sidebar, is by right clicking unlike the table editor. This might cause issues as keyboard and mouse click actions are not consistent enough.
 *    > The best way to mitigate this, is clear all SQL snippets before and after each tests.
 * 3. There would random have these errors "Sorry, An unexpected errors has occurred." when sharing sql snippet.
 *    > Have not figured out why this is happening. My guess is that when we click too fast things are not loaded properly and it's causing errors.
 *    > Full error: Cannot read properties of undefined (reading 'type')
 *
 */

const deleteSqlSnippet = async ({ screen, context }: Web, ref: string, sqlSnippetName: string) => {
  const privateSnippet = screen.getByLabel('private-snippets', { exact: false })
  await privateSnippet.getByText(sqlSnippetName, { exact: false }).last().secondaryTap()
  await screen.getByRole('menuitem', 'Delete query', { exact: false }).click()
  await expect(
    screen.getByRole('heading', 'Confirm to delete query', { exact: false })
  ).toBeVisible()
  await screen.getByRole('button', 'Delete 1 query', { exact: false }).click()
  await waitForApiResponse(context, 'projects', ref, 'content', { method: 'DELETE' })
  await setTimeout(500)
}

const deleteFolder = async ({ screen, context }: Web, ref: string, folderName: string) => {
  await screen.getByText(folderName).secondaryTap()
  await screen.getByRole('menuitem', 'Delete folder', { exact: false }).click()
  await screen.getByRole('button', 'Delete folder', { exact: false }).click()
  await waitForApiResponse(context, 'projects', ref, 'content/folders', {
    method: 'DELETE',
  })
}

test.describe(
  'SQL Editor',
  {
    skip:
      env.IS_PLATFORM &&
      'This test does not work in hosted environments. Self hosted mode is supported.',
  },
  () => {
    test.beforeEach(async ({ screen, context, ref }) => {
      test.setTimeout(60000)

      // Reloading to discard an unsaved snippet opens a beforeunload dialog
      await context.onDialog('accept')

      // intercept AI title generation to prevent flaky tests
      await context.route('**/dashboard/api/ai/sql/title-v2', async (route) => {
        await route.abort()
      })

      await screen.navigate(`/project/${ref}/sql/new?skip=true`)
      // this is required to load the connection string
      if (!isCLI()) {
        await waitForApiResponseWithTimeout(
          context,
          (response) => response.url.includes('profile/permissions'),
          3000
        )
        await waitForApiResponseWithTimeout(
          context,
          (response) => response.url.includes('profile'),
          3000
        )
      }
    })

    test.afterEach(async ({ screen, context, ref }) => {
      if ((await screen.getByLabel('private-snippets', { exact: false }).count()) === 0) {
        return
      }

      if (isCLI()) {
        //  In self-hosted environments, we don't have access to the supabase platform, reloading would clear/reset all the sql snippets.
        await screen.reload()
        return
      }

      // remove sql snippets for "Untitled query" and "pw_sql_snippet"
      const privateSnippet = screen.getByLabel('private-snippets', { exact: false })
      let privateSnippetText = await privateSnippet.textContent()
      while (privateSnippetText?.includes(newSqlSnippetName)) {
        await deleteSqlSnippet({ screen, context }, ref, newSqlSnippetName)
        privateSnippetText =
          (await screen.getByLabel('private-snippets', { exact: false }).count()) > 0
            ? await privateSnippet.textContent()
            : ''
      }

      while (privateSnippetText?.includes(sqlSnippetName)) {
        await deleteSqlSnippet({ screen, context }, ref, sqlSnippetName)
        privateSnippetText =
          (await screen.getByLabel('private-snippets', { exact: false }).count()) > 0
            ? await privateSnippet.textContent()
            : ''
      }
    })

    test('should check if SQL editor is working as expected', async ({ screen, context, ref }) => {
      await expect(screen.getByText('Loading...', { exact: false })).not.toBeVisible()
      await screen.locator('.view-lines').click()
      await screen.keyboard.press('ControlOrMeta+KeyA')
      await screen.keyboard.type(`select 'hello world';`)

      const sqlMutationPromise = waitForApiResponse(context, 'pg-meta', ref, 'query?key=', {
        method: 'POST',
      })
      await screen.getByTestId('sql-run-button').click()
      await sqlMutationPromise

      // verify the result
      await expect(screen.getByRole('gridcell', 'hello world', { exact: false })).toBeVisible()

      // SQL written in the editor should not be the previous query.
      await screen.locator('.view-lines').click()
      await screen.keyboard.press('ControlOrMeta+KeyA')
      await screen.keyboard.type(`select length('hello');`)

      const secondSqlMutationPromise = waitForApiResponse(context, 'pg-meta', ref, 'query?key=', {
        method: 'POST',
      })
      await screen.getByTestId('sql-run-button').click()
      await secondSqlMutationPromise

      // verify the result is updated.
      await expect(screen.getByRole('gridcell', '5', { exact: false })).toBeVisible()

      await expect(screen.getByText('Loading...', { exact: false })).not.toBeVisible()
      await screen.locator('.view-lines').click()
      await screen.keyboard.press('ControlOrMeta+KeyA')
      await screen.keyboard.type(`delete table 'test';`)
      await screen.getByTestId('sql-run-button').click()

      // verify warning modal is visible
      await expect(
        screen.getByRole('heading', 'Potential issue detected', { exact: false })
      ).toBeVisible()
      await expect(
        screen.getByText('This query includes destructive operations', { exact: false })
      ).toBeVisible()
      await screen.getByRole('button', 'Cancel', { exact: false }).click()

      // clear SQL snippet
      if (!isCLI()) {
        await deleteSqlSnippet({ screen, context }, ref, newSqlSnippetName)
      } else {
        await screen.reload()
      }
    })

    test('keeps inline editor results when opened in the SQL editor', async ({
      screen,
      context,
      ref,
    }) => {
      await screen.navigate(`/project/${ref}`)
      await screen.locator('#editor-trigger').click()
      await screen.locator('.view-lines').click()
      await screen.keyboard.press('ControlOrMeta+KeyA')
      await screen.keyboard.type(`select 'kept on expand';`)
      await screen.getByTestId('sql-run-button').click()
      await expect(screen.getByRole('gridcell', 'kept on expand', { exact: false })).toBeVisible()

      const expandButton = screen.getByRole('button', 'Open in SQL editor', { exact: false })
      await expandButton.click()
      await expect(expandButton, 'Inline editor should close after expanding').not.toBeVisible()
      await expect(
        screen.getByRole('gridcell', 'kept on expand', { exact: false }),
        'Inline editor results should carry over without running the query again'
      ).toBeVisible()

      // clear SQL snippet
      if (!isCLI()) {
        await deleteSqlSnippet({ screen, context }, ref, newSqlSnippetName)
      } else {
        await screen.reload()
      }
    })

    test('should block execution for alter database connection limit 0', async ({
      screen,
      context,
      ref,
    }) => {
      await expect(screen.getByText('Loading...', { exact: false })).not.toBeVisible()
      await screen.locator('.view-lines').click()
      await screen.keyboard.press('ControlOrMeta+KeyA')
      await screen.keyboard.type(`alter database postgres connection limit 0;`)

      // Track whether the SQL editor dispatches this specific query to pg-meta
      const dispatched = await recordRequests(
        context,
        '**/query?key=*',
        (request) => request.method === 'POST' && !!request.postData?.includes('connection limit 0')
      )

      await screen.getByTestId('sql-run-button').click()

      // verify warning modal blocks execution
      await expect(
        screen.getByRole('heading', 'Potential issue detected', { exact: false })
      ).toBeVisible()
      await expect(
        screen.getByText('This query may prevent new database connections', { exact: false })
      ).toBeVisible()
      expect(dispatched).toHaveLength(0)

      // cancel should dismiss without executing
      await screen.getByRole('button', 'Cancel', { exact: false }).click()
      expect(dispatched).toHaveLength(0)

      // clear SQL snippet
      if (!isCLI()) {
        await deleteSqlSnippet({ screen, context }, ref, newSqlSnippetName)
      } else {
        await screen.reload()
      }
    })

    test('should block execution for alter database allow_connections false', async ({
      screen,
      context,
      ref,
    }) => {
      await expect(screen.getByText('Loading...', { exact: false })).not.toBeVisible()
      await screen.locator('.view-lines').click()
      await screen.keyboard.press('ControlOrMeta+KeyA')
      await screen.keyboard.type(`ALTER DATABASE postgres ALLOW_CONNECTIONS false;`)

      // Track whether the SQL editor dispatches this specific query to pg-meta
      const dispatched = await recordRequests(
        context,
        '**/query?key=*',
        (request) =>
          request.method === 'POST' && !!request.postData?.includes('ALLOW_CONNECTIONS false')
      )

      await screen.getByTestId('sql-run-button').click()

      // verify warning modal blocks execution
      await expect(
        screen.getByRole('heading', 'Potential issue detected', { exact: false })
      ).toBeVisible()
      await expect(
        screen.getByText('This query may prevent new database connections', { exact: false })
      ).toBeVisible()
      expect(dispatched).toHaveLength(0)

      // cancel should dismiss without executing
      await screen.getByRole('button', 'Cancel', { exact: false }).click()
      expect(dispatched).toHaveLength(0)

      // clear SQL snippet
      if (!isCLI()) {
        await deleteSqlSnippet({ screen, context }, ref, newSqlSnippetName)
      } else {
        await screen.reload()
      }
    })

    test('should block execution for update without where clause', async ({
      screen,
      context,
      ref,
    }) => {
      await expect(screen.getByText('Loading...', { exact: false })).not.toBeVisible()
      await screen.locator('.view-lines').click()
      await screen.keyboard.press('ControlOrMeta+KeyA')
      await screen.keyboard.type(`update countries set name = 'test';`)

      // Track whether the SQL editor dispatches this specific query to pg-meta
      const dispatched = await recordRequests(
        context,
        '**/query?key=*',
        (request) => request.method === 'POST' && !!request.postData?.includes("set name = 'test'")
      )

      await screen.getByTestId('sql-run-button').click()

      // verify warning modal blocks execution
      await expect(
        screen.getByRole('heading', 'Potential issue detected', { exact: false })
      ).toBeVisible()
      await expect(
        screen.getByText(/This query runs an UPDATE without a WHERE clause/)
      ).toBeVisible()
      expect(dispatched).toHaveLength(0)

      // cancel should dismiss without executing
      await screen.getByRole('button', 'Cancel', { exact: false }).click()
      expect(dispatched).toHaveLength(0)

      // clear SQL snippet
      if (!isCLI()) {
        await deleteSqlSnippet({ screen, context }, ref, newSqlSnippetName)
      } else {
        await screen.reload()
      }
    })

    test('warns on CREATE TABLE without RLS and "Run and enable RLS" enables it', async ({
      screen,
      context,
      ref,
    }) => {
      // Suffix with parallel worker index so parallel workers don't collide
      // on the same table name — when they do, one worker's `dropTable`
      // races another's "Run and enable RLS" and the post-action query
      // sometimes finds the table missing.
      const tableName = `pw_rls_smoke_test_${uniqueId()}`

      // Drop any leftover table from a previous failed run, and ensure cleanup
      // after the test regardless of pass/fail.
      await dropTable(tableName)

      try {
        await expect(screen.getByText('Loading...', { exact: false })).not.toBeVisible()
        await screen.locator('.view-lines').click()
        await screen.keyboard.press('ControlOrMeta+KeyA')
        await screen.keyboard.type(`create table ${tableName} (id int8 primary key);`)

        await screen.getByTestId('sql-run-button').click()

        // Modal appears with the RLS warning
        await expect(
          screen.getByRole('heading', 'Potential issue detected', { exact: false }),
          'Warning modal should appear when CREATE TABLE has no RLS'
        ).toBeVisible()
        await expect(
          screen.getByText('This query creates a table without enabling Row Level Security', {
            exact: false,
          }),
          'Modal should mention Row Level Security'
        ).toBeVisible()

        // Click "Run and enable RLS" — query runs with appended ALTER
        const sqlMutationPromise = waitForApiResponse(context, 'pg-meta', ref, 'query?key=', {
          method: 'POST',
        })
        await screen.getByRole('button', 'Run and enable RLS', { exact: false }).click()
        await sqlMutationPromise

        // Verify the table was created with RLS enabled
        const rows = await query<{ relrowsecurity: boolean }>(
          `select c.relrowsecurity
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relname = $1`,
          [tableName]
        )
        expect(rows[0]?.relrowsecurity, 'Table should exist and have RLS enabled').toBe(true)
      } finally {
        await dropTable(tableName)

        // clear SQL snippet
        if (!isCLI()) {
          await deleteSqlSnippet({ screen, context }, ref, newSqlSnippetName)
        } else {
          await screen.reload()
        }
      }
    })

    test('does not warn on CREATE FUNCTION with plpgsql SELECT..INTO variable assignment', async ({
      screen,
      context,
      ref,
    }) => {
      // Regression for the parser false-positive where `select ... into var`
      // inside a $$...$$ plpgsql body was mistaken for SELECT..INTO creating
      // a new table, firing the CREATE-TABLE-without-RLS warning modal.
      const fnName = 'pw_rls_regression_fn'

      // Clean up any leftover function from a previous run
      await query(`drop function if exists public.${fnName}()`)

      try {
        await expect(screen.getByText('Loading...', { exact: false })).not.toBeVisible()
        await screen.locator('.view-lines').click()
        await screen.keyboard.press('ControlOrMeta+KeyA')
        await screen.keyboard.type(
          `create or replace function ${fnName}() returns jsonb language plpgsql as $$ declare ret jsonb; begin select jsonb_build_object('ok', true) into ret; return ret; end; $$;`
        )

        const sqlMutationPromise = waitForApiResponse(context, 'pg-meta', ref, 'query?key=', {
          method: 'POST',
        })
        await screen.getByTestId('sql-run-button').click()
        await sqlMutationPromise

        // If the warning modal had fired, the query would have been blocked and
        // the waiter above would have timed out. Belt-and-braces check that the
        // modal is not visible.
        await expect(
          screen.getByRole('heading', /Potential issues? detected/),
          'RLS warning should not fire on CREATE FUNCTION with plpgsql SELECT..INTO'
        ).not.toBeVisible()

        // Confirm the function was actually created
        const rows = await query<{ exists: boolean }>(
          `select exists (
           select 1 from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = $1
         ) as exists`,
          [fnName]
        )
        expect(rows[0]?.exists, 'Function should have been created').toBe(true)
      } finally {
        await query(`drop function if exists public.${fnName}()`)

        // clear SQL snippet
        if (!isCLI()) {
          await deleteSqlSnippet({ screen, context }, ref, newSqlSnippetName)
        } else {
          await screen.reload()
        }
      }
    })

    test('destructive query warning modal: confirm re-runs the forced query', async ({
      screen,
      context,
      ref,
    }) => {
      await expect(screen.getByText('Loading...', { exact: false })).not.toBeVisible()
      await screen.locator('.view-lines').click()
      await screen.keyboard.press('ControlOrMeta+KeyA')
      await screen.keyboard.type(`drop table pw_sql_editor_confirm_dne_e2e;`)

      // Track whether the SQL editor dispatches this specific query to pg-meta
      const dispatched = await recordRequests(
        context,
        '**/query?key=*',
        (request) =>
          request.method === 'POST' &&
          !!request.postData?.includes('drop table pw_sql_editor_confirm_dne_e2e')
      )

      await screen.getByTestId('sql-run-button').click()

      // Destructive query -> confirmation modal, and no query is sent yet.
      await expect(
        screen.getByRole('heading', 'Potential issue detected', { exact: false })
      ).toBeVisible()
      expect(dispatched).toHaveLength(0)

      // Confirming forces the (same) destructive query to actually run.
      const sqlMutationPromise = waitForApiResponse(context, 'pg-meta', ref, 'query?key=', {
        method: 'POST',
      })
      await screen.getByRole('button', 'Run query', { exact: false }).click()
      await sqlMutationPromise
      expect(dispatched).not.toHaveLength(0)

      // clear SQL snippet
      if (!isCLI()) {
        await deleteSqlSnippet({ screen, context }, ref, newSqlSnippetName)
      } else {
        await screen.reload()
      }
    })

    test('highlights the erroring line when running the whole editor or a selection', async ({
      screen,
      context,
      ref,
    }) => {
      // Stub the failing query with the message-only error the hosted platform returns, with `LINE`
      // derived from the SQL the editor actually sent, as Postgres does, so a selection reports a
      // relative line.
      const typoQuery = 'selec 3;'
      const sentQueries: string[] = []
      const handleQuery = async (route: WebRoute) => {
        const sent: string | undefined = JSON.parse(route.request.postData ?? '{}').query
        if (!sent?.includes(typoQuery) || sent.trim().toLowerCase().startsWith('explain')) {
          return route.continue()
        }
        sentQueries.push(sent)
        const line = sent.split('\n').findIndex((l) => l.includes(typoQuery)) + 1
        await route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({
            message: `Failed to run sql query: ERROR: 42601: syntax error at or near "selec"\nLINE ${line}: ${typoQuery}`,
          }),
        })
      }
      await context.route('**/pg-meta/*/query**', handleQuery)

      try {
        await expect(screen.getByText('Loading...', { exact: false })).not.toBeVisible()
        await screen.locator('.view-lines').click()
        await screen.keyboard.press('ControlOrMeta+KeyA')
        // Pasting avoids Enter keypresses being swallowed by Monaco's suggest widget
        await pasteText(context, `select 1;\nselect 2;\n${typoQuery}\nselect 4;`)

        const highlightedLine = screen.locator('.view-line:has(.bg-warning-400)')

        const runAllPromise = waitForApiResponse(context, 'pg-meta', ref, 'query?key=', {
          method: 'POST',
        })
        await screen.getByTestId('sql-run-button').click()
        await runAllPromise
        await expect(
          highlightedLine,
          'Running the whole editor should highlight the error line'
        ).toHaveText(typoQuery)

        // The editor takes focus back a moment after a run
        await expect(screen.getByRole('textbox', 'Editor content', { exact: false })).toBeFocused()

        // Select lines 2-4; the error is now reported as LINE 2 of the selection
        await screen.keyboard.press('ControlOrMeta+Home')
        await screen.keyboard.press('ArrowDown')
        await screen.keyboard.down('Shift')
        await screen.keyboard.press('ArrowDown')
        await screen.keyboard.press('ArrowDown')
        await screen.keyboard.press('End')
        await screen.keyboard.up('Shift')

        const runSelectionPromise = waitForApiResponse(context, 'pg-meta', ref, 'query?key=', {
          method: 'POST',
        })
        await screen.getByTestId('sql-run-button').click()
        await runSelectionPromise
        expect(sentQueries, 'Both runs should reach the stubbed query').toHaveLength(2)
        expect(sentQueries[1], 'The second run should submit the selected lines').toContain(
          `select 2;\n${typoQuery}\nselect 4;`
        )
        expect(
          sentQueries[1],
          'The second run should not submit the unselected first line'
        ).not.toContain('select 1;')
        await expect(
          highlightedLine,
          'Running a selection should highlight the error line, not the line below it'
        ).toHaveText(typoQuery)
      } finally {
        await context.unroute('**/pg-meta/*/query**')
      }

      // clear SQL snippet
      if (!isCLI()) {
        await deleteSqlSnippet({ screen, context }, ref, newSqlSnippetName)
      } else {
        await screen.reload()
      }
    })

    test('debug button opens the AI Assistant with the query error pre-filled', async ({
      screen,
      context,
      ref,
    }) => {
      await expect(screen.getByText('Loading...', { exact: false })).not.toBeVisible()
      await screen.locator('.view-lines').click()
      await screen.keyboard.press('ControlOrMeta+KeyA')
      await screen.keyboard.type(`select * from pw_sql_editor_missing_table_e2e;`)

      const sqlMutationPromise = waitForApiResponse(context, 'pg-meta', ref, 'query?key=', {
        method: 'POST',
      })
      await screen.getByTestId('sql-run-button').click()
      await sqlMutationPromise

      const debugButton = screen.getByRole('button', 'Debug with Assistant', { exact: false })
      await expect(debugButton, 'Debug button should appear once the query errors').toBeVisible()
      await debugButton.click()

      await expect(
        screen.getByRole('button', 'Close Assistant', { exact: false }),
        'AI Assistant panel should open'
      ).toBeVisible()
      await expect(
        screen.getByRole('button', 'Debug SQL snippet', { exact: false }),
        'Assistant chat should be pre-named for the debug flow'
      ).toBeVisible()

      await screen.getByRole('button', 'Close Assistant', { exact: false }).click()

      // clear SQL snippet
      if (!isCLI()) {
        await deleteSqlSnippet({ screen, context }, ref, newSqlSnippetName)
      } else {
        await screen.reload()
      }
    })

    test('should not show warning modal for safe alter database statement', async ({
      screen,
      context,
      ref,
    }) => {
      await expect(screen.getByText('Loading...', { exact: false })).not.toBeVisible()
      await screen.locator('.view-lines').click()
      await screen.keyboard.press('ControlOrMeta+KeyA')
      await screen.keyboard.type(`alter database postgres set statement_timeout = 60000;`)

      const sqlMutationPromise = waitForApiResponse(context, 'pg-meta', ref, 'query?key=', {
        method: 'POST',
      })
      await screen.getByTestId('sql-run-button').click()
      await sqlMutationPromise

      // verify warning modal is NOT visible - query should execute directly
      await expect(screen.getByRole('heading', /Potential issues? detected/)).not.toBeVisible()

      // clear SQL snippet
      if (!isCLI()) {
        await deleteSqlSnippet({ screen, context }, ref, newSqlSnippetName)
      } else {
        await screen.reload()
      }
    })

    test('exporting works as expected', async ({ screen, context, ref }) => {
      await expect(screen.getByText('Loading...', { exact: false })).not.toBeVisible()
      await screen.locator('.view-lines').click()
      await screen.keyboard.press('ControlOrMeta+KeyA')
      await screen.keyboard.type(`select 'hello world';`)
      await screen.getByTestId('sql-run-button').click()

      // export as Markdown
      await screen.getByRole('button', 'Export', { exact: false }).click()
      await screen.getByRole('menuitem', 'Copy as Markdown', { exact: false }).click()
      // Make sure the dropdown has closed otherwise it would make the other assertions unstable
      await expect(
        screen.getByRole('menuitem', 'Copy as Markdown', { exact: false })
      ).not.toBeVisible()
      await expectClipboardValue({
        context,
        value: `| ?column?    |
| ----------- |
| hello world |`,
        exact: true,
      })

      // export as JSON
      await screen.getByRole('button', 'Export', { exact: false }).click()
      await screen.getByRole('menuitem', 'Copy as JSON', { exact: false }).click()
      await expect(screen.getByRole('menuitem', 'Copy as JSON', { exact: false })).not.toBeVisible()
      await expectClipboardValue({
        context,
        value: `[
  {
    "?column?": "hello world"
  }
]`,
        exact: true,
      })

      // export as CSV
      await screen.getByRole('button', 'Export', { exact: false }).click()
      const download = await context.waitForDownload(() =>
        screen.getByRole('menuitem', 'Download CSV', { exact: false }).click()
      )
      await expect(screen.getByRole('menuitem', 'Download CSV', { exact: false })).not.toBeVisible()
      expect(download.suggestedFilename).toContain('.csv')
      const downloadPath = download.path
      const csvContent = fs.readFileSync(downloadPath, 'utf-8').replace(/\r?\n/g, '\n')
      expect(csvContent).toBe(`?column?
hello world`)

      // clear SQL snippet
      if (!isCLI()) {
        await deleteSqlSnippet({ screen, context }, ref, newSqlSnippetName)
      } else {
        await screen.reload()
      }
    })

    test('shows an error toast when a snippet is too large to save', async ({
      screen,
      context,
      ref,
    }) => {
      const contentUrl = /\/platform\/projects\/[^/?]+\/content(\?|$)/
      const failUpserts = (route: WebRoute) =>
        route.request.method === 'PUT'
          ? route.fulfill({
              status: 413,
              contentType: 'application/json',
              body: JSON.stringify({ message: 'request entity too large' }),
            })
          : route.fallback()
      await context.route(contentUrl, failUpserts)

      await expect(screen.getByText('Loading...', { exact: false })).not.toBeVisible()
      await screen.locator('.view-lines').click()
      await screen.keyboard.press('ControlOrMeta+KeyA')
      await screen.keyboard.type(`select 'too large to save';`)

      await expect(
        screen.getByText(
          'This snippet is too large to save. Shorten it or split it into smaller snippets.',
          { exact: false }
        ),
        'autosave should surface the failed save'
      ).toBeVisible({ timeout: 15000 })

      // The next edit saves successfully once the API accepts it again, leaving no unsaved
      // state that would block the page reload below.
      await context.unroute(contentUrl)
      const savePromise = waitForApiResponse(context, 'projects', ref, 'content', { method: 'PUT' })
      await screen.keyboard.type(' ')
      await savePromise

      await screen.reload()
    })

    test('snippet favourite works as expected', async ({ screen, context, ref }) => {
      test.skip(isCLI(), 'This test does not work in self-hosted environments.')

      // clean up private snippets and snippets shared with the team
      await waitForApiResponseWithTimeout(
        context,
        (response) => response.url.includes('query?key=table-columns'),
        3000
      )
      const privateSnippetSection = screen.getByLabel('private-snippets', { exact: false })
      if ((await privateSnippetSection.getByText(newSqlSnippetName).count()) > 0) {
        await deleteSqlSnippet({ screen, context }, ref, newSqlSnippetName)
      }

      if ((await privateSnippetSection.getByText(sqlSnippetNameFavorite).count()) > 0) {
        await deleteSqlSnippet({ screen, context }, ref, sqlSnippetNameFavorite)
      }

      // create sql snippet
      await expect(screen.getByText('Loading...', { exact: false })).not.toBeVisible()
      await screen.locator('.view-lines').click()
      await screen.keyboard.press('ControlOrMeta+KeyA')
      await screen.keyboard.type(`select 'hello world';`)
      await screen.getByTestId('sql-run-button').click()

      // rename snippet
      await privateSnippetSection.getByText(newSqlSnippetName, { exact: false }).secondaryTap()
      await screen.getByRole('menuitem', 'Rename query').click()
      await expect(screen.getByRole('heading', 'Rename', { exact: false })).toBeVisible()
      await screen.getByRole('textbox', 'Name', { exact: false }).fill(sqlSnippetNameFavorite)
      await screen.getByRole('button', 'Rename query').click()
      await waitForApiResponse(context, 'projects', ref, 'content', { method: 'PUT' })
      await expect(privateSnippetSection.getByText(sqlSnippetNameFavorite)).toBeVisible()
      await setTimeout(2000) // wait for sql snippets cache to invalidate.

      // open up shared and favourites sections
      await screen.getByRole('button', 'Favorites', { exact: false }).click()

      // favourite snippets
      await screen.getByTestId('sql-editor-utility-actions').click()
      await screen.getByRole('menuitem', 'Add to favorites').click()
      await waitForApiResponse(context, 'projects', ref, 'content', { method: 'PUT' })
      const favouriteSnippetsSection = screen.getByLabel('favorite-snippets', { exact: false })
      await expect(favouriteSnippetsSection.getByText(sqlSnippetNameFavorite)).toBeVisible()

      // unfavorite snippets
      await screen.getByTestId('sql-editor-utility-actions').click()
      await screen.getByRole('menuitem', 'Remove from favorites', { exact: false }).click()
      await waitForApiResponse(context, 'projects', ref, 'content', { method: 'PUT' })
      await expect(favouriteSnippetsSection.getByText(sqlSnippetNameFavorite)).not.toBeVisible()

      // clear SQL snippet
      if (!isCLI()) {
        await deleteSqlSnippet({ screen, context }, ref, sqlSnippetNameFavorite)
      } else {
        await screen.reload()
      }
    })

    test('share with team works as expected', async ({ screen, context, ref }) => {
      test.skip(isCLI(), 'Sharing and unsharing SQL snippet has issues in staging')

      // clean up private snippets and snippets shared with the team
      await waitForApiResponseWithTimeout(
        context,
        (response) => response.url.includes('query?key=table-columns'),
        3000
      )
      const privateSnippetSection = screen.getByLabel('private-snippets', { exact: false })
      if ((await privateSnippetSection.getByText(newSqlSnippetName).count()) > 0) {
        await deleteSqlSnippet({ screen, context }, ref, newSqlSnippetName)
      }

      if ((await privateSnippetSection.getByText(sqlSnippetNameShare).count()) > 0) {
        // this would delete snippets from both favorite and private snippets sections
        await deleteSqlSnippet({ screen, context }, ref, sqlSnippetNameShare)
      }

      if (
        (await screen.getByRole('button', 'Shared', { exact: false })?.textContent())?.includes('(')
      ) {
        const sharedSnippetSection = screen.getByLabel('project-level-snippets', { exact: false })
        await screen.getByRole('button', 'Shared', { exact: false }).click()

        let sharedSnippetText = await sharedSnippetSection.textContent()
        while (sharedSnippetText?.includes(sqlSnippetNameShare)) {
          await sharedSnippetSection
            .getByText(sqlSnippetName, { exact: false })
            .last()
            .secondaryTap()
          await screen.getByRole('menuitem', 'Delete query', { exact: false }).click()
          await expect(
            screen.getByRole('heading', 'Confirm to delete query', { exact: false })
          ).toBeVisible()
          await screen.getByRole('button', 'Delete 1 query', { exact: false }).click()
          await waitForApiResponse(context, 'projects', ref, 'content', { method: 'DELETE' })
          await setTimeout(500)
          sharedSnippetText =
            (await screen.getByLabel('project-level-snippets', { exact: false }).count()) > 0
              ? await sharedSnippetSection.textContent()
              : ''
        }
        await screen.getByRole('button', 'Shared', { exact: false }).click()
      }

      // create sql snippet
      await expect(screen.getByText('Loading...', { exact: false })).not.toBeVisible()
      await screen.locator('.view-lines').click()
      await screen.keyboard.press('ControlOrMeta+KeyA')
      await screen.keyboard.type(`select 'hello world';`)
      await screen.getByTestId('sql-run-button').click()

      // rename snippet
      await privateSnippetSection.getByText(newSqlSnippetName, { exact: false }).secondaryTap()
      await screen.getByRole('menuitem', 'Rename query').click()
      await expect(screen.getByRole('heading', 'Rename', { exact: false })).toBeVisible()
      await screen.getByRole('textbox', 'Name', { exact: false }).fill(sqlSnippetNameShare)
      await screen.getByRole('button', 'Rename query').click()
      await waitForApiResponse(context, 'projects', ref, 'content', { method: 'PUT' })
      await expect(privateSnippetSection.getByText(sqlSnippetNameShare)).toBeVisible()
      await setTimeout(2000) // wait for sql snippets cache to invalidate.

      // open up shared and favourites sections
      await screen.getByRole('button', 'Shared', { exact: false }).click()

      // share with a team
      const snippet = privateSnippetSection.getByText(sqlSnippetNameShare)
      await snippet.secondaryTap()
      await screen.getByRole('menuitem', 'Share query with team', { exact: false }).click()
      await expect(
        screen.getByRole('heading', 'Confirm to share query', { exact: false })
      ).toBeVisible()
      await setTimeout(1000)
      await screen.getByRole('button', 'Share query').click()
      await waitForApiResponse(context, 'projects', ref, 'content', { method: 'PUT' })
      const sharedSnippet = screen.getByLabel('project-level-snippets', { exact: false })
      await expect(sharedSnippet.getByText(sqlSnippetNameShare)).toBeVisible({
        timeout: 5000,
      })

      // unshare a snippet
      await sharedSnippet.getByText(sqlSnippetNameShare, { exact: false }).secondaryTap()
      await screen.getByRole('menuitem', 'Unshare query with team', { exact: false }).click()
      await expect(
        screen.getByRole('heading', 'Confirm to unshare query:', { exact: false })
      ).toBeVisible()

      const unsharePromise = waitForApiResponse(context, 'projects', ref, 'content', {
        method: 'PUT',
      })
      await screen.getByRole('button', 'Unshare query').click()
      await unsharePromise
      await expect(screen.getByTestId('confirm-unshare-snippet-modal')).not.toBeVisible()
      await expect(sharedSnippet.getByText(sqlSnippetNameShare)).not.toBeVisible()

      // clear SQL snippet
      if (!isCLI()) {
        await deleteSqlSnippet({ screen, context }, ref, sqlSnippetNameShare)
      } else {
        await screen.reload()
      }
    })

    test('folders works as expected', async ({ screen, context, ref }) => {
      test.skip(isCLI(), 'This test does not work in self-hosted environments.')
      // clean up folders and snippets
      await waitForApiResponseWithTimeout(
        context,
        (response) => response.url.includes('query?key=table-columns'),
        3000
      )
      const privateSnippetSection = screen.getByLabel('private-snippets', { exact: false })
      if ((await privateSnippetSection.getByText(sqlFolderName).count()) > 0) {
        await deleteFolder({ screen, context }, ref, sqlFolderName)
      }
      if ((await privateSnippetSection.getByText(sqlFolderNameUpdated).count()) > 0) {
        await deleteFolder({ screen, context }, ref, sqlFolderNameUpdated)
      }

      // create sql snippet
      await expect(screen.getByText('Loading...', { exact: false })).not.toBeVisible()
      await screen.locator('.view-lines').click()
      await screen.keyboard.press('ControlOrMeta+KeyA')
      await screen.keyboard.type(`select 'hello world';`)
      await screen.getByTestId('sql-run-button').click()

      // rename snippet
      await privateSnippetSection.getByText(newSqlSnippetName, { exact: false }).secondaryTap()
      await screen.getByRole('menuitem', 'Rename query').click()
      await expect(screen.getByRole('heading', 'Rename', { exact: false })).toBeVisible()
      await screen.getByRole('textbox', 'Name', { exact: false }).fill(sqlSnippetNameFolder)
      await screen.getByRole('button', 'Rename query').click()
      await waitForApiResponse(context, 'projects', ref, 'content', { method: 'PUT' })
      await expect(privateSnippetSection.getByText(sqlSnippetNameFolder)).toBeVisible()
      await setTimeout(2000) // wait for sql snippets cache to invalidate.

      // create a folder
      await screen.getByTestId('sql-editor-new-query-button').click()
      await screen.getByRole('menuitem', 'Create a new folder', { exact: false }).click()
      await screen
        .getByRole('tree', 'private-snippets', { exact: false })
        .getByRole('textbox')
        .click()
      await screen
        .getByRole('tree', 'private-snippets', { exact: false })
        .getByRole('textbox')
        .fill(sqlFolderName)
      await setTimeout(500)
      await screen.locator('.view-lines').click() // blur input and renames folder
      await waitForApiResponse(context, 'projects', ref, 'content/folders', { method: 'POST' })
      await expect(screen.getByText('Successfully created folder', { exact: false })).toBeVisible()

      // rename a folder
      await privateSnippetSection.getByText(sqlFolderName, { exact: false }).secondaryTap()
      await screen.getByRole('menuitem', 'Rename folder', { exact: false }).click()
      await screen
        .getByRole('treeitem', sqlFolderName, { exact: false })
        .getByRole('textbox')
        .fill(sqlFolderNameUpdated)
      await setTimeout(500)
      await screen.locator('.view-lines').click() // blur input and renames folder
      await waitForApiResponse(context, 'projects', ref, 'content/folders', { method: 'PATCH' })

      // move sql snippet into folder
      await privateSnippetSection.getByText(sqlSnippetNameFolder, { exact: false }).secondaryTap()
      await screen.getByRole('menuitem', 'Move query', { exact: false }).click()
      await screen.getByRole('button', 'Root of the editor (Current)', { exact: false }).click()
      await screen.getByRole('option', sqlFolderNameUpdated).click()
      await screen.getByRole('button', 'Move file', { exact: false }).click()
      await waitForApiResponse(context, 'projects', ref, 'content', { method: 'PUT' })
      await expect(screen.getByText('Successfully moved', { exact: false })).toBeVisible({
        timeout: 5000,
      })

      // delete a folder + deleting a folder would also remove the SQL snippets within
      await privateSnippetSection.getByText(sqlFolderNameUpdated).secondaryTap()
      await screen.getByRole('menuitem', 'Delete folder', { exact: false }).click()
      await expect(
        screen.getByRole('heading', 'Confirm to delete folder', { exact: false })
      ).toBeVisible()
      await screen.getByRole('button', 'Delete folder', { exact: false }).click()
      await waitForApiResponse(context, 'projects', ref, 'content/folders', {
        method: 'DELETE',
      })
      await expect(screen.getByText('Successfully deleted folder')).toBeVisible({
        timeout: 5000,
      })
      await expect(
        privateSnippetSection.getByText(sqlFolderNameUpdated, { exact: false })
      ).not.toBeVisible()
      await expect(
        privateSnippetSection.getByText(sqlSnippetNameFolder, { exact: false })
      ).not.toBeVisible()
    })

    test('other SQL snippets actions work as expected', async ({ screen, context, ref }) => {
      test.skip(isCLI(), 'This test does not work in self-hosted environments.')
      // clean up 'Untitled query', 'pw_sql_snippet' and 'pw_sql_snippet (Duplicate)' snippets if exists
      await waitForApiResponseWithTimeout(
        context,
        (response) => response.url.includes('query?key=table-columns'),
        3000
      )
      const privateSnippet = screen.getByLabel('private-snippets', { exact: false })
      if ((await privateSnippet.getByText(newSqlSnippetName, { exact: false }).count()) > 0) {
        deleteSqlSnippet({ screen, context }, ref, newSqlSnippetName)
      }
      if ((await privateSnippet.getByText(sqlSnippetNameDuplicate).count()) > 0) {
        await deleteSqlSnippet({ screen, context }, ref, sqlSnippetNameDuplicate)
      }
      if ((await privateSnippet.getByText(sqlSnippetName).count()) > 0) {
        await deleteSqlSnippet({ screen, context }, ref, sqlSnippetName)
      }

      // create sql snippet
      await expect(screen.getByText('Loading...', { exact: false })).not.toBeVisible()
      await screen.locator('.view-lines').click()
      await screen.keyboard.press('ControlOrMeta+KeyA')
      await screen.keyboard.type(`select 'hello world';`)
      await screen.getByTestId('sql-run-button').click()

      // rename snippet
      const privateSnippetSection = screen.getByLabel('private-snippets', { exact: false })
      await privateSnippetSection.getByText(newSqlSnippetName, { exact: false }).secondaryTap()
      await screen.getByRole('menuitem', 'Rename query').click()
      await expect(screen.getByRole('heading', 'Rename', { exact: false })).toBeVisible()
      await screen.getByRole('textbox', 'Name', { exact: false }).fill(sqlSnippetName)
      await screen.getByRole('button', 'Rename query').click()
      await waitForApiResponse(context, 'projects', ref, 'content', { method: 'PUT' })
      await expect(privateSnippetSection.getByText(sqlSnippetName)).toBeVisible()
      await setTimeout(2000) // wait for sql snippets cache to invalidate.

      // duplicate SQL snippet
      await screen
        .locator(`[aria-label="private-snippets"] [title="${sqlSnippetName}"]`)
        .secondaryTap()
      await screen.getByRole('menuitem', 'Duplicate query', { exact: false }).click()
      await waitForApiResponse(context, 'projects', ref, 'content', { method: 'PUT' })
      await expect(privateSnippetSection.getByText(sqlSnippetNameDuplicate)).toBeVisible()

      // filter SQL snippets
      const searchBar = screen.getByRole('textbox', 'Search queries...', { exact: false })
      await searchBar.fill('Duplicate')
      await expect(screen.getByText(sqlSnippetName)).not.toBeVisible()
      await expect(screen.locator(`[title="${sqlSnippetNameDuplicate}"]`)).toBeVisible()
      await expect(screen.getByText('result found', { exact: false })).toBeVisible()
      await searchBar.fill('') // clear search bar

      // export query as migration file
      await screen
        .locator(`[aria-label="private-snippets"] [title="${sqlSnippetName}"]`)
        .secondaryTap()
      await screen.getByRole('menuitem', 'Export query', { exact: false }).click()
      await expect(screen.getByText('supabase migration new', { exact: false })).toBeVisible()
      await screen.getByRole('button', 'Close', { exact: false }).click()

      // delete all files used in this test
      await deleteSqlSnippet({ screen, context }, ref, sqlSnippetNameDuplicate)
      await deleteSqlSnippet({ screen, context }, ref, sqlSnippetName)
    })
  }
)
