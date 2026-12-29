import { expect } from 'e2e'

import { createUserViaUI, deleteUserViaUI, navigateToAuthUsers } from './support/auth-helpers.ts'
import { test } from './support/test.ts'
import { waitForApiResponse } from './support/wait-for-response.ts'

test.describe('auth users list refresh', () => {
  test.beforeEach(async ({ screen, browser, ref }) => {
    await navigateToAuthUsers({ screen, browser }, ref)
  })

  test('should automatically refresh users list after creating a user', async ({
    screen,
    browser,
    ref,
  }) => {
    const testEmail = `test-create-${Date.now()}@example.com`
    const testPassword = 'testpassword123'

    // Create user via UI - this verifies the user appears in the table
    await createUserViaUI({ screen, browser }, ref, testEmail, testPassword)

    // Verify the user details are correct
    const userRow = screen.getByRole('row').filter({ hasText: testEmail })
    await expect(userRow.getByText(testEmail, { exact: false })).toBeVisible()
    await expect(userRow.getByText('Email', { exact: false })).toBeVisible()

    // Clean up: delete the user - this verifies the user is removed from the table
    await deleteUserViaUI({ screen, browser }, ref, testEmail)
  })

  test('should automatically refresh users list after creating multiple users', async ({
    screen,
    browser,
    ref,
  }) => {
    const testUsers = [
      { email: `test-multi-1-${Date.now()}@example.com`, password: 'testpassword123' },
      { email: `test-multi-2-${Date.now()}@example.com`, password: 'testpassword123' },
      { email: `test-multi-3-${Date.now()}@example.com`, password: 'testpassword123' },
    ]

    // Create multiple users - each creation verifies the user appears in the table
    for (const user of testUsers) {
      await createUserViaUI({ screen, browser }, ref, user.email, user.password)
    }

    // Clean up: delete all test users - each deletion verifies the user is removed
    for (const user of testUsers) {
      await deleteUserViaUI({ screen, browser }, ref, user.email)
    }
  })
})

test('should show web3 users as enabled when the matching web3 provider is enabled', async ({
  screen,
  browser,
  ref,
}) => {
  test.skip(
    process.env.IS_PLATFORM !== 'true',
    'Provider enabled status is only resolved in platform mode'
  )

  const userId = '11111111-1111-4111-8111-111111111111'

  await browser.route('**/platform/pg-meta/*/query**', async (route) => {
    const key = new URL(route.request.url).searchParams.get('key')
    if (key !== `user-${userId}`) return route.continue()

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        {
          id: userId,
          email: 'web3-user@example.com',
          phone: null,
          role: 'authenticated',
          aud: 'authenticated',
          created_at: '2025-10-15T10:00:00.000Z',
          updated_at: '2025-10-15T10:05:00.000Z',
          confirmed_at: '2025-10-15T10:01:00.000Z',
          invited_at: null,
          confirmation_sent_at: null,
          last_sign_in_at: '2025-10-15T10:06:00.000Z',
          banned_until: null,
          is_sso_user: false,
          is_anonymous: false,
          providers: ['web3'],
          raw_app_meta_data: {
            provider: 'web3',
            providers: ['web3'],
          },
          raw_user_meta_data: {
            custom_claims: {
              chain: 'solana',
            },
          },
          user_metadata: {},
        },
      ]),
    })
  })

  await browser.route('**/platform/auth/*/config**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        EXTERNAL_WEB3_SOLANA_ENABLED: true,
        INDEX_WORKER_ENSURE_USER_SEARCH_INDEXES_EXIST: false,
        MAILER_OTP_EXP: 0,
      }),
    })
  })

  await browser.goto(`/project/${ref}/auth/users?show=${userId}`)

  const providerRow = browser
    .locator('div[class*="bg-surface-100"]')
    .filter({ has: screen.getByRole('link', 'Configure web3 provider', { exact: false }) })
    .last()

  await expect(providerRow).toContainText('Enabled')
  await expect(providerRow).not.toContainText('Disabled')
})

test('should close the user panel from its close button', async ({ screen, browser, ref }) => {
  const userId = '22222222-2222-4222-8222-222222222222'

  await browser.route('**/platform/pg-meta/*/query**', async (route) => {
    const key = new URL(route.request.url).searchParams.get('key')
    if (key !== `user-${userId}`) return route.continue()

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        {
          id: userId,
          email: 'close-panel@example.com',
          phone: null,
          role: 'authenticated',
          aud: 'authenticated',
          created_at: '2025-10-15T10:00:00.000Z',
          updated_at: '2025-10-15T10:05:00.000Z',
          confirmed_at: '2025-10-15T10:01:00.000Z',
          invited_at: null,
          confirmation_sent_at: null,
          last_sign_in_at: '2025-10-15T10:06:00.000Z',
          banned_until: null,
          is_sso_user: false,
          is_anonymous: false,
          providers: ['email'],
          raw_app_meta_data: { provider: 'email', providers: ['email'] },
          raw_user_meta_data: {},
          user_metadata: {},
        },
      ]),
    })
  })

  await browser.goto(`/project/${ref}/auth/users?show=${userId}`)

  await expect(screen.getByRole('tab', 'Overview', { exact: false })).toBeVisible()

  // The tab list is a positioned sibling that spans the panel's full width, so it
  // will intercept this click unless the button is stacked above it.
  await screen.getByRole('button', 'Close panel', { exact: false }).click()

  await expect(screen.getByRole('tab', 'Overview', { exact: false })).toBeHidden()
  await expect.poll(async () => new URL(await browser.url()).searchParams.get('show')).toBeNull()
})
