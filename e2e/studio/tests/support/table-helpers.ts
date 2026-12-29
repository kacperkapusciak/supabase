import { expect } from 'e2e'
import type { WebScreen } from '@e2e-dev/web'
import type { Web } from './test.ts'
import { waitForApiResponse } from './wait-for-response.ts'

/**
 * Opens the context menu for a table in the sidebar.
 * Hovers over the table button first to reveal the menu button, then clicks it.
 */
export async function openTableContextMenu(screen: WebScreen, tableName: string) {
  const tableButton = screen.getByRole('button', `View ${tableName}`)
  await tableButton.hover()
  // The menu button appears on hover - wait for it to be visible before clicking
  const menuButton = tableButton.getByRole('button', `More options for ${tableName}`)
  await expect(menuButton).toBeVisible()
  await menuButton.click()
}

/**
 * Deletes a table using its context menu.
 * Checks if the table exists first, navigates to it, and then deletes it with cascade.
 */
export async function deleteTable({ screen, context }: Web, ref: string, tableName: string) {
  const viewLocator = screen.getByRole('button', `View ${tableName}`)
  if ((await viewLocator.count()) === 0) return
  await viewLocator.click()
  await openTableContextMenu(screen, tableName)

  await screen.getByRole('menuitem', 'Delete table', { exact: false }).click()
  await screen.getByRole('checkbox', 'Drop table with cascade?', { exact: false }).click()
  const apiPromise = waitForApiResponse(context, 'pg-meta', ref, 'query?key=table-delete-', {
    method: 'POST',
  })
  const revalidatePromise = waitForApiResponse(context, 'pg-meta', ref, `query?key=entity-types-`)
  await screen.getByRole('button', 'Delete', { exact: false }).click()
  await Promise.all([apiPromise, revalidatePromise])

  await expect(screen.getByTestId('confirm-delete-table-modal')).not.toBeVisible()
}
