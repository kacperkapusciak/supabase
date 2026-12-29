import { expect } from 'e2e'

import { test } from './support/test.ts'

test.describe('Connect', () => {
  test('ConnectSheet opens when showConnect=true query param is present', async ({
    screen,
    browser,
    ref,
  }) => {
    // Navigate to project page with showConnect=true query param
    await browser.goto(`/project/${ref}?showConnect=true`)

    // Check that the ConnectSheet is visible
    await expect(
      screen.getByRole('heading', 'Connect to your project', { exact: false })
    ).toBeVisible({
      timeout: 30000,
    })
  })

  test('ConnectSheet closes when dismissed', async ({ screen, browser, ref }) => {
    // Navigate to project page with showConnect=true query param
    await browser.goto(`/project/${ref}?showConnect=true`)

    // Wait for the ConnectSheet to be visible
    await expect(
      screen.getByRole('heading', 'Connect to your project', { exact: false })
    ).toBeVisible({
      timeout: 30000,
    })

    // Close the sheet by pressing Escape
    await browser.keyboard.press('Escape')

    // Verify the sheet is no longer visible
    await expect(
      screen.getByRole('heading', 'Connect to your project', { exact: false })
    ).not.toBeVisible({
      timeout: 10000,
    })

    // Verify the query param is removed from the URL
    await expect(browser).not.toHaveURL(/showConnect=true/)
  })

  test('Connect button in header opens the ConnectSheet', async ({ screen, browser, ref }) => {
    // Navigate to project page without the query param
    await browser.goto(`/project/${ref}`)

    // Wait for the page to load
    await expect(screen.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 30000 })

    // Click the Connect button in the header
    await screen.getByRole('button', 'Connect').click()

    // Verify the ConnectSheet opens
    await expect(
      screen.getByRole('heading', 'Connect to your project', { exact: false })
    ).toBeVisible({
      timeout: 30000,
    })

    // Verify the URL has the showConnect query param
    await expect(browser).toHaveURL(/showConnect=true/)
  })
})

test.describe('Connect Sheet deep linking', () => {
  test('pre-selects framework and variant from URL params', async ({ screen, browser, ref }) => {
    await browser.goto(
      `/project/${ref}?showConnect=true&connectTab=framework&framework=nextjs&using=pages`
    )

    await expect(
      screen.getByRole('heading', 'Connect to your project', { exact: false }),
      'ConnectSheet should open from deep link'
    ).toBeVisible({ timeout: 30000 })

    await expect(
      screen.getByRole('combobox').filter({ hasText: 'Next.js' }),
      'Framework select should show Next.js'
    ).toBeVisible()

    await expect(
      screen.getByRole('combobox').filter({ hasText: 'Pages Router' }),
      'Variant select should show Pages Router'
    ).toBeVisible()
  })

  test('supports legacy frameworks tab alias', async ({ screen, browser, ref }) => {
    await browser.goto(`/project/${ref}?showConnect=true&connectTab=frameworks&framework=nextjs`)

    await expect(
      screen.getByRole('heading', 'Connect to your project', { exact: false }),
      'ConnectSheet should open with legacy tab alias'
    ).toBeVisible({ timeout: 30000 })

    await expect(
      screen.getByRole('combobox').filter({ hasText: 'Next.js' }),
      'Framework select should show Next.js via legacy connectTab alias'
    ).toBeVisible()
  })

  test('pre-selects ORM from URL params', async ({ screen, browser, ref }) => {
    // Use drizzle (non-default) to verify the param takes effect
    await browser.goto(`/project/${ref}?showConnect=true&connectTab=orm&framework=drizzle`)

    await expect(
      screen.getByRole('heading', 'Connect to your project', { exact: false }),
      'ConnectSheet should open from deep link'
    ).toBeVisible({ timeout: 30000 })

    await expect(
      browser.locator('[data-state="checked"]').filter({ hasText: 'Drizzle' }),
      'Drizzle radio should be selected'
    ).toBeVisible()
  })

  test('pre-selects MCP client from URL params', async ({ screen, browser, ref }) => {
    await browser.goto(`/project/${ref}?showConnect=true&connectTab=mcp&mcpClient=goose`)

    await expect(
      screen.getByRole('heading', 'Connect to your project', { exact: false }),
      'ConnectSheet should open from deep link'
    ).toBeVisible({ timeout: 30000 })

    await expect(
      screen.getByRole('combobox').filter({ hasText: 'Goose' }),
      'MCP client select should show Goose'
    ).toBeVisible()
  })

  test('pre-selects direct connection method from URL params', async ({ screen, browser, ref }) => {
    await browser.goto(`/project/${ref}?showConnect=true&connectTab=direct&method=transaction`)

    await expect(
      screen.getByRole('heading', 'Connect to your project', { exact: false }),
      'ConnectSheet should open from deep link'
    ).toBeVisible({ timeout: 30000 })

    await expect(
      browser.locator('[data-state="checked"]').filter({ hasText: 'Transaction pooler' }),
      'Transaction pooler radio should be selected'
    ).toBeVisible()
  })

  test('closing the sheet clears all deep-link params from URL', async ({
    screen,
    browser,
    ref,
  }) => {
    await browser.goto(
      `/project/${ref}?showConnect=true&connectTab=framework&framework=nextjs&using=pages`
    )

    await expect(
      screen.getByRole('heading', 'Connect to your project', { exact: false }),
      'ConnectSheet should open'
    ).toBeVisible({ timeout: 30000 })

    await browser.keyboard.press('Escape')

    await expect(
      screen.getByRole('heading', 'Connect to your project', { exact: false }),
      'ConnectSheet should close'
    ).not.toBeVisible({ timeout: 10000 })

    await expect(browser).not.toHaveURL(/connectTab/)
    await expect(browser).not.toHaveURL(/[?&]framework=/)
    await expect(browser).not.toHaveURL(/using=/)
  })

  test('changing mode clears previous mode params from URL', async ({ screen, browser, ref }) => {
    await browser.goto(`/project/${ref}?showConnect=true&connectTab=framework&framework=nextjs`)

    await expect(
      screen.getByRole('heading', 'Connect to your project', { exact: false }),
      'ConnectSheet should open'
    ).toBeVisible({ timeout: 30000 })

    await expect(browser).toHaveURL(/framework=nextjs/)

    const connectSheet = screen.getByLabel('Connect to your project', { exact: false })
    await connectSheet.getByRole('button', /ORM/).click()

    await expect(browser).not.toHaveURL(/framework=nextjs/)
    await expect(browser).toHaveURL(/connectTab=orm/)
  })
})
