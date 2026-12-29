import { expect } from 'e2e'
import type { Web } from './test.ts'
import { waitForApiResponse } from './wait-for-response.ts'

export const createUserViaUI = async (
  { screen, context }: Web,
  ref: string,
  email: string,
  password: string
) => {
  // Open the Add user dropdown
  await screen.getByRole('button', 'Add user', { exact: false }).click()

  // Click "Create new user"
  await screen.getByRole('menuitem', 'Create new user', { exact: false }).click()

  // Wait for dialog to be visible
  await expect(screen.getByRole('dialog', 'Create a new user', { exact: false })).toBeVisible()

  // Fill in email
  await screen.getByRole('textbox', 'user@example.com', { exact: false }).fill(email)

  // Fill in password
  await screen.getByRole('textbox', '••••••••', { exact: false }).fill(password)

  // Verify that "Auto Confirm User?" is checked by default
  await expect(screen.getByRole('checkbox', 'Auto Confirm User?', { exact: false })).toBeChecked()

  // Set up API waiters BEFORE clicking the button to avoid race conditions
  const createUserPromise = waitForApiResponse(context, 'platform/auth', ref, 'users', {
    method: 'POST',
  })
  const usersListPromise = waitForApiResponse(context, 'platform/pg-meta', ref, 'query?key=')

  // Click "Create user"
  await screen.getByRole('button', 'Create user', { exact: false }).click()

  // Wait for both API calls to complete
  await Promise.all([createUserPromise, usersListPromise])

  // Verify the user appears in the table
  const userRow = screen.getByRole('row').filter({ hasText: email })
  await expect(
    userRow,
    `User row with email ${email} should be visible after creation`
  ).toBeVisible({ timeout: 10_000 })
}

export const deleteUserViaUI = async ({ screen, context }: Web, ref: string, email: string) => {
  // Find the user row by email and click the checkbox
  const userRow = screen.getByRole('row').filter({ hasText: email })
  await expect(userRow, `User row with email ${email} should be visible`).toBeVisible()

  // Click the checkbox to select the user
  await userRow.getByRole('checkbox').first().click()

  // Click "Delete 1 users" button
  await screen.getByRole('button', 'Delete 1 users', { exact: false }).click()

  // Wait for confirmation dialog
  await expect(
    screen.getByRole('dialog', 'Confirm to delete 1 user', { exact: false })
  ).toBeVisible()

  // Set up API waiters BEFORE clicking the delete button
  const deleteUserPromise = waitForApiResponse(context, 'platform/auth', ref, 'users/', {
    method: 'DELETE',
  })
  const usersListPromise = waitForApiResponse(context, 'platform/pg-meta', ref, 'query?key=')

  // Confirm deletion
  await screen.getByRole('button', 'Delete', { exact: false }).click()

  // Wait for both API calls to complete
  await Promise.all([deleteUserPromise, usersListPromise])

  // Verify the user is removed from the table
  await expect
    .poll(
      async () => {
        return await userRow.count()
      },
      {
        message: `User row with email ${email} should be removed after deletion`,
        timeout: 10_000,
      }
    )
    .toBe(0)
}

export const navigateToAuthUsers = async ({ screen, context }: Web, ref: string) => {
  const userListResponse = waitForApiResponse(context, 'platform/pg-meta', ref, 'query?key=')
  await screen.navigate(`/project/${ref}/auth/users`)

  // Wait for the page to load by checking for the "Users" heading
  await expect(screen.getByRole('heading', 'Users', { level: 1, exact: false })).toBeVisible()

  // Wait for initial users list to load
  await userListResponse
}
