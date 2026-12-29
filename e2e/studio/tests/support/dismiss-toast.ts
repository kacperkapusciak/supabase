import { type Screen } from 'e2e'
import type { Browser } from '@e2e-dev/web'

export const dismissToast = async (browser: Browser) => {
  await browser
    .locator('li.toast')
    .getByRole('button', 'Opt out', { exact: false })
    .waitFor({ state: 'visible' })
  await browser.locator('li.toast').getByRole('button', 'Opt out', { exact: false }).click()
}

export const toKebabCase = (str: string) => str.replace(/([A-Z])/g, '-$1').toLowerCase()

export const dismissToastsIfAny = async (screen: Screen) => {
  const closeButtons = screen.getByRole('button', 'Close toast', { exact: false })
  const count = await closeButtons.count()
  for (let i = 0; i < count; i++) {
    await closeButtons.nth(i).click()
  }
}
