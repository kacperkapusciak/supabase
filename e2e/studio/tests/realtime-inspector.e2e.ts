import { expect } from 'e2e'

import {
  getMessageCount,
  joinChannel,
  leaveChannel,
  navigateToRealtimeInspector,
  openBroadcastModal,
  startListening,
  stopListening,
  waitForRealtimeMessage,
} from './support/realtime-helpers.ts'
import { test } from './support/test.ts'

test.describe('Realtime Inspector', () => {
  test.beforeEach(async ({ screen, browser, ref }) => {
    // `navigateToRealtimeInspector` already waits for "Join a channel" to be
    // visible, which only renders once the project settings have loaded. A
    // separate `waitForResponse(/settings/)` registered here is both redundant
    // and racy: settings is a one-shot, non-refetching request, so under the
    // faster TanStack render it resolves before this listener attaches and the
    // wait hangs until the test timeout. The UI assertion is the real gate.
    await navigateToRealtimeInspector({ screen, browser }, ref)
  })

  test.describe('Basic Inspector UI', () => {
    test('inspector page loads correctly with empty state', async ({ screen }) => {
      await expect(screen.getByRole('button', 'Join a channel', { exact: false })).toBeVisible()

      const startButton = screen.getByRole('button', 'Start listening', { exact: false })
      await expect(startButton).toBeVisible()
      await expect(startButton).toBeDisabled()

      await expect(screen.getByText('Create realtime experiences', { exact: false })).toBeVisible()
    })

    test('channel selection popover opens and works', async ({ screen, browser }) => {
      await screen.getByRole('button', 'Join a channel', { exact: false }).click()

      await expect(screen.getByPlaceholder('Enter a channel name', { exact: false })).toBeVisible({
        timeout: 5000,
      })
      await expect(screen.getByRole('button', 'Listen to channel', { exact: false })).toBeVisible()
      await expect(screen.getByText('Is channel private?', { exact: false })).toBeVisible()

      await browser.keyboard.press('Escape')
    })

    test('can join and leave a channel', async ({ screen }) => {
      const testChannelName = 'pw_realtime_test_channel_join_leave'
      await joinChannel(screen, testChannelName)

      await expect(screen.getByText('Listening')).toBeVisible({ timeout: 10000 })
      await expect(
        screen.getByRole('button', `Channel: ${testChannelName}`, { exact: false })
      ).toBeVisible()

      await leaveChannel(screen)

      await expect(screen.getByRole('button', 'Join a channel', { exact: false })).toBeVisible()
    })

    test('start/stop listening button works', async ({ screen }) => {
      const testChannelName = 'pw_realtime_test_channel_listening'
      await joinChannel(screen, testChannelName)

      await expect(screen.getByText('Listening')).toBeVisible({ timeout: 10000 })
      await expect(screen.getByRole('button', 'Stop listening', { exact: false })).toBeVisible()

      await stopListening(screen)

      await expect(screen.getByRole('button', 'Start listening', { exact: false })).toBeVisible()
      await expect(screen.getByText('Listening')).not.toBeVisible()

      await startListening(screen)

      await expect(screen.getByText('Listening')).toBeVisible({ timeout: 10000 })

      await leaveChannel(screen)
    })
  })

  test.describe('Broadcast Messages', () => {
    test('broadcast messages appear in the UI when listening', async ({ screen, browser }) => {
      const testChannelName = 'pw_realtime_test_channel_broadcast_ui'
      await joinChannel(screen, testChannelName)

      await expect(screen.getByText('Listening')).toBeVisible({ timeout: 10000 })

      await openBroadcastModal(screen)
      await screen.getByRole('button', 'Confirm', { exact: false }).click()

      await expect(
        screen.getByText('Successfully broadcasted message', { exact: false })
      ).toBeVisible({
        timeout: 10000,
      })

      const messageRow = await waitForRealtimeMessage(screen, { timeout: 30000 })
      await expect(messageRow).toBeVisible()

      const count = await getMessageCount(browser)
      expect(count).toBeGreaterThanOrEqual(1)

      await leaveChannel(screen)
    })

    test('clicking broadcast message shows detail panel', async ({ screen }) => {
      const testChannelName = 'pw_realtime_test_channel_broadcast_details'
      await joinChannel(screen, testChannelName)

      await openBroadcastModal(screen)
      await screen.getByRole('button', 'Confirm', { exact: false }).click()
      await expect(
        screen.getByText('Successfully broadcasted message', { exact: false })
      ).toBeVisible()
      await expect(
        screen.getByText('Broadcast a message to all clients', { exact: false })
      ).not.toBeVisible()
      await waitForRealtimeMessage(screen, { timeout: 30000 })

      const messageRow = screen.getByRole('row').filter({ hasText: 'broadcast' }).first()
      await expect(messageRow).toBeVisible()
      // The message cell renders the full (untruncated) JSON, so the data-grid
      // row is far wider than its column and its geometric center sits under the
      // always-present detail panel — a default center-click is intercepted by
      // that panel. Click the timestamp text instead: it's at the row's left,
      // always inside the visible grid viewport, and still triggers the row's
      // onClick that opens the detail panel.
      await messageRow
        .getByText(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)
        .first()
        .click()

      await expect(screen.getByText('Timestamp', { exact: false })).toBeVisible()

      await leaveChannel(screen)
    })

    test('broadcast modal validates JSON payload', async ({ screen, browser }) => {
      const testChannelName = 'pw_realtime_test_channel_broadcast_json'
      await joinChannel(screen, testChannelName)

      await openBroadcastModal(screen)

      await screen.getByRole('textbox', /Editor content/i).focus()
      await browser.keyboard.press('ControlOrMeta+KeyA')
      await browser.keyboard.type('{ invalid json }')

      await screen.getByRole('button', 'Confirm', { exact: false }).click()

      await expect(screen.getByText('Please provide a valid JSON', { exact: false })).toBeVisible({
        timeout: 5000,
      })

      await screen.getByRole('button', 'Cancel', { exact: false }).click()

      await leaveChannel(screen)
    })
  })

  test.describe('Message Display', () => {
    test('messages counter shows correct count', async ({ screen, browser }) => {
      await joinChannel(screen, `pw_realtime_test_channel_counter`)

      const initialCount = await getMessageCount(browser)

      await openBroadcastModal(screen)
      await screen.getByRole('button', 'Confirm', { exact: false }).click()
      await expect(
        screen.getByText('Successfully broadcasted message', { exact: false })
      ).toBeVisible({
        timeout: 10000,
      })

      await waitForRealtimeMessage(screen, { timeout: 30000 })

      const newCount = await getMessageCount(browser)
      expect(newCount).toBeGreaterThan(initialCount)

      await leaveChannel(screen)
    })
  })
})
