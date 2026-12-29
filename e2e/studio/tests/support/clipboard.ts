import { expect } from 'e2e'
import type { Browser } from '@e2e-dev/web'

export const expectClipboardValue = ({
  browser,
  value,
  exact = false,
  timeout = 2000,
}: {
  browser: Browser
  value: string
  exact?: boolean
  timeout?: number
}) =>
  expect(async () => {
    const clipboard = await browser.evaluate(() => navigator.clipboard.readText())
    if (exact) {
      expect(clipboard).toEqual(value)
    } else {
      expect(clipboard).toContain(value)
    }
  }).toPass({ timeout })
