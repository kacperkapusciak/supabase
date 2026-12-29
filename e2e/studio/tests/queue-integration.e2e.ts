import { expect, type APIRequest } from 'e2e'
import type { Web } from './support/test.ts'
import { queryAsAdmin } from './support/query-as-admin.ts'

import { ensureExtensions } from './support/extensions.ts'
import { test, withSetupCleanup } from './support/test.ts'

const navigateToQueuesPage = async ({ screen, browser }: Web, ref: string) => {
  await browser.goto(`/project/${ref}/integrations/queues/queues`)
  // Wait for a stable header signal rather than the grid — the grid only
  // renders when at least one queue exists, and an empty list shows an
  // empty-state placeholder instead. Under workers=3 the Studio server
  // doesn't always populate the list fast enough before the assertion,
  // so the test would flake at navigation rather than at the actual
  // assertion. The "Create queue" button is part of the page header and
  // renders unconditionally once the route is mounted.
  await expect(screen.getByRole('button', 'Create queue', { exact: false })).toBeVisible({
    timeout: 30000,
  })
}

const navigateToSingleQueuePage = async (
  { screen, browser }: Web,
  ref: string,
  queueName: string
) => {
  await browser.goto(`/project/${ref}/integrations/queues/queues/${queueName}`)
  await expect(screen.getByRole('grid')).toBeVisible({ timeout: 30000 })
}

const createQueueViaAPI = async (request: APIRequest, ref: string, queueName: string) => {
  await queryAsAdmin(request, ref, `SELECT pgmq.create('${queueName}');`)
}

const deleteQueueViaAPI = async (request: APIRequest, ref: string, queueName: string) => {
  await queryAsAdmin(request, ref, `SELECT pgmq.drop_queue('${queueName}');`)
}

const sendMessageViaAPI = async (
  request: APIRequest,
  ref: string,
  queueName: string,
  payload = '{"key":"value"}'
) => {
  await queryAsAdmin(request, ref, `SELECT pgmq.send('${queueName}', '${payload}', 5);`)
}

// Asserts a queue exists in the UI after creation. CreateQueueSheet calls
// `navigateToUrl` to `/queues/{queueName}` and immediately invokes `onClose()`,
// which clears `?new=true` via nuqs's TanStack adapter. Because both trigger
// router navigations, two end-states are possible:
//   - Navigation wins: the URL ends with /queues/{queueName}.
//   - nuqs's `?new=true` cleanup runs against the list pathname first:
//     the URL stays on the list page, where the new row is visible instead.
// Either signal counts as success — poll until one of them lands.
const expectQueueCreated = async ({ screen, browser }: Web, queueName: string) => {
  await expect
    .poll(
      async () => {
        if ((await browser.url()).includes(`/queues/${queueName}`)) return true
        return await screen.getByRole('row', new RegExp(`\\b${queueName}\\b`)).isVisible()
      },
      { timeout: 15000 }
    )
    .toBe(true)
}

