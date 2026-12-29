import { expect } from 'e2e'
import type { WebContext, WebScreen } from '@e2e-dev/web'
import type { Web } from './support/test.ts'

import { createTable, dropTable, query } from '../utils/db/index.js'
import { test, withSetupCleanup } from './support/test.ts'
import { createApiResponseWaiter, waitForTableToLoad } from './support/wait-for-response.ts'

const QUEUE_OPERATIONS_KEY = 'supabase-ui-queue-operations'
const tableNamePrefix = 'pw_queue_table'

const enableQueueOperations = async (context: WebContext) => {
  await context.screen.evaluate((key) => {
    localStorage.setItem(key, 'true')
    return null
  }, QUEUE_OPERATIONS_KEY)
}

const openQueueDropdownAndClick = async (screen: WebScreen, itemName: string) => {
  await screen.getByRole('button', 'More options').click()
  await screen.getByRole('menuitem', itemName, { exact: false }).click()
}

const clickReview = async (screen: WebScreen) => openQueueDropdownAndClick(screen, 'Review')
const clickDiscard = async (screen: WebScreen) => openQueueDropdownAndClick(screen, 'Discard')

const openTableWithQueueOperations = async (
  { screen, context }: Web,
  ref: string,
  tableName: string
) => {
  await screen.navigate(`/project/${ref}/editor?schema=public`)
  await enableQueueOperations(context)
  const tableLoadWait = createApiResponseWaiter(
    context,
    'pg-meta',
    ref,
    'query?key=entity-types-public-'
  )
  await screen.reload()
  await tableLoadWait

  const gridLoadWait = createApiResponseWaiter(context, 'pg-meta', ref, 'query?key=table-rows-')
  await screen.getByRole('button', `View ${tableName}`).click()
  await screen.waitForURL(/\/editor\/\d+\?schema=public$/)
  await gridLoadWait
}

