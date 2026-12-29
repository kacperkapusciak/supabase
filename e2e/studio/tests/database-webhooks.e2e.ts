import { expect, type Screen } from 'e2e'
import type { Web } from './support/test.ts'

import { createTable, dropTable } from '../utils/db/index.js'
import { dismissToastsIfAny } from './support/dismiss-toast.ts'
import { uniqueId, test } from './support/test.ts'

const ensureWebhooksEnabled = async ({ screen, browser }: Web, ref: string) => {
  await browser.goto(`/project/${ref}/integrations/webhooks/overview`)
  // The original "allow you to send real-time data" copy was removed when the
  // webhooks page was migrated to the new integrations UI (PR #44277). Wait
  // on the page-header heading instead — it's rendered whether or not the
  // supabase_functions extension is enabled.
  await expect(screen.getByRole('heading', 'Database Webhooks', { exact: false })).toBeVisible({
    timeout: 30000,
  })

  const enableButton = screen.getByRole('button', 'Enable webhooks', { exact: false })
  if ((await enableButton.count()) > 0) {
    await enableButton.click()
    await expect(screen.getByText('Successfully enabled webhooks', { exact: false })).toBeVisible({
      timeout: 15000,
    })
  }
}

const navigateToWebhooksList = async ({ screen, browser }: Web, ref: string) => {
  await browser.goto(`/project/${ref}/integrations/webhooks/webhooks`)
  await expect(screen.getByPlaceholder('Search for a webhook', { exact: false })).toBeVisible({
    timeout: 30000,
  })
}

const createWebhookViaUI = async (
  { screen, browser }: Web,
  hookName: string,
  tableName: string
) => {
  await screen.getByRole('button', 'Create webhook').click()
  await expect(screen.getByText('Create a new database webhook', { exact: false })).toBeVisible({
    timeout: 10000,
  })

  await browser.locator('input[name="name"]').fill(hookName)

  await screen.getByRole('combobox').filter({ hasText: 'Select a table' }).click()
  await screen.getByRole('option', new RegExp(tableName)).click()

  await browser.locator('#event-INSERT').click()

  await screen
    .getByPlaceholder('http://api.com/path/resource', { exact: false })
    .fill('http://localhost:3000/test-webhook')

  await browser.locator('button[form="edit-hook-panel-form"]').click()
  await expect(
    screen.getByText(`Successfully created new webhook "${hookName}"`, { exact: false })
  ).toBeVisible({
    timeout: 10000,
  })
}

const openWebhookEditor = async ({ screen, browser }: Web, hookName: string) => {
  const webhookText = screen.getByText(hookName)
  const webhookRow = browser.locator('tr').filter({ has: webhookText })
  await webhookRow.getByRole('button').click()
  await screen.getByRole('menuitem', 'Edit hook', { exact: false }).click()
  await expect(screen.getByText(`Update webhook ${hookName}`, { exact: false })).toBeVisible({
    timeout: 10000,
  })
}

const addCustomHeader = async (screen: Screen, name: string, value: string) => {
  await screen.getByRole('button', 'Add header', { exact: false }).click()
  await screen.getByPlaceholder('Header name', { exact: false }).last().fill(name)
  await screen.getByPlaceholder('Header value', { exact: false }).last().fill(value)
}

const deleteWebhookViaUI = async ({ screen, browser }: Web, name: string) => {
  const webhookText = screen.getByText(name)
  const webhookRow = browser.locator('tr').filter({ has: webhookText })
  await webhookRow.getByRole('button').click()

  await screen.getByRole('menuitem', 'Delete hook', { exact: false }).click()

  await expect(
    screen.getByRole('heading', 'Delete database webhook', { exact: false })
  ).toBeVisible()
  await screen.getByPlaceholder('Type in name of webhook', { exact: false }).fill(name)
  await screen.getByRole('button', `Delete ${name}`, { exact: false }).click()

  await expect(screen.getByText(`Successfully deleted ${name}`, { exact: false })).toBeVisible({
    timeout: 10000,
  })
  await expect(webhookRow).not.toBeVisible({ timeout: 10000 })
}

const setupTable = async (tableName: string) => {
  await dropTable(tableName)
  await createTable(tableName, 'data')
}

const uniqueNames = (prefix: string) => {
  const i = uniqueId()
  return { table: `pw_wh_${prefix}_tbl_${i}`, hook: `pw_wh_${prefix}_${i}` }
}

