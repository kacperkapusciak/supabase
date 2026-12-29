import { expect } from 'e2e'
import type { WebContext } from '@e2e-dev/web'

import { createTableWithRLS, dropTable } from '../utils/db/queries.js'
import { test, withSetupCleanup } from './support/test.ts'
import { createApiResponseWaiter } from './support/wait-for-response.ts'

/**
 * Helper function to navigate to policies page and wait for it to load
 */
const navigateToPoliciesPage = async (context: WebContext, ref: string) => {
  const wait = createApiResponseWaiter(context, 'pg-meta', ref, 'query?key=policies')
  await context.screen.navigate(`/project/${ref}/database/policies`)
  await wait
}

test.describe('RLS Policies', () => {
  test.describe('Policies Page', () => {
    test('should display policies page correctly', async ({ screen, context, ref }) => {
      const policyTableName = 'pw_rls_policy_test_table'
      await using _ = await withSetupCleanup(
        async () => {
          await createTableWithRLS(policyTableName, 'test')
        },
        async () => {
          await dropTable(policyTableName)
        }
      )
      await navigateToPoliciesPage(context, ref)

      // Check page elements
      await expect(screen.getByRole('heading', 'Policies', { exact: false })).toBeVisible()
      await expect(
        screen.getByText('Manage Row Level Security policies for your tables', { exact: false })
      ).toBeVisible()

      // Check schema selector is present
      await expect(screen.getByRole('combobox', 'Schema public', { exact: false })).toBeVisible()

      // Check search/filter input is present
      await expect(
        screen.getByPlaceholder('Filter tables and policies', { exact: false })
      ).toBeVisible()

      // Check the test table is visible
      await expect(screen.getByText(policyTableName, { exact: false })).toBeVisible()
    })

    test('should filter tables and policies by search', async ({ screen, context, ref }) => {
      const policyTableName = 'pw_rls_policy_filter_table'
      await using _ = await withSetupCleanup(
        async () => {
          await createTableWithRLS(policyTableName, 'test')
        },
        async () => {
          await dropTable(policyTableName)
        }
      )
      await navigateToPoliciesPage(context, ref)

      const searchInput = screen.getByPlaceholder('Filter tables and policies', { exact: false })

      // Search for the test table
      await searchInput.fill(policyTableName)

      // Test table should be visible
      await expect(screen.getByText(policyTableName, { exact: false })).toBeVisible()

      // Clear search
      await searchInput.fill('')
    })

    test('should switch between schemas', async ({ screen, context, ref }) => {
      await navigateToPoliciesPage(context, ref)

      // Click schema selector
      await screen.getByRole('combobox', 'Schema public', { exact: false }).click()

      // Select auth schema
      await screen.getByRole('option', 'auth', { exact: false }).click()

      // Should see auth schema tables
      await expect(screen.getByRole('heading', 'users')).toBeVisible()

      // Switch back to public
      await screen.getByRole('combobox', 'Schema auth', { exact: false }).click()
      await screen.getByRole('option', 'public').click()
      await expect(screen.getByRole('combobox', 'Schema public', { exact: false })).toBeVisible()
    })
  })

  test.describe('Table editor RLS badge', () => {
    test('shows Unrestricted badge when RLS is disabled for public table', async ({
      screen,
      context,
      ref,
    }) => {
      const policyTableName = 'pw_rls_policy_unrestricted_table'
      await using _ = await withSetupCleanup(
        async () => {
          await createTableWithRLS(policyTableName, 'test')
        },
        async () => {
          await dropTable(policyTableName)
        }
      )
      // First, ensure RLS is disabled for the test table via the Policies page
      await navigateToPoliciesPage(context, ref)

      // Wait for the test table row to appear in the policies list
      await expect(
        screen.getByRole('heading', policyTableName),
        'Test table heading should be visible on policies page'
      ).toBeVisible({ timeout: 50000 })

      const toggleRlsButton = screen.getByTestId(`${policyTableName}-toggle-rls`)

      // If RLS is currently enabled, the toggle button label will be "Disable RLS"
      const toggleLabel = (await toggleRlsButton.textContent()) ?? ''
      if (toggleLabel.includes('Disable RLS')) {
        await toggleRlsButton.click()

        // A confirmation modal appears when toggling RLS from the policies page
        await expect(
          screen.getByRole('heading', 'Disable Row Level Security', { exact: false }),
          'RLS disable confirmation modal should appear'
        ).toBeVisible({ timeout: 50000 })
        await expect(
          screen.getByRole('alertdialog'),
          'RLS disable confirmation should explain the access risk'
        ).toContainText(
          'This table will become publicly readable and writable. Anyone can view, add, update, or delete data in this table, and existing RLS policies will no longer apply.'
        )
        await expect(
          screen
            .locator('[role=\"alertdialog\"] span.font-medium.text-foreground')
            .filter({ hasText: 'Anyone can view, add, update, or delete data in this table' }),
          'Key risk phrase should be visually emphasized'
        ).toBeVisible()
        await expect(
          screen.getByRole('alertdialog').getByRole('link', 'Learn more', { exact: false })
        ).toHaveAttribute(
          'href',
          'https://supabase.com/docs/guides/database/postgres/row-level-security'
        )

        // Confirm disabling RLS
        await screen.getByRole('button', 'Disable RLS', { exact: false }).click()

        // After confirming, the toggle button text should change to "Enable RLS"
        await expect(
          toggleRlsButton,
          'Toggle should switch to "Enable RLS" after disabling RLS'
        ).toHaveText(/Enable RLS/, { timeout: 50000 })
      }

      // Navigate to the table editor for the public schema so we can see the sidebar badge
      await screen.navigate(`/project/${ref}/editor?schema=public`)

      // In the table sidebar, the test table should have an "Unrestricted" badge
      const tableRow = screen.getByRole('button', `View ${policyTableName}`, { exact: false })
      await expect(
        tableRow,
        'Test table should be visible in the table editor sidebar'
      ).toBeVisible({ timeout: 50000 })

      const unrestrictedBadge = tableRow.getByText('Unrestricted')
      await expect(
        unrestrictedBadge,
        'Unrestricted badge should be visible for public tables with RLS disabled'
      ).toBeVisible({ timeout: 50000 })

      // Hover the badge to verify the tooltip explains the risk
      await unrestrictedBadge.hover()
      await expect(
        screen.getByText(
          /This table can be accessed by anyone via the Data API as RLS is disabled/i
        ),
        'Tooltip should describe unrestricted public access when RLS is disabled'
      ).toBeVisible({ timeout: 10000 })
    })
  })

  test.describe('Create RLS Policy', () => {
    test('should create a SELECT policy successfully', async ({ screen, context, ref }) => {
      const policyTableName = 'pw_rls_policy_select_table'
      const policySelectName = 'pw_test_select_policy'
      await using _ = await withSetupCleanup(
        async () => {
          await createTableWithRLS(policyTableName, 'test')
        },
        async () => {
          await dropTable(policyTableName)
        }
      )
      await navigateToPoliciesPage(context, ref)

      // Find the test table and click "Create policy"
      await screen.getByTestId(`${policyTableName}-create-policy`).click()

      // Wait for dialog to open
      await expect(
        screen.getByRole('heading', 'Create a new Row Level Security policy', { exact: false }),
        'Policy creation dialog should open'
      ).toBeVisible()

      // Hide the sidebar tools
      await screen.getByText('Hide tools', { exact: false }).click()

      // Fill in policy name
      await screen.getByRole('textbox', 'Policy Name', { exact: false }).fill(policySelectName)

      // Verify the table is already selected (should be the table we clicked from)
      await expect(
        screen.getByRole('button', `public.${policyTableName}`, { exact: false })
      ).toBeVisible()

      // SELECT should be selected by default
      await expect(screen.getByRole('radio', 'SELECT', { exact: false })).toBeChecked()

      // Fill in USING clause - allow all access
      await screen.getByRole('textbox', /Editor content/i).focus()
      await screen.keyboard.type('true')

      // Save policy
      await screen.getByRole('button', 'Save policy', { exact: false }).click()

      // Wait for success message
      await expect(
        screen.getByText('Successfully created new policy', { exact: false }),
        'Policy creation success message should be visible'
      ).toBeVisible({ timeout: 50000 })

      // Verify policy appears in the list
      await expect(screen.getByRole('button', policySelectName)).toBeVisible()

      // Verify policy details
      const policyCode = screen.locator(`tr:has-text("${policySelectName}") code`)
      await expect(policyCode.filter({ hasText: /^SELECT$/ })).toBeVisible()
      await expect(policyCode.filter({ hasText: /^public$/ })).toBeVisible()
    })

    test('should create an INSERT policy with authenticated role', async ({
      screen,
      context,
      ref,
    }) => {
      const policyTableName = 'pw_rls_policy_insert_table'
      const policyInsertName = 'pw_test_insert_policy'
      await using _ = await withSetupCleanup(
        async () => {
          await createTableWithRLS(policyTableName, 'test')
        },
        async () => {
          await dropTable(policyTableName)
        }
      )
      await navigateToPoliciesPage(context, ref)

      // Open create policy dialog
      await screen.getByTestId(`${policyTableName}-create-policy`).click()

      await expect(
        screen.getByRole('heading', 'Create a new Row Level Security policy', { exact: false })
      ).toBeVisible()

      // Hide the sidebar tools
      await screen.getByText('Hide tools', { exact: false }).click()

      // Fill in policy name
      await screen.getByRole('textbox', 'Policy Name', { exact: false }).fill(policyInsertName)

      // Select INSERT command
      await screen.getByRole('radio', 'INSERT', { exact: false }).click()

      // Select target role - authenticated
      await screen.getByRole('combobox', 'Target Roles', { exact: false }).click()
      await screen.getByRole('option', 'authenticated', { exact: false }).click()

      // Close the dropdown
      await screen.keyboard.press('Escape')

      // Fill in WITH CHECK clause - allow all inserts
      await screen.getByRole('textbox', /Editor content/i).focus()
      await screen.keyboard.type('true')

      // Save policy
      await screen.getByRole('button', 'Save policy', { exact: false }).click()

      // Wait for success
      await expect(
        screen.getByText('Successfully created new policy', { exact: false })
      ).toBeVisible({
        timeout: 50000,
      })

      // Verify policy appears with correct details
      await expect(screen.getByRole('button', policyInsertName)).toBeVisible()
      const policyCode = screen.locator(`tr:has-text("${policyInsertName}") code`)
      await expect(policyCode.filter({ hasText: /^INSERT$/ })).toBeVisible()
      await expect(policyCode.filter({ hasText: /^authenticated$/ })).toBeVisible()
    })

    test('should create an UPDATE policy with custom condition', async ({
      screen,
      context,
      ref,
    }) => {
      const policyTableName = 'pw_rls_policy_update_table'
      const policyUpdateName = 'pw_test_update_policy'
      await using _ = await withSetupCleanup(
        async () => {
          await createTableWithRLS(policyTableName, 'test')
        },
        async () => {
          await dropTable(policyTableName)
        }
      )
      await navigateToPoliciesPage(context, ref)

      // Open create policy dialog
      await screen.getByTestId(`${policyTableName}-create-policy`).click()

      await expect(
        screen.getByRole('heading', 'Create a new Row Level Security policy', { exact: false })
      ).toBeVisible()

      // Hide the sidebar tools
      await screen.getByText('Hide tools', { exact: false }).click()

      // Fill in policy name
      await screen.getByRole('textbox', 'Policy Name', { exact: false }).fill(policyUpdateName)

      // Select UPDATE command
      await screen.getByRole('radio', 'UPDATE', { exact: false }).click()

      // Select authenticated role
      await screen.getByRole('combobox', 'Target Roles', { exact: false }).click()
      await screen.getByRole('option', 'authenticated', { exact: false }).click()
      await screen.keyboard.press('Escape')

      await screen
        .getByRole('textbox', /Editor content/i)
        .nth(0)
        .focus()
      await screen.keyboard.type('true')
      // Fill in USING clause (UPDATE has both USING and WITH CHECK editors, so use first)
      await screen
        .getByRole('textbox', /Editor content/i)
        .nth(1)
        .focus()
      await screen.keyboard.type('true')

      // Save policy
      await screen.getByRole('button', 'Save policy', { exact: false }).click()

      // Wait for success
      await expect(
        screen.getByText('Successfully created new policy', { exact: false })
      ).toBeVisible({
        timeout: 50000,
      })

      // Verify policy appears
      await expect(screen.getByRole('button', policyUpdateName)).toBeVisible()
      const policyCode = screen.locator(`tr:has-text("${policyUpdateName}") code`)
      await expect(policyCode.filter({ hasText: /^UPDATE$/ })).toBeVisible()
    })

    test('should create a DELETE policy', async ({ screen, context, ref }) => {
      const policyTableName = 'pw_rls_policy_delete_table'
      const policyDeleteName = 'pw_test_delete_policy'
      await using _ = await withSetupCleanup(
        async () => {
          await createTableWithRLS(policyTableName, 'test')
        },
        async () => {
          await dropTable(policyTableName)
        }
      )
      await navigateToPoliciesPage(context, ref)

      // Open create policy dialog
      await screen.getByTestId(`${policyTableName}-create-policy`).click()

      await expect(
        screen.getByRole('heading', 'Create a new Row Level Security policy', { exact: false })
      ).toBeVisible()

      // Hide the sidebar tools
      await screen.getByText('Hide tools', { exact: false }).click()

      // Fill in policy name
      await screen.getByRole('textbox', 'Policy Name', { exact: false }).fill(policyDeleteName)

      // Select DELETE command
      await screen.getByRole('radio', 'DELETE', { exact: false }).click()

      // Select authenticated role
      await screen.getByRole('combobox', 'Target Roles', { exact: false }).click()
      await screen.getByRole('option', 'authenticated', { exact: false }).click()
      await screen.keyboard.press('Escape')

      // Fill in USING clause
      await screen.getByRole('textbox', /Editor content/i).focus()
      await screen.keyboard.type('true')

      // Save policy
      await screen.getByRole('button', 'Save policy', { exact: false }).click()

      // Wait for success
      await expect(
        screen.getByText('Successfully created new policy', { exact: false })
      ).toBeVisible({
        timeout: 50000,
      })

      // Verify policy appears
      await expect(screen.getByRole('button', policyDeleteName)).toBeVisible()
      const policyCode = screen.locator(`tr:has-text("${policyDeleteName}") code`)
      await expect(policyCode.filter({ hasText: /^DELETE$/ })).toBeVisible()
    })

    test('should cancel policy creation', async ({ screen, context, ref }) => {
      const policyTableName = 'pw_rls_policy_cancel_table'
      await using _ = await withSetupCleanup(
        async () => {
          await createTableWithRLS(policyTableName, 'test')
        },
        async () => {
          await dropTable(policyTableName)
        }
      )
      await navigateToPoliciesPage(context, ref)

      // Open create policy dialog
      await screen.getByTestId(`${policyTableName}-create-policy`).click()

      await expect(
        screen.getByRole('heading', 'Create a new Row Level Security policy', { exact: false })
      ).toBeVisible()

      // Fill in some data
      await screen.getByRole('textbox', 'Policy Name', { exact: false }).fill('policy_to_cancel')

      // Click cancel
      await screen.getByRole('button', 'Cancel').click()

      // Dialog should close
      await expect(
        screen.getByRole('heading', 'Create a new Row Level Security policy', { exact: false })
      ).not.toBeVisible()
    })
  })
})
