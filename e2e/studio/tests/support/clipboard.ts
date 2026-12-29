import { expect } from 'e2e'
import type { WebContext } from '@e2e-dev/web'

export const expectClipboardValue = ({
  context,
  value,
  exact = false,
  timeout = 2000,
}: {
  context: WebContext
  value: string
  exact?: boolean
  timeout?: number
}) =>
  expect(async () => {
    const clipboard = await context.screen.evaluate(() => navigator.clipboard.readText())
    if (exact) {
      expect(clipboard).toEqual(value)
    } else {
      expect(clipboard).toContain(value)
    }
  }).toPass({ timeout })