test.describe('Database Webhooks', () => {
  test('can view webhooks list page', async ({ screen, browser, ref }) => {
    await ensureWebhooksEnabled({ screen, browser }, ref)
    await navigateToWebhooksList({ screen, browser }, ref)

    await expect(screen.getByPlaceholder('Search for a webhook', { exact: false })).toBeVisible()
    await expect(screen.getByRole('button', 'Create webhook')).toBeVisible()
  })

  test('can create a new webhook with correct toast message', async ({ screen, browser, ref }) => {
    const { table, hook } = uniqueNames('create')
    await setupTable(table)

    try {
      await ensureWebhooksEnabled({ screen, browser }, ref)
      await navigateToWebhooksList({ screen, browser }, ref)

      await screen.getByRole('button', 'Create webhook').click()
      await expect(screen.getByText('Create a new database webhook', { exact: false })).toBeVisible(
        { timeout: 10000 }
      )

      await browser.locator('input[name="name"]').fill(hook)
      await screen.getByRole('combobox').filter({ hasText: 'Select a table' }).click()
      await screen.getByRole('option', new RegExp(table)).click()
      await browser.locator('#event-INSERT').click()
      await screen
        .getByPlaceholder('http://api.com/path/resource', { exact: false })
        .fill('http://localhost:3000/test-webhook')

      await browser.locator('button[form="edit-hook-panel-form"]').click()

      await expect(
        screen.getByText(`Successfully created new webhook "${hook}"`, { exact: false })
      ).toBeVisible({
        timeout: 10000,
      })

      await expect(screen.getByText(hook)).toBeVisible({ timeout: 10000 })
    } finally {
      await dropTable(table)
    }
  })

  test('can edit a webhook with correct toast message', async ({ screen, browser, ref }) => {
    const { table, hook } = uniqueNames('edit')
    await setupTable(table)

    try {
      await ensureWebhooksEnabled({ screen, browser }, ref)
      await navigateToWebhooksList({ screen, browser }, ref)
      await createWebhookViaUI({ screen, browser }, hook, table)

      const webhookText = screen.getByText(hook)
      const webhookRow = browser.locator('tr').filter({ has: webhookText })
      await webhookRow.getByRole('button').click()

      await screen.getByRole('menuitem', 'Edit hook', { exact: false }).click()

      await expect(screen.getByText(`Update webhook ${hook}`, { exact: false })).toBeVisible({
        timeout: 10000,
      })

      const urlInput = screen.getByPlaceholder('http://api.com/path/resource', { exact: false })
      await urlInput.clear()
      await urlInput.fill('http://localhost:3000/test-webhook-updated')

      await screen.getByRole('button', 'Update webhook', { exact: false }).click()

      await expect(
        screen.getByText(`Successfully updated webhook "${hook}"`, { exact: false })
      ).toBeVisible({
        timeout: 10000,
      })

      await expect(screen.getByText('Webhook not found', { exact: false })).not.toBeVisible()
    } finally {
      await dropTable(table)
    }
  })

  test('preserves webhook URL path and custom headers after editing', async ({
    screen,
    browser,
    ref,
  }) => {
    const { table, hook } = uniqueNames('edit_persist')
    const originalUrl = 'http://localhost:3000/test-webhook'
    const updatedUrl = 'http://localhost:3000/test-webhook-updated/path'
    const headerName = 'X-API-Key'
    const headerValue = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ12'

    await setupTable(table)

    try {
      await ensureWebhooksEnabled({ screen, browser }, ref)
      await navigateToWebhooksList({ screen, browser }, ref)
      await createWebhookViaUI({ screen, browser }, hook, table)

      await openWebhookEditor({ screen, browser }, hook)
      await addCustomHeader(screen, headerName, headerValue)
      await screen.getByRole('button', 'Update webhook', { exact: false }).click()

      await expect(
        screen.getByText(`Successfully updated webhook "${hook}"`, { exact: false })
      ).toBeVisible({
        timeout: 10000,
      })

      await openWebhookEditor({ screen, browser }, hook)
      await expect(
        screen.getByPlaceholder('http://api.com/path/resource', { exact: false })
      ).toHaveValue(originalUrl)
      await expect(screen.getByPlaceholder('Header name', { exact: false }).last()).toHaveValue(
        headerName
      )
      await expect(screen.getByPlaceholder('Header value', { exact: false }).last()).toHaveValue(
        headerValue
      )

      // The second update shows the same toast, so clear the first one before it
      await dismissToastsIfAny(screen)
      await expect(browser.locator('[data-sonner-toast]')).toHaveCount(0)

      const urlInput = screen.getByPlaceholder('http://api.com/path/resource', { exact: false })
      await urlInput.clear()
      await urlInput.fill(updatedUrl)
      await screen.getByRole('button', 'Update webhook', { exact: false }).click()

      await expect(
        screen.getByText(`Successfully updated webhook "${hook}"`, { exact: false })
      ).toBeVisible({
        timeout: 10000,
      })

      await openWebhookEditor({ screen, browser }, hook)
      await expect(
        screen.getByPlaceholder('http://api.com/path/resource', { exact: false })
      ).toHaveValue(updatedUrl)
      await expect(screen.getByPlaceholder('Header name', { exact: false }).last()).toHaveValue(
        headerName
      )
      await expect(screen.getByPlaceholder('Header value', { exact: false }).last()).toHaveValue(
        headerValue
      )
    } finally {
      await dropTable(table)
    }
  })

  test('can delete a webhook with correct toast message', async ({ screen, browser, ref }) => {
    const { table, hook } = uniqueNames('delete')
    await setupTable(table)

    try {
      await ensureWebhooksEnabled({ screen, browser }, ref)
      await navigateToWebhooksList({ screen, browser }, ref)
      await createWebhookViaUI({ screen, browser }, hook, table)

      await deleteWebhookViaUI({ screen, browser }, hook)

      await expect(screen.getByText(`Successfully deleted ${hook}`, { exact: false })).toBeVisible({
        timeout: 10000,
      })

      await expect(screen.getByText(hook)).not.toBeVisible()
    } finally {
      await dropTable(table)
    }
  })
})