test.describe('Queue Table Operations', () => {
  test.beforeEach(async ({ screen, context, ref }) => {
    const loadPromise = waitForTableToLoad(context, ref)
    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await loadPromise
    await enableQueueOperations(context)
    // Wait on the table-list refetch that follows the reload rather than
    // `networkidle` — studio keeps long-lived polling/SSE connections open
    // (PostHog, Sentry, realtime) so `networkidle` never resolves and the
    // beforeEach hits its 120 s test timeout. The reload's goal is "wait
    // until the editor is loaded again with the new toggle applied" and
    // the entity-types query is a precise signal for that.
    const reloadWait = waitForTableToLoad(context, ref)
    await screen.reload()
    await reloadWait
  })

  test('cell edits are queued and can be saved', async ({ screen, context, ref }) => {
    const tableName = `${tableNamePrefix}_cell_edit`
    const columnName = 'name'

    await using _ = await withSetupCleanup(
      async () => {
        await createTable(tableName, columnName, [{ name: 'original value' }])
      },
      async () => {
        await dropTable(tableName)
      }
    )

    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await enableQueueOperations(context)
    const tableLoadWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=entity-types-public-'
    )
    await screen.reload()
    await tableLoadWait

    await screen.getByRole('button', `View ${tableName}`).click()
    await screen.waitForURL(/\/editor\/\d+\?schema=public$/)

    await expect(screen.getByRole('gridcell', 'original value', { exact: false })).toBeVisible()

    const cell = screen.getByRole('gridcell', 'original value', { exact: false })
    await cell.dblclick()

    const editor = screen.getByRole('textbox', /Editor content/)
    await expect(editor).toBeVisible()
    await editor.fill('edited value')
    await screen.keyboard.press('Enter')

    await expect(screen.getByText('1 pending change', { exact: false })).toBeVisible()

    await clickReview(screen)

    const sidePanel = screen.getByRole('dialog')
    await expect(sidePanel.getByText('Pending changes', { exact: false })).toBeVisible()
    await expect(sidePanel.getByText('1 cell edit', { exact: false })).toBeVisible()
    await expect(screen.locator('[role="dialog"] [title*="original value" i]')).toBeVisible()
    await expect(screen.locator('[role="dialog"] [title*="edited value" i]')).toBeVisible()

    await sidePanel.getByRole('button', /^Save/).click()
    await expect(screen.getByText('Changes saved successfully', { exact: false })).toBeVisible()

    await expect(screen.getByRole('gridcell', 'edited value', { exact: false })).toBeVisible()
    await expect(screen.getByRole('gridcell', 'original value', { exact: false })).not.toBeVisible()
  })

  test('cell edits can be cancelled', async ({ screen, context, ref }) => {
    const tableName = `${tableNamePrefix}_cell_cancel`
    const columnName = 'name'

    await using _ = await withSetupCleanup(
      async () => {
        await createTable(tableName, columnName, [{ name: 'keep this value' }])
      },
      async () => {
        await dropTable(tableName)
      }
    )

    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await enableQueueOperations(context)
    const tableLoadWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=entity-types-public-'
    )
    await screen.reload()
    await tableLoadWait

    await screen.getByRole('button', `View ${tableName}`).click()
    await screen.waitForURL(/\/editor\/\d+\?schema=public$/)

    await expect(screen.getByRole('gridcell', 'keep this value', { exact: false })).toBeVisible()

    const cell = screen.getByRole('gridcell', 'keep this value', { exact: false })
    await cell.dblclick()
    const editor = screen.getByRole('textbox', /Editor content/)
    await editor.fill('should be cancelled')
    await screen.keyboard.press('Enter')

    await expect(screen.getByText('1 pending change', { exact: false })).toBeVisible()

    await clickDiscard(screen)

    const confirmDialog = screen.getByRole('alertdialog')
    await expect(
      confirmDialog.getByRole('heading', 'Unsaved changes', { exact: false })
    ).toBeVisible()
    await confirmDialog.getByRole('button', 'Discard changes', { exact: false }).click()

    await expect(screen.getByRole('gridcell', 'keep this value', { exact: false })).toBeVisible()
    await expect(
      screen.getByRole('gridcell', 'should be cancelled', { exact: false })
    ).not.toBeVisible()

    await expect(screen.getByText('pending change', { exact: false })).not.toBeVisible()
  })

  test('revert can be cancelled via discard confirmation dialog', async ({
    screen,
    context,
    ref,
  }) => {
    const tableName = `${tableNamePrefix}_discard_cancel`
    const columnName = 'name'

    await using _ = await withSetupCleanup(
      async () => {
        await createTable(tableName, columnName, [{ name: 'keep this value' }])
      },
      async () => {
        await dropTable(tableName)
      }
    )

    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await enableQueueOperations(context)
    const tableLoadWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=entity-types-public-'
    )
    await screen.reload()
    await tableLoadWait

    await screen.getByRole('button', `View ${tableName}`).click()
    await screen.waitForURL(/\/editor\/\d+\?schema=public$/)

    const cell = screen.getByRole('gridcell', 'keep this value', { exact: false })
    await cell.dblclick()
    const editor = screen.getByRole('textbox', /Editor content/)
    await editor.fill('edited value')
    await screen.keyboard.press('Enter')

    await expect(screen.getByText('1 pending change', { exact: false })).toBeVisible()

    await clickDiscard(screen)

    const confirmDialog = screen.getByRole('alertdialog')
    await expect(
      confirmDialog.getByRole('heading', 'Unsaved changes', { exact: false })
    ).toBeVisible()
    await confirmDialog.getByRole('button', 'Keep editing', { exact: false }).click()

    await expect(screen.getByText('1 pending change', { exact: false })).toBeVisible()
  })

  test('row inserts are queued and can be saved', async ({ screen, context, ref }) => {
    const tableName = `${tableNamePrefix}_row_insert`
    const columnName = 'name'

    await using _ = await withSetupCleanup(
      async () => {
        await createTable(tableName, columnName)
      },
      async () => {
        await dropTable(tableName)
      }
    )

    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await enableQueueOperations(context)
    const tableLoadWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=entity-types-public-'
    )
    await screen.reload()
    await tableLoadWait

    await screen.getByRole('button', `View ${tableName}`).click()
    await screen.waitForURL(/\/editor\/\d+\?schema=public$/)

    await screen.getByTestId('table-editor-insert-new-row').click()
    await screen.getByRole('menuitem', 'Insert row', { exact: false }).click()
    await screen.getByTestId(`${columnName}-input`).fill('new row value')
    await screen.getByTestId('action-bar-save-row').click()

    await expect(screen.getByText('1 pending change', { exact: false })).toBeVisible()

    await expect(screen.getByRole('gridcell', 'new row value', { exact: false })).toBeVisible()

    await clickReview(screen)

    const sidePanel = screen.getByRole('dialog')
    await expect(sidePanel.getByText('Pending changes', { exact: false })).toBeVisible()
    await expect(sidePanel.getByText('1 row addition', { exact: false })).toBeVisible()
    await expect(sidePanel.getByText('New row')).toBeVisible()

    await sidePanel.getByRole('button', /^Save/).click()
    await expect(screen.getByText('Changes saved successfully', { exact: false })).toBeVisible()

    await expect(screen.getByRole('gridcell', 'new row value', { exact: false })).toBeVisible()
  })

  test('multiple operations can be batched and saved together', async ({
    screen,
    context,
    ref,
  }) => {
    const tableName = `${tableNamePrefix}_batch_ops`
    const columnName = 'name'

    await using _ = await withSetupCleanup(
      async () => {
        await createTable(tableName, columnName)
      },
      async () => {
        await dropTable(tableName)
      }
    )
    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await enableQueueOperations(context)
    const tableLoadWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=entity-types-public-'
    )
    await screen.reload()
    await tableLoadWait

    await screen.getByRole('button', `View ${tableName}`).click()
    await screen.waitForURL(/\/editor\/\d+\?schema=public$/)

    await screen.getByTestId('table-editor-insert-new-row').click()
    await screen.getByRole('menuitem', 'Insert row', { exact: false }).click()
    await screen.getByTestId(`${columnName}-input`).fill('row one')
    await screen.getByTestId('action-bar-save-row').click()

    await screen.getByTestId('table-editor-insert-new-row').click()
    await screen.getByRole('menuitem', 'Insert row', { exact: false }).click()
    await screen.getByTestId(`${columnName}-input`).fill('row two')
    await screen.getByTestId('action-bar-save-row').click()

    await expect(screen.getByText('2 pending changes', { exact: false })).toBeVisible()

    await clickReview(screen)

    const sidePanel = screen.getByRole('dialog')
    await expect(sidePanel.getByText('2 operations', { exact: false })).toBeVisible()
    await expect(sidePanel.getByText('2 row additions', { exact: false })).toBeVisible()

    await sidePanel.getByRole('button', /^Save/).click()
    await expect(screen.getByText('Changes saved successfully', { exact: false })).toBeVisible()

    await expect(screen.getByRole('gridcell', 'row one', { exact: false })).toBeVisible()
    await expect(screen.getByRole('gridcell', 'row two', { exact: false })).toBeVisible()
  })

  test('individual operations can be removed from the queue', async ({ screen, context, ref }) => {
    const tableName = `${tableNamePrefix}_remove_op`
    const columnName = 'name'

    await using _ = await withSetupCleanup(
      async () => {
        await createTable(tableName, columnName)
      },
      async () => {
        await dropTable(tableName)
      }
    )
    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await enableQueueOperations(context)
    const tableLoadWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=entity-types-public-'
    )
    await screen.reload()
    await tableLoadWait

    await screen.getByRole('button', `View ${tableName}`).click()
    await screen.waitForURL(/\/editor\/\d+\?schema=public$/)

    await screen.getByTestId('table-editor-insert-new-row').click()
    await screen.getByRole('menuitem', 'Insert row', { exact: false }).click()
    await screen.getByTestId(`${columnName}-input`).fill('keep this row')
    await screen.getByTestId('action-bar-save-row').click()

    await screen.getByTestId('table-editor-insert-new-row').click()
    await screen.getByRole('menuitem', 'Insert row', { exact: false }).click()
    await screen.getByTestId(`${columnName}-input`).fill('remove this row')
    await screen.getByTestId('action-bar-save-row').click()

    await expect(screen.getByText('2 pending changes', { exact: false })).toBeVisible()

    await clickReview(screen)

    const sidePanel = screen.getByRole('dialog')
    const removeButtons = sidePanel.getByRole('button', 'Discard change', { exact: false })
    await removeButtons.last().click()

    await expect(sidePanel.getByText('1 operation', { exact: false })).toBeVisible()

    await sidePanel.getByRole('button', /^Save/).click()
    await expect(screen.getByText('Changes saved successfully', { exact: false })).toBeVisible()

    await expect(screen.getByRole('gridcell', 'keep this row', { exact: false })).toBeVisible()
    await expect(
      screen.getByRole('gridcell', 'remove this row', { exact: false })
    ).not.toBeVisible()
  })

  test('keyboard shortcuts work for queue operations', async ({ screen, context, ref }) => {
    const tableName = `${tableNamePrefix}_shortcuts`
    const columnName = 'name'

    await using _ = await withSetupCleanup(
      async () => {
        await createTable(tableName, columnName)
      },
      async () => {
        await dropTable(tableName)
      }
    )
    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await enableQueueOperations(context)
    const tableLoadWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=entity-types-public-'
    )
    await screen.reload()
    await tableLoadWait

    await screen.getByRole('button', `View ${tableName}`).click()
    await screen.waitForURL(/\/editor\/\d+\?schema=public$/)

    await screen.getByTestId('table-editor-insert-new-row').click()
    await screen.getByRole('menuitem', 'Insert row', { exact: false }).click()
    await screen.getByTestId(`${columnName}-input`).fill('shortcut test')
    await screen.getByTestId('action-bar-save-row').click()

    await expect(screen.getByText('1 pending change', { exact: false })).toBeVisible()

    await screen.keyboard.press('ControlOrMeta+.')
    await expect(
      screen.getByRole('dialog').getByText('Pending changes', { exact: false })
    ).toBeVisible()

    await screen.keyboard.press('ControlOrMeta+.')
    await expect(screen.getByRole('dialog')).not.toBeVisible()
    await expect(screen.getByText('pending change', { exact: false })).toBeVisible()

    await screen.keyboard.press('ControlOrMeta+s')
    await expect(screen.getByText('Changes saved successfully', { exact: false })).toBeVisible()

    await expect(screen.getByRole('gridcell', 'shortcut test', { exact: false })).toBeVisible()
  })

  test('undo reverts the latest operation from the queue', async ({ screen, context, ref }) => {
    const tableName = `${tableNamePrefix}_undo`
    const columnName = 'name'

    await using _ = await withSetupCleanup(
      async () => {
        await createTable(tableName, columnName, [{ name: 'existing row' }])
      },
      async () => {
        await dropTable(tableName)
      }
    )

    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await enableQueueOperations(context)
    const tableLoadWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=entity-types-public-'
    )
    await screen.reload()
    await tableLoadWait

    await screen.getByRole('button', `View ${tableName}`).click()
    await screen.waitForURL(/\/editor\/\d+\?schema=public$/)

    await expect(screen.getByRole('gridcell', 'existing row', { exact: false })).toBeVisible()

    await screen.getByTestId('table-editor-insert-new-row').click()
    await screen.getByRole('menuitem', 'Insert row', { exact: false }).click()
    await screen.getByTestId(`${columnName}-input`).fill('undo this row')
    await screen.getByTestId('action-bar-save-row').click()

    await expect(screen.getByText('1 pending change', { exact: false })).toBeVisible()
    await expect(screen.getByRole('gridcell', 'undo this row', { exact: false })).toBeVisible()

    await screen.keyboard.press('ControlOrMeta+z')

    await expect(screen.getByText('pending change', { exact: false })).not.toBeVisible()
    await expect(screen.getByRole('gridcell', 'undo this row', { exact: false })).not.toBeVisible()
    await expect(screen.getByRole('gridcell', 'existing row', { exact: false })).toBeVisible()
  })

  test('undo reverts operations one at a time', async ({ screen, context, ref }) => {
    const tableName = `${tableNamePrefix}_undo_multi`
    const columnName = 'name'

    await using _ = await withSetupCleanup(
      async () => {
        await createTable(tableName, columnName)
      },
      async () => {
        await dropTable(tableName)
      }
    )

    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await enableQueueOperations(context)
    const tableLoadWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=entity-types-public-'
    )
    await screen.reload()
    await tableLoadWait

    await screen.getByRole('button', `View ${tableName}`).click()
    await screen.waitForURL(/\/editor\/\d+\?schema=public$/)

    await screen.getByTestId('table-editor-insert-new-row').click()
    await screen.getByRole('menuitem', 'Insert row', { exact: false }).click()
    await screen.getByTestId(`${columnName}-input`).fill('first row')
    await screen.getByTestId('action-bar-save-row').click()

    await screen.getByTestId('table-editor-insert-new-row').click()
    await screen.getByRole('menuitem', 'Insert row', { exact: false }).click()
    await screen.getByTestId(`${columnName}-input`).fill('second row')
    await screen.getByTestId('action-bar-save-row').click()

    await expect(screen.getByText('2 pending changes', { exact: false })).toBeVisible()

    await screen.keyboard.press('ControlOrMeta+z')

    await expect(screen.getByText('1 pending change', { exact: false })).toBeVisible()
    await expect(screen.getByRole('gridcell', 'first row', { exact: false })).toBeVisible()
    await expect(screen.getByRole('gridcell', 'second row', { exact: false })).not.toBeVisible()

    await screen.keyboard.press('ControlOrMeta+z')

    await expect(screen.getByText('pending change', { exact: false })).not.toBeVisible()
    await expect(screen.getByRole('gridcell', 'first row', { exact: false })).not.toBeVisible()
  })

  test('undo works for cell edits', async ({ screen, context, ref }) => {
    const tableName = `${tableNamePrefix}_undo_edit`
    const columnName = 'name'

    await using _ = await withSetupCleanup(
      async () => {
        await createTable(tableName, columnName, [{ name: 'original value' }])
      },
      async () => {
        await dropTable(tableName)
      }
    )

    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await enableQueueOperations(context)
    const tableLoadWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=entity-types-public-'
    )
    await screen.reload()
    await tableLoadWait

    await screen.getByRole('button', `View ${tableName}`).click()
    await screen.waitForURL(/\/editor\/\d+\?schema=public$/)

    await expect(screen.getByRole('gridcell', 'original value', { exact: false })).toBeVisible()

    const cell = screen.getByRole('gridcell', 'original value', { exact: false })
    await cell.dblclick()

    const editor = screen.getByRole('textbox', /Editor content/)
    await expect(editor).toBeVisible()
    await editor.fill('edited value')
    await screen.keyboard.press('Enter')

    await expect(screen.getByText('1 pending change', { exact: false })).toBeVisible()

    await screen.keyboard.press('ControlOrMeta+z')

    await expect(screen.getByText('pending change', { exact: false })).not.toBeVisible()
    await expect(screen.getByRole('gridcell', 'original value', { exact: false })).toBeVisible()
    await expect(screen.getByRole('gridcell', 'edited value', { exact: false })).not.toBeVisible()
  })

  test('undo works for row deletes', async ({ screen, context, ref }) => {
    const tableName = `${tableNamePrefix}_undo_del`
    const columnName = 'name'

    await using _ = await withSetupCleanup(
      async () => {
        await createTable(tableName, columnName, [{ name: 'row to keep' }])
      },
      async () => {
        await dropTable(tableName)
      }
    )

    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await enableQueueOperations(context)
    const tableLoadWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=entity-types-public-'
    )
    await screen.reload()
    await tableLoadWait

    await screen.getByRole('button', `View ${tableName}`).click()
    await screen.waitForURL(/\/editor\/\d+\?schema=public$/)

    await expect(screen.getByRole('gridcell', 'row to keep', { exact: false })).toBeVisible()

    const cell = screen.getByRole('gridcell', 'row to keep', { exact: false })
    await cell.secondaryTap()
    await screen.getByRole('menuitem', 'Delete row', { exact: false }).click()

    await expect(screen.getByText('1 pending change', { exact: false })).toBeVisible()

    await screen.keyboard.press('ControlOrMeta+z')

    await expect(screen.getByText('pending change', { exact: false })).not.toBeVisible()
    await expect(screen.getByRole('gridcell', 'row to keep', { exact: false })).toBeVisible()
  })

  test('row deletes via context menu are queued', async ({ screen, context, ref }) => {
    const tableName = `${tableNamePrefix}_row_delete`
    const columnName = 'name'

    await using _ = await withSetupCleanup(
      async () => {
        await createTable(tableName, columnName, [{ name: 'row to delete' }])
      },
      async () => {
        await dropTable(tableName)
      }
    )

    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await enableQueueOperations(context)
    const tableLoadWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=entity-types-public-'
    )
    await screen.reload()
    await tableLoadWait

    await screen.getByRole('button', `View ${tableName}`).click()
    await screen.waitForURL(/\/editor\/\d+\?schema=public$/)

    await expect(screen.getByRole('gridcell', 'row to delete', { exact: false })).toBeVisible()

    const cell = screen.getByRole('gridcell', 'row to delete', { exact: false })
    await cell.secondaryTap()

    await screen.getByRole('menuitem', 'Delete row', { exact: false }).click()

    await expect(screen.getByText('1 pending change', { exact: false })).toBeVisible()

    await clickReview(screen)

    const sidePanel = screen.getByRole('dialog')
    await expect(sidePanel.getByText('Pending changes', { exact: false })).toBeVisible()
    await expect(sidePanel.getByText('1 row deletion', { exact: false })).toBeVisible()
    await expect(sidePanel.getByText('Delete row')).toBeVisible()

    await sidePanel.getByRole('button', /^Save/).click()
    await expect(screen.getByText('Changes saved successfully', { exact: false })).toBeVisible()

    await expect(screen.getByRole('gridcell', 'row to delete', { exact: false })).not.toBeVisible()
    await expect(screen.getByText('0 records', { exact: false })).toBeVisible()
  })

  test('row deletes can be cancelled', async ({ screen, context, ref }) => {
    const tableName = `${tableNamePrefix}_delete_cancel`
    const columnName = 'name'

    await using _ = await withSetupCleanup(
      async () => {
        await createTable(tableName, columnName, [{ name: 'should not be deleted' }])
      },
      async () => {
        await dropTable(tableName)
      }
    )

    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await enableQueueOperations(context)
    const tableLoadWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=entity-types-public-'
    )
    await screen.reload()
    await tableLoadWait

    await screen.getByRole('button', `View ${tableName}`).click()
    await screen.waitForURL(/\/editor\/\d+\?schema=public$/)

    const cell = screen.getByRole('gridcell', 'should not be deleted', { exact: false })
    await cell.secondaryTap()
    await screen.getByRole('menuitem', 'Delete row', { exact: false }).click()

    await expect(screen.getByText('1 pending change', { exact: false })).toBeVisible()

    await clickDiscard(screen)

    const confirmDialog = screen.getByRole('alertdialog')
    await expect(
      confirmDialog.getByRole('heading', 'Unsaved changes', { exact: false })
    ).toBeVisible()
    await confirmDialog.getByRole('button', 'Discard changes', { exact: false }).click()

    await expect(
      screen.getByRole('gridcell', 'should not be deleted', { exact: false })
    ).toBeVisible()
    await expect(screen.getByText('pending change', { exact: false })).not.toBeVisible()
  })

  test('mixed operations (add, edit, delete) can be batched', async ({ screen, context, ref }) => {
    const tableName = `${tableNamePrefix}_mixed_ops`
    const columnName = 'name'
    await using _ = await withSetupCleanup(
      async () => {
        await createTable(tableName, columnName, [
          { name: 'row to edit' },
          { name: 'row to delete' },
        ])
      },
      async () => {
        await dropTable(tableName)
      }
    )

    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await enableQueueOperations(context)
    const tableLoadWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=entity-types-public-'
    )
    await screen.reload()
    await tableLoadWait

    await screen.getByRole('button', `View ${tableName}`).click()
    await screen.waitForURL(/\/editor\/\d+\?schema=public$/)

    const cellToEdit = screen.getByRole('gridcell', 'row to edit', { exact: false })
    await cellToEdit.dblclick()
    const editor = screen.getByRole('textbox', /Editor content/)
    await editor.fill('edited row')
    await screen.keyboard.press('Enter')

    const cellToDelete = screen.getByRole('gridcell', 'row to delete', { exact: false })
    await cellToDelete.secondaryTap()
    await screen.getByRole('menuitem', 'Delete row', { exact: false }).click()

    await screen.getByTestId('table-editor-insert-new-row').click()
    await screen.getByRole('menuitem', 'Insert row', { exact: false }).click()
    await screen.getByTestId(`${columnName}-input`).fill('new row')
    await screen.getByTestId('action-bar-save-row').click()

    await expect(screen.getByText('3 pending changes', { exact: false })).toBeVisible()

    await clickReview(screen)
    const sidePanel = screen.getByRole('dialog')
    await expect(sidePanel.getByText('3 operations', { exact: false })).toBeVisible()
    await expect(sidePanel.getByText('1 row deletion', { exact: false })).toBeVisible()
    await expect(sidePanel.getByText('1 row addition', { exact: false })).toBeVisible()
    await expect(sidePanel.getByText('1 cell edit', { exact: false })).toBeVisible()

    await sidePanel.getByRole('button', /^Save/).click()
    await expect(screen.getByText('Changes saved successfully', { exact: false })).toBeVisible()

    await expect(screen.getByRole('gridcell', 'edited row', { exact: false })).toBeVisible()
    await expect(screen.getByRole('gridcell', 'new row', { exact: false })).toBeVisible()
    await expect(screen.getByRole('gridcell', 'row to delete', { exact: false })).not.toBeVisible()
    await expect(screen.getByRole('gridcell', 'row to edit', { exact: false })).not.toBeVisible()
  })

  test('newly added row is preserved after deleting another row', async ({
    screen,
    context,
    ref,
  }) => {
    const tableName = `${tableNamePrefix}_add_then_del`
    const columnName = 'name'

    await using _ = await withSetupCleanup(
      async () => {
        await createTable(tableName, columnName, [{ name: 'existing row' }])
      },
      async () => {
        await dropTable(tableName)
      }
    )

    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await enableQueueOperations(context)
    const tableLoadWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=entity-types-public-'
    )
    await screen.reload()
    await tableLoadWait

    await screen.getByRole('button', `View ${tableName}`).click()
    await screen.waitForURL(/\/editor\/\d+\?schema=public$/)

    // Add a new row
    await screen.getByTestId('table-editor-insert-new-row').click()
    await screen.getByRole('menuitem', 'Insert row', { exact: false }).click()
    await screen.getByTestId(`${columnName}-input`).fill('new row')
    await screen.getByTestId('action-bar-save-row').click()

    await expect(screen.getByText('1 pending change', { exact: false })).toBeVisible()
    await expect(screen.getByRole('gridcell', 'new row', { exact: false })).toBeVisible()

    // Delete the existing row
    const cellToDelete = screen.getByRole('gridcell', 'existing row', { exact: false })
    await cellToDelete.secondaryTap()
    await screen.getByRole('menuitem', 'Delete row', { exact: false }).click()

    await expect(screen.getByText('2 pending changes', { exact: false })).toBeVisible()

    // The newly added row should still be visible and not replaced
    await expect(screen.getByRole('gridcell', 'new row', { exact: false })).toBeVisible()

    // Save and verify
    await clickReview(screen)
    const sidePanel = screen.getByRole('dialog')
    await expect(sidePanel.getByText('1 row addition', { exact: false })).toBeVisible()
    await expect(sidePanel.getByText('1 row deletion', { exact: false })).toBeVisible()

    await sidePanel.getByRole('button', /^Save/).click()
    await expect(screen.getByText('Changes saved successfully', { exact: false })).toBeVisible()

    await expect(screen.getByRole('gridcell', 'new row', { exact: false })).toBeVisible()
    await expect(screen.getByRole('gridcell', 'existing row', { exact: false })).not.toBeVisible()
  })

  test('pending changes persist when switching between tables', async ({
    screen,
    context,
    ref,
  }) => {
    const tableName1 = `${tableNamePrefix}_persist1`
    const tableName2 = `${tableNamePrefix}_persist2`
    const columnName = 'name'

    await using _ = await withSetupCleanup(
      async () => {
        await createTable(tableName1, columnName)
        await createTable(tableName2, columnName)
      },
      async () => {
        await dropTable(tableName1)
        await dropTable(tableName2)
      }
    )

    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await enableQueueOperations(context)
    const tableLoadWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=entity-types-public-'
    )
    await screen.reload()
    await tableLoadWait

    await screen.getByRole('button', `View ${tableName1}`).click()
    await screen.waitForURL(/\/editor\/\d+\?schema=public$/)

    await screen.getByTestId('table-editor-insert-new-row').click()
    await screen.getByRole('menuitem', 'Insert row', { exact: false }).click()
    await screen.getByTestId(`${columnName}-input`).fill('pending in table 1')
    await screen.getByTestId('action-bar-save-row').click()

    await expect(screen.getByText('1 pending change', { exact: false })).toBeVisible()

    await screen.getByRole('button', `View ${tableName2}`).click()

    await screen.getByTestId('table-editor-insert-new-row').click()
    await screen.getByRole('menuitem', 'Insert row', { exact: false }).click()
    await screen.getByTestId(`${columnName}-input`).fill('pending in table 2')
    await screen.getByTestId('action-bar-save-row').click()

    await expect(screen.getByText('2 pending changes', { exact: false })).toBeVisible()

    await clickReview(screen)
    const sidePanel = screen.getByRole('dialog')
    await expect(sidePanel.getByText('2 operations', { exact: false })).toBeVisible()

    await sidePanel.getByRole('button', /^Save/).click()
    await expect(screen.getByText('Changes saved successfully', { exact: false })).toBeVisible()

    await screen.getByRole('button', `View ${tableName1}`).click()
    await expect(screen.getByRole('gridcell', 'pending in table 1', { exact: false })).toBeVisible()

    await screen.getByRole('button', `View ${tableName2}`).click()
    await expect(screen.getByRole('gridcell', 'pending in table 2', { exact: false })).toBeVisible()
  })

  test('pending row changes do not leak across tables', async ({ screen, context, ref }) => {
    const tableName1 = `${tableNamePrefix}_leak1`
    const tableName2 = `${tableNamePrefix}_leak2`
    const columnName = 'name'

    await using _ = await withSetupCleanup(
      async () => {
        await createTable(tableName1, columnName)
        await createTable(tableName2, columnName)
      },
      async () => {
        await dropTable(tableName1)
        await dropTable(tableName2)
      }
    )

    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await enableQueueOperations(context)
    const tableLoadWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=entity-types-public-'
    )
    await screen.reload()
    await tableLoadWait

    await screen.getByRole('button', `View ${tableName1}`).click()
    await screen.waitForURL(/\/editor\/\d+\?schema=public$/)

    await screen.getByTestId('table-editor-insert-new-row').click()
    await screen.getByRole('menuitem', 'Insert row', { exact: false }).click()
    await screen.getByTestId(`${columnName}-input`).fill('only in table 1')
    await screen.getByTestId('action-bar-save-row').click()

    await expect(screen.getByText('1 pending change', { exact: false })).toBeVisible()

    // Navigate to table 2 — pending row from table 1 should not appear
    await screen.getByRole('button', `View ${tableName2}`).click()
    await expect(
      screen.getByRole('gridcell', 'only in table 1', { exact: false })
    ).not.toBeVisible()

    // Add a row in table 2
    await screen.getByTestId('table-editor-insert-new-row').click()
    await screen.getByRole('menuitem', 'Insert row', { exact: false }).click()
    await screen.getByTestId(`${columnName}-input`).fill('only in table 2')
    await screen.getByTestId('action-bar-save-row').click()

    // Navigate back to table 1 — pending row from table 2 should not appear
    await screen.getByRole('button', `View ${tableName1}`).click()
    await expect(screen.getByRole('gridcell', 'only in table 1', { exact: false })).toBeVisible()
    await expect(
      screen.getByRole('gridcell', 'only in table 2', { exact: false })
    ).not.toBeVisible()
  })

  test('reverted cell edit clears the pending change', async ({ screen, context, ref }) => {
    const tableName = `${tableNamePrefix}_revert_edit`
    const columnName = 'name'

    await using _ = await withSetupCleanup(
      async () => {
        await createTable(tableName, columnName, [{ name: 'original value' }])
      },
      async () => {
        await dropTable(tableName)
      }
    )

    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await enableQueueOperations(context)
    const tableLoadWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=entity-types-public-'
    )
    await screen.reload()
    await tableLoadWait

    await screen.getByRole('button', `View ${tableName}`).click()
    await screen.waitForURL(/\/editor\/\d+\?schema=public$/)

    await expect(screen.getByRole('gridcell', 'original value', { exact: false })).toBeVisible()

    // Edit the cell to a different value
    const cell = screen.getByRole('gridcell', 'original value', { exact: false })
    await cell.dblclick()

    const editor = screen.getByRole('textbox', /Editor content/)
    await expect(editor).toBeVisible()
    await editor.fill('changed value')
    await screen.keyboard.press('Enter')

    await expect(screen.getByText('1 pending change', { exact: false })).toBeVisible()

    // Edit the cell back to the original value
    const changedCell = screen.getByRole('gridcell', 'changed value', { exact: false })
    await changedCell.dblclick()

    const editor2 = screen.getByRole('textbox', /Editor content/)
    await expect(editor2).toBeVisible()
    await editor2.fill('original value')
    await screen.keyboard.press('Enter')

    // The pending change should be cleared since the value was reverted
    await expect(screen.getByText('pending change', { exact: false })).not.toBeVisible()
  })

  test('editing multiple columns via side panel queues all changes', async ({
    screen,
    context,
    ref,
  }) => {
    const tableName = `${tableNamePrefix}_multi_col`

    await using _ = await withSetupCleanup(
      async () => {
        await query(
          `CREATE TABLE IF NOT EXISTS ${tableName} (
            id bigint generated by default as identity primary key,
            created_at timestamp with time zone null default now(),
            first_name text,
            last_name text
          )`
        )
        await query(`INSERT INTO ${tableName} (first_name, last_name) VALUES ($1, $2)`, [
          'Alice',
          'Smith',
        ])
      },
      async () => {
        await dropTable(tableName)
      }
    )

    await screen.navigate(`/project/${ref}/editor?schema=public`)
    await enableQueueOperations(context)
    const tableLoadWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=entity-types-public-'
    )
    await screen.reload()
    await tableLoadWait

    await screen.getByRole('button', `View ${tableName}`).click()
    await screen.waitForURL(/\/editor\/\d+\?schema=public$/)

    await expect(screen.getByRole('gridcell', 'Alice', { exact: false })).toBeVisible()
    await expect(screen.getByRole('gridcell', 'Smith', { exact: false })).toBeVisible()

    // Right-click to open context menu and edit the row
    const cell = screen.getByRole('gridcell', 'Alice', { exact: false })
    await cell.secondaryTap()
    await screen.getByRole('menuitem', 'Edit row', { exact: false }).click()

    // Update both columns in the side panel
    const firstNameInput = screen.getByTestId('first_name-input')
    await expect(firstNameInput).toBeVisible()
    await firstNameInput.clear()
    await firstNameInput.fill('Bob')

    const lastNameInput = screen.getByTestId('last_name-input')
    await lastNameInput.clear()
    await lastNameInput.fill('Jones')

    await screen.getByTestId('action-bar-save-row').click()

    // Should queue 2 cell edits (one per changed column)
    await expect(screen.getByText('2 pending changes', { exact: false })).toBeVisible()

    // Both values should be optimistically updated in the grid
    await expect(screen.getByRole('gridcell', 'Bob', { exact: false })).toBeVisible()
    await expect(screen.getByRole('gridcell', 'Jones', { exact: false })).toBeVisible()

    // Review the queued operations
    await clickReview(screen)

    const sidePanel = screen.getByRole('dialog')
    await expect(sidePanel.getByText('2 cell edits', { exact: false })).toBeVisible()

    // Save all changes
    await sidePanel.getByRole('button', /^Save/).click()
    await expect(screen.getByText('Changes saved successfully', { exact: false })).toBeVisible()

    // Both columns should reflect the saved values
    await expect(screen.getByRole('gridcell', 'Bob', { exact: false })).toBeVisible()
    await expect(screen.getByRole('gridcell', 'Jones', { exact: false })).toBeVisible()
    await expect(screen.getByRole('gridcell', 'Alice', { exact: false })).not.toBeVisible()
    await expect(screen.getByRole('gridcell', 'Smith', { exact: false })).not.toBeVisible()
  })
})