test.describe('Queues Integration', () => {
  test.beforeAll(async () => {
    await ensureExtensions('CREATE EXTENSION IF NOT EXISTS pgmq;')
  })

  test('can view queues page', async ({ screen, browser, ref }) => {
    await navigateToQueuesPage({ screen, browser }, ref)

    await expect(screen.getByRole('button', 'Create queue', { exact: false })).toBeVisible()
    await expect(screen.getByRole('button', 'Refresh', { exact: false })).toBeVisible()
    await expect(screen.getByPlaceholder('Search for a queue', { exact: false })).toBeVisible()
  })

  test('can create a new queue', async ({ screen, browser, request, ref }) => {
    const queueName = 'pw_queue_create'
    await navigateToQueuesPage({ screen, browser }, ref)
    await using _ = await withSetupCleanup(
      async () => {
        // Nothing — the test creates the queue via UI
      },
      async () => {
        await deleteQueueViaAPI(request, ref, queueName)
      }
    )

    await screen.getByRole('button', 'Create queue', { exact: false }).click()

    const dialog = screen.getByRole('dialog')
    await expect(dialog.getByRole('heading', 'Create a new queue', { exact: false })).toBeVisible()

    await dialog.getByRole('textbox').fill(queueName)

    await dialog.getByRole('button', 'Create queue', { exact: false }).click()

    await expect(screen.getByText(/Successfully created queue/)).toBeVisible({ timeout: 10000 })
    await expect(dialog).toBeHidden({ timeout: 10000 })
    await expectQueueCreated({ screen, browser }, queueName)
  })

  test('can create an unlogged queue', async ({ screen, browser, request, ref }) => {
    const queueName = 'pw_queue_create_unlogged'
    await navigateToQueuesPage({ screen, browser }, ref)
    await using _ = await withSetupCleanup(
      async () => {
        // Nothing — the test creates the queue via UI
      },
      async () => {
        await deleteQueueViaAPI(request, ref, queueName)
      }
    )

    await screen.getByRole('button', 'Create queue', { exact: false }).click()

    const dialog = screen.getByRole('dialog')
    await expect(dialog.getByRole('heading', 'Create a new queue', { exact: false })).toBeVisible()

    await dialog.getByRole('textbox').fill(queueName)
    await dialog.getByText('Unlogged queue').click()

    await dialog.getByRole('button', 'Create queue', { exact: false }).click()

    await expect(screen.getByText(/Successfully created queue/)).toBeVisible({ timeout: 10000 })
    await expect(dialog).toBeHidden({ timeout: 10000 })
    await expectQueueCreated({ screen, browser }, queueName)
  })

  test('can delete a queue', async ({ screen, browser, request, ref }) => {
    const queueName = 'pw_queue_delete'
    let shouldCleanup = true
    await using _ = await withSetupCleanup(
      async () => {
        await createQueueViaAPI(request, ref, queueName)
      },
      async () => {
        if (!shouldCleanup) return
        await deleteQueueViaAPI(request, ref, queueName)
      }
    )
    await navigateToSingleQueuePage({ screen, browser }, ref, queueName)

    await screen.getByRole('button', 'Delete queue', { exact: false }).click()
    await expect(screen.getByRole('heading', 'Delete this queue', { exact: false })).toBeVisible()
    await screen.getByPlaceholder('Type in name of queue', { exact: false }).fill(queueName)
    await screen.getByRole('button', `Delete queue ${queueName}`, { exact: false }).click()

    await expect(screen.getByText(/Successfully removed queue/)).toBeVisible({ timeout: 10000 })
    await browser.waitForURL(/.*\/integrations\/queues\/queues$/)
    shouldCleanup = false
  })

  test('can purge messages from a queue', async ({ screen, browser, request, ref }) => {
    const queueName = 'pw_queue_purge'
    await using _ = await withSetupCleanup(
      async () => {
        await createQueueViaAPI(request, ref, queueName)
        await sendMessageViaAPI(request, ref, queueName)
        await sendMessageViaAPI(request, ref, queueName)
      },
      async () => {
        await deleteQueueViaAPI(request, ref, queueName)
      }
    )
    await navigateToSingleQueuePage({ screen, browser }, ref, queueName)

    await screen.getByRole('button', 'Purge messages', { exact: false }).click()
    await expect(screen.getByRole('heading', 'Purge this queue', { exact: false })).toBeVisible()
    await screen.getByPlaceholder('Type in name of queue', { exact: false }).fill(queueName)
    await screen.getByRole('button', `Purge queue ${queueName}`, { exact: false }).click()

    await expect(screen.getByText(/Successfully purged queue/)).toBeVisible({ timeout: 10000 })
  })

  test('can send a test message to a queue', async ({ screen, browser, request, ref }) => {
    const queueName = 'pw_queue_send_msg'
    await using _ = await withSetupCleanup(
      async () => {
        await createQueueViaAPI(request, ref, queueName)
      },
      async () => {
        await deleteQueueViaAPI(request, ref, queueName)
      }
    )
    await navigateToSingleQueuePage({ screen, browser }, ref, queueName)

    await screen.getByRole('button', 'Add message', { exact: false }).first().click()

    const dialog = screen.getByRole('dialog')
    await expect(
      dialog.getByRole('heading', 'Add a message to the queue', { exact: false })
    ).toBeVisible()

    // Submit with default payload '{}' and delay
    await dialog.getByRole('button', 'Add', { exact: false }).click()

    await expect(screen.getByText(/Successfully added a message/)).toBeVisible({ timeout: 10000 })
  })
})
