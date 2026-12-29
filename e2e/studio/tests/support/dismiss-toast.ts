import type { WebContext, WebScreen } from '@e2e-dev/web'

export const dismissToast = async (context: WebContext) => {
  await context.screen
    .locator('li.toast')
    .getByRole('button', 'Opt out', { exact: false })
    .waitFor({ state: 'visible' })
  await context.screen.locator('li.toast').getByRole('button', 'Opt out', { exact: false }).click()
}

export const toKebabCase = (str: string) => str.replace(/([A-Z])/g, '-$1').toLowerCase()

export const dismissToastsIfAny = async (screen: WebScreen) => {
  const closeButtons = screen.getByRole('button', 'Close toast', { exact: false })
  const count = await closeButtons.count()
  for (let i = 0; i < count; i++) {
    await closeButtons.nth(i).click()
  }
}
