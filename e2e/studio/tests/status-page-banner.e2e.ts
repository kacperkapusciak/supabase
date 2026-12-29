import { expect } from 'e2e'

import { test } from './support/test.ts'

test.describe('StatusPageBanner', () => {
  test('incident banner does not show when no incident flag is set', async ({
    screen,
    browser,
    ref,
  }) => {
    await browser.goto(`/project/${ref}`)

    // Wait for page to load
    await expect(screen.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 15000 })

    // Verify the incident banner is NOT visible (no flag is set)
    const incidentBanner = screen.getByText('We are investigating a technical issue', {
      exact: false,
    })
    await expect(incidentBanner).not.toBeVisible()
  })
})
