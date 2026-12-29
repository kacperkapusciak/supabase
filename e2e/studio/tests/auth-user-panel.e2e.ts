import { expect } from 'e2e'

import { createUserViaUI, deleteUserViaUI, navigateToAuthUsers } from './support/auth-helpers.ts'
import { expectClipboardValue } from './support/clipboard.ts'
import { test } from './support/test.ts'

test('user details support copying fields and raw JSON with mouse and keyboard', async ({
  screen,
  browser,
  ref,
}) => {
  const email = `test-user-panel-${Date.now()}@example.com`
  await navigateToAuthUsers({ screen, browser }, ref)

  try {
    await createUserViaUI({ screen, browser }, ref, email, 'testpassword123')
    await screen.getByRole('row').filter({ hasText: email }).getByText(email).click()
    const overview = screen.getByRole('tabpanel', 'Overview', { exact: false })
    const emailField = overview.getByRole('button', `Email ${email}`)
    await expect(emailField, 'User overview should show a copyable email field').toBeVisible()
    const copyEmail = screen.getByRole('menuitem', 'Copy Email')
    await emailField.focus()
    await browser.keyboard.press('Enter')
    await expect(copyEmail, 'Keyboard activation should open the email copy action').toBeVisible()
    await copyEmail.press('Enter')
    await expectClipboardValue({ browser, value: email })
    await expect(copyEmail, 'Keyboard copying should close the email menu').not.toBeVisible()
    await emailField.click()
    await copyEmail.click()
    await expectClipboardValue({ browser, value: email })

    await expect(copyEmail, 'Mouse copying should close the email menu').not.toBeVisible()
    await screen.getByRole('tab', 'Raw JSON', { exact: false }).focus()
    await browser.keyboard.press('Enter')
    const rawPanel = screen.getByRole('tabpanel', 'Raw JSON', { exact: false })
    await expect(rawPanel, 'Raw JSON should include the selected user').toContainText(email)
    await rawPanel.getByRole('button', 'Copy user as JSON', { exact: false }).click()
    await expectClipboardValue({ browser, value: `"email": "${email}"` })
    await browser.keyboard.press('Escape')
    await expect(rawPanel, 'Escape should close the user details panel').not.toBeVisible()
  } finally {
    {
      await navigateToAuthUsers({ screen, browser }, ref)
      const loadedUsers = screen
        .getByRole('gridcell')
        .first()
        .or(screen.getByText('No users in your project'))
      await expect(
        loadedUsers,
        'Cleanup should wait for users or the loaded empty state'
      ).toBeVisible()
      const userRow = screen.getByRole('row').filter({ hasText: email })
      if ((await userRow.count()) > 0) {
        await deleteUserViaUI({ screen, browser }, ref, email)
      }
    }
  }
})
