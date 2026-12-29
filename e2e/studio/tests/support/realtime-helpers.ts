import { expect } from 'e2e'
import type { WebContext, WebScreen } from '@e2e-dev/web'
import type { Web } from './test.ts'

export async function navigateToRealtimeInspector({ screen }: Web, ref: string) {
  await screen.navigate(`/project/${ref}/realtime/inspector`)
  await expect(screen.getByRole('button', 'Join a channel', { exact: false })).toBeVisible({
    timeout: 30000,
  })
}

export async function joinChannel(screen: WebScreen, channelName: string) {
  await screen.getByRole('button', /Join a channel|Channel:/).click()
  await expect(screen.getByPlaceholder('Enter a channel name', { exact: false })).toBeVisible({
    timeout: 5000,
  })
  await screen.getByPlaceholder('Enter a channel name', { exact: false }).fill(channelName)
  await screen.getByRole('button', 'Listen to channel', { exact: false }).click()
  await expect(screen.getByText('Listening')).toBeVisible({ timeout: 10000 })
}

export async function leaveChannel(screen: WebScreen) {
  await screen.getByRole('button', /Channel:/).click()
  await expect(screen.getByRole('button', 'Leave channel', { exact: false })).toBeVisible({
    timeout: 5000,
  })
  await screen.getByRole('button', 'Leave channel', { exact: false }).click()
  await expect(screen.getByRole('button', 'Join a channel', { exact: false })).toBeVisible({
    timeout: 5000,
  })
}

export async function startListening(screen: WebScreen) {
  const listenButton = screen.getByRole('button', 'Start listening', { exact: false })
  await expect(listenButton).toBeVisible({ timeout: 5000 })
  await listenButton.click()
  await expect(screen.getByText('Listening')).toBeVisible({ timeout: 10000 })
}

export async function stopListening(screen: WebScreen) {
  const stopButton = screen.getByRole('button', 'Stop listening', { exact: false })
  await expect(stopButton).toBeVisible({ timeout: 5000 })
  await stopButton.click()
  await expect(screen.getByRole('button', 'Start listening', { exact: false })).toBeVisible({
    timeout: 5000,
  })
}

export async function openBroadcastModal(screen: WebScreen) {
  const broadcastButton = screen
    .getByRole('status')
    .getByRole('button', 'Broadcast a message', { exact: false })
  await expect(broadcastButton).toBeVisible({ timeout: 5000 })
  await broadcastButton.click()
  await expect(
    screen.getByText('Broadcast a message to all clients', { exact: false })
  ).toBeVisible({ timeout: 5000 })
}

export async function waitForRealtimeMessage(screen: WebScreen, options?: { timeout?: number }) {
  const timeout = options?.timeout ?? 30000
  const gridRow = screen
    .getByRole('row')
    .filter({ hasText: /^\d{4}-\d{2}-\d{2}/ })
    .first()
  await expect(gridRow).toBeVisible({ timeout })
  return gridRow
}

export async function getMessageCount(context: WebContext): Promise<number> {
  const countText = context.screen.locator('text=/Found \\d+ messages/')
  if ((await countText.count()) === 0) {
    const noMessages = context.screen.locator('text=No message found yet')
    if ((await noMessages.count()) > 0) {
      return 0
    }
    const maxMessages = context.screen.locator('text=/showing only the latest 100/')
    if ((await maxMessages.count()) > 0) {
      return 100
    }
    return 0
  }

  const text = await countText.textContent()
  const match = text?.match(/Found (\d+) messages/)
  return match ? parseInt(match[1], 10) : 0
}