test.describe('Queue Table Operations - queue identity fixes', () => {
  test('primary-key and column edits to the same row are saved together', async ({
    screen,
    context,
    ref,
  }) => {
    const tableName = `${tableNamePrefix}_pk_col_edit`

    await using _ = await withSetupCleanup(
      async () => {
        await dropTable(tableName)
        await query(
          `CREATE TABLE ${tableName} (
            id bigint primary key,
            name text
          )`
        )
        await query(`INSERT INTO ${tableName} (id, name) VALUES ($1, $2)`, [
          13001,
          'original pk row',
        ])
      },
      async () => {
        await dropTable(tableName)
      }
    )

    await openTableWithQueueOperations({ screen, context }, ref, tableName)

    const originalNameCell = screen.getByRole('gridcell', 'original pk row', { exact: false })
    await expect(
      originalNameCell,
      'Original row should be visible before editing through the row editor'
    ).toBeVisible()

    await originalNameCell.secondaryTap()
    await screen.getByRole('menuitem', 'Edit row', { exact: false }).click()

    const rowEditor = screen.getByTestId('side-panel-row-editor')
    await expect(rowEditor, 'Row editor should open for the selected row').toBeVisible()

    await rowEditor.getByTestId('id-input').fill('13002')
    await rowEditor.getByTestId('name-input').fill('updated pk row')
    await screen.getByTestId('action-bar-save-row').click()

    await expect(
      screen.getByText('2 pending changes', { exact: false }),
      'Editing the primary key and name should queue two cell edits'
    ).toBeVisible()
    await expect(
      screen.getByRole('gridcell', '13002', { exact: false }),
      'Optimistic grid state should show the edited primary key'
    ).toBeVisible()
    await expect(
      screen.getByRole('gridcell', 'updated pk row', { exact: false }),
      'Optimistic grid state should show the edited name'
    ).toBeVisible()

    await clickReview(screen)

    const sidePanel = screen.getByRole('dialog')
    await expect(sidePanel.getByText('Pending changes', { exact: false })).toBeVisible()
    await expect(
      sidePanel.getByText('2 cell edits', { exact: false }),
      'Both queued edits should still be reviewed as cell edits'
    ).toBeVisible()

    const saveWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=operation-queue-save',
      {
        method: 'POST',
      }
    )
    await sidePanel.getByRole('button', /^Save/).click()
    await saveWait
    await expect(
      screen.getByText('Changes saved successfully', { exact: false }),
      'Queue save should complete successfully'
    ).toBeVisible({ timeout: 15000 })

    const rows = await query<{ id: string; name: string }>(
      `SELECT id::text AS id, name FROM ${tableName} ORDER BY id`
    )
    expect(rows).toEqual([{ id: '13002', name: 'updated pk row' }])

    await expect(screen.getByRole('gridcell', 'updated pk row', { exact: false })).toBeVisible()
    await expect(
      screen.getByRole('gridcell', 'original pk row', { exact: false })
    ).not.toBeVisible()
  })

  test('primary-key edits can be reverted before saving', async ({ screen, context, ref }) => {
    const tableName = `${tableNamePrefix}_pk_revert`

    await using _ = await withSetupCleanup(
      async () => {
        await dropTable(tableName)
        await query(
          `CREATE TABLE ${tableName} (
            id bigint primary key,
            name text
          )`
        )
        await query(`INSERT INTO ${tableName} (id, name) VALUES ($1, $2)`, [14001, 'pk revert row'])
      },
      async () => {
        await dropTable(tableName)
      }
    )

    await openTableWithQueueOperations({ screen, context }, ref, tableName)

    const originalIdCell = screen.getByRole('gridcell', '14001')
    await expect(
      originalIdCell,
      'Original primary key should be visible before editing'
    ).toBeVisible()

    await originalIdCell.secondaryTap()
    await screen.getByRole('menuitem', 'Edit row', { exact: false }).click()

    const rowEditor = screen.getByTestId('side-panel-row-editor')
    await expect(rowEditor, 'Row editor should open for the selected row').toBeVisible()
    await rowEditor.getByTestId('id-input').fill('14002')
    await screen.getByTestId('action-bar-save-row').click()

    await expect(
      screen.getByText('1 pending change', { exact: false }),
      'Changing a primary-key cell should queue one pending edit'
    ).toBeVisible()
    await expect(
      screen.getByRole('gridcell', '14002'),
      'Optimistic grid state should show the changed primary key'
    ).toBeVisible()

    await screen.getByRole('gridcell', '14002').secondaryTap()
    await screen.getByRole('menuitem', 'Edit row', { exact: false }).click()

    const revertedRowEditor = screen.getByTestId('side-panel-row-editor')
    await expect(
      revertedRowEditor,
      'Row editor should reopen after the primary key changed'
    ).toBeVisible()
    await revertedRowEditor.getByTestId('id-input').fill('14001')
    await screen.getByTestId('action-bar-save-row').click()

    await expect(
      screen.getByText('pending change', { exact: false }),
      'Reverting the primary key to its original value should clear the queued edit'
    ).not.toBeVisible()
    await expect(screen.getByRole('gridcell', '14001')).toBeVisible()
  })

  test('primary-key edits keep rows distinct when another row takes the old key', async ({
    screen,
    context,
    ref,
  }) => {
    const tableName = `${tableNamePrefix}_pk_take_old`

    await using _ = await withSetupCleanup(
      async () => {
        await dropTable(tableName)
        await query(
          `CREATE TABLE ${tableName} (
            id bigint primary key,
            name text
          )`
        )
        await query(`INSERT INTO ${tableName} (id, name) VALUES ($1, $2), ($3, $4)`, [
          15001,
          'Alice keeps identity',
          15002,
          'Bob takes old key',
        ])
      },
      async () => {
        await dropTable(tableName)
      }
    )

    await openTableWithQueueOperations({ screen, context }, ref, tableName)

    const aliceCell = screen.getByRole('gridcell', 'Alice keeps identity', { exact: false })
    await expect(aliceCell, 'Alice row should be visible before editing').toBeVisible()
    await aliceCell.secondaryTap()
    await screen.getByRole('menuitem', 'Edit row', { exact: false }).click()

    const aliceEditor = screen.getByTestId('side-panel-row-editor')
    await expect(aliceEditor, 'Row editor should open for Alice').toBeVisible()
    await aliceEditor.getByTestId('id-input').fill('15003')
    await screen.getByTestId('action-bar-save-row').click()

    await expect(
      screen.getByText('1 pending change', { exact: false }),
      'Alice primary-key edit should queue one pending change'
    ).toBeVisible()
    await expect(
      screen.getByRole('gridcell', '15003'),
      'Alice row should show the updated primary key in the grid'
    ).toBeVisible()

    const bobCell = screen.getByRole('gridcell', 'Bob takes old key', { exact: false })
    await expect(
      bobCell,
      'Bob row should remain visible after Alice primary-key edit'
    ).toBeVisible()
    await bobCell.secondaryTap()
    await screen.getByRole('menuitem', 'Edit row', { exact: false }).click()

    const bobEditor = screen.getByTestId('side-panel-row-editor')
    await expect(bobEditor, 'Row editor should open for Bob').toBeVisible()
    await bobEditor.getByTestId('id-input').fill('15001')
    await screen.getByTestId('action-bar-save-row').click()

    await expect(
      screen.getByText('2 pending changes', { exact: false }),
      'Both primary-key edits should stay queued against their original rows'
    ).toBeVisible()

    await clickReview(screen)

    const sidePanel = screen.getByRole('dialog')
    await expect(
      sidePanel.getByText('Pending changes', { exact: false }),
      'Review panel should show pending changes before saving primary-key edits'
    ).toBeVisible()
    await expect(
      sidePanel.getByText('2 cell edits', { exact: false }),
      'Review panel should show both primary-key edits as cell edits'
    ).toBeVisible()

    const saveWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=operation-queue-save',
      {
        method: 'POST',
      }
    )
    await sidePanel.getByRole('button', /^Save/).click()
    await saveWait
    await expect(
      screen.getByText('Changes saved successfully', { exact: false }),
      'Saving swapped primary-key edits should show a success toast'
    ).toBeVisible({ timeout: 15000 })

    const rows = await query<{ id: string; name: string }>(
      `SELECT id::text AS id, name FROM ${tableName} ORDER BY id`
    )
    expect(rows).toEqual([
      { id: '15001', name: 'Bob takes old key' },
      { id: '15003', name: 'Alice keeps identity' },
    ])
  })

  test('deleting a newly inserted row removes it from pending changes', async ({
    screen,
    context,
    ref,
  }) => {
    const tableName = `${tableNamePrefix}_pending_del`
    const columnName = 'name'

    await using _ = await withSetupCleanup(
      async () => {
        await createTable(tableName, columnName)
      },
      async () => {
        await dropTable(tableName)
      }
    )

    await openTableWithQueueOperations({ screen, context }, ref, tableName)

    await screen.getByTestId('table-editor-insert-new-row').click()
    await screen.getByRole('menuitem', 'Insert row', { exact: false }).click()
    await screen.getByTestId(`${columnName}-input`).fill('keep pending row')
    await screen.getByTestId('action-bar-save-row').click()

    await screen.getByTestId('table-editor-insert-new-row').click()
    await screen.getByRole('menuitem', 'Insert row', { exact: false }).click()
    await screen.getByTestId(`${columnName}-input`).fill('delete pending row')
    await screen.getByTestId('action-bar-save-row').click()

    await expect(
      screen.getByText('2 pending changes', { exact: false }),
      'Adding two pending rows should queue two pending changes'
    ).toBeVisible()
    await expect(
      screen.getByRole('gridcell', 'keep pending row', { exact: false }),
      'First pending row should be visible before deleting the second row'
    ).toBeVisible()
    await expect(
      screen.getByRole('gridcell', 'delete pending row', { exact: false }),
      'Second pending row should be visible before deletion'
    ).toBeVisible()

    await screen.getByRole('gridcell', 'delete pending row', { exact: false }).secondaryTap()
    await screen.getByRole('menuitem', 'Delete row', { exact: false }).click()

    await expect(
      screen.getByText('1 pending change', { exact: false }),
      'Deleting one pending insert should remove only that row from the queue'
    ).toBeVisible()
    await expect(
      screen.getByRole('gridcell', 'keep pending row', { exact: false }),
      'Remaining pending row should stay visible after deleting the other pending row'
    ).toBeVisible()
    await expect(
      screen.getByRole('gridcell', 'delete pending row', { exact: false }),
      'Deleted pending row should be removed from the grid'
    ).not.toBeVisible()

    await clickReview(screen)

    const sidePanel = screen.getByRole('dialog')
    await expect(
      sidePanel.getByText('Pending changes', { exact: false }),
      'Review panel should show pending changes after deleting one pending row'
    ).toBeVisible()
    await expect(
      sidePanel.getByText('1 row addition', { exact: false }),
      'Review panel should only show the remaining pending row addition'
    ).toBeVisible()
    await expect(
      sidePanel.getByText('delete pending row', { exact: false }),
      'Review panel should not include the deleted pending row'
    ).not.toBeVisible()

    const saveWait = createApiResponseWaiter(
      context,
      'pg-meta',
      ref,
      'query?key=operation-queue-save',
      {
        method: 'POST',
      }
    )
    await sidePanel.getByRole('button', /^Save/).click()
    await saveWait
    await expect(
      screen.getByText('Changes saved successfully', { exact: false }),
      'Saving the remaining pending row should show a success toast'
    ).toBeVisible({ timeout: 15000 })

    const rows = await query<{ name: string }>(`SELECT name FROM ${tableName} ORDER BY name`)
    expect(rows).toEqual([{ name: 'keep pending row' }])
  })
})
