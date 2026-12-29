import { expect } from 'e2e'
import { test } from './support/test.ts'

test.describe('Project', () => {
  test('Can navigate to project home page', async ({ screen, browser, ref }) => {
    await browser.goto(`/project/${ref}`)

    // The home page has 2 variants (classic and new). Both render an H1 heading.
    // Assert on a stable, variant-agnostic selector.
    await expect(screen.getByRole('heading', { level: 1 })).toBeVisible()
  })
})
