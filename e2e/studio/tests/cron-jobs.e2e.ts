import { expect, type APIRequest } from 'e2e'
import type { Browser } from '@e2e-dev/web'
import type { Web } from './support/test.ts'
import { queryAsAdmin } from './support/query-as-admin.ts'

import { query } from '../utils/db/client.js'
import { ensureExtensions } from './support/extensions.ts'
import { test, withSetupCleanup } from './support/test.ts'

type CronJobRow = { jobid: number; schedule: string }

/**
 * Helper to navigate to the cron overview page
 */
const navigateToCronOverview = async (browser: Browser, ref: string) => {
  await browser.goto(`/project/${ref}/integrations/cron/overview`)
}

/**
 * Helper to navigate to the cron jobs page and wait for it to load.
 * Assumes pg_cron is already enabled.
 */
const navigateToCronJobsPage = async ({ screen, browser }: Web, ref: string) => {
  await browser.goto(`/project/${ref}/integrations/cron/jobs`)
  await expect(screen.getByRole('grid')).toBeVisible({ timeout: 30000 })
}

const createJobViaAPI = async (request: APIRequest, ref: string, jobName: string) => {
  // Make the request in the page context so that the job belongs to supabase_admin
  // Otherwise, tests that edit or delete jobs would fail
  await queryAsAdmin(
    request,
    ref,
    `select cron.schedule('${jobName}', '*/30 * * * *', $$select 'test';$$);`
  )
}

const deleteJobViaAPI = async (request: APIRequest, ref: string, jobName: string) => {
  // Make the request in the page context so that the it can delete jobs that belongs to supabase_admin
  await queryAsAdmin(request, ref, `select cron.unschedule('${jobName}');`)
}

// Creates a cron job with an empty name (as can happen when a job is scheduled directly via SQL)
// and returns its generated jobid. Such jobs can only be referenced by id, not name.
const createUnnamedJobViaAPI = async (
  request: APIRequest,
  ref: string,
  command: string
): Promise<number> => {
  const rows = await queryAsAdmin<{ jobid: number }>(
    request,
    ref,
    `select cron.schedule('', '*/30 * * * *', $$${command}$$) as jobid;`
  )
  return rows[0].jobid
}

const unscheduleJobByIdViaAPI = async (request: APIRequest, ref: string, jobId: number) => {
  await queryAsAdmin(request, ref, `select cron.unschedule(${jobId});`)
}

// Mirrors CRON_CLEANUP_JOB_NAME in @supabase/pg-meta (not a dependency of this package).
// The name is hardcoded in the product, so tests touching the cleanup feature contend on
// this single global name.
const CLEANUP_JOB_NAME = 'delete-job-run-details'

// Runs in the page context (supabase_admin) because cron.unschedule by name only finds jobs
// the calling role can manage, and the UI schedules the job as supabase_admin. Deletes
// tolerantly since the job may or may not exist.
const unscheduleCleanupJobIfExists = async (request: APIRequest, ref: string) => {
  await queryAsAdmin(
    request,
    ref,
    `do $$ begin
        if exists (select 1 from cron.job where jobname = '${CLEANUP_JOB_NAME}') then
          perform cron.unschedule('${CLEANUP_JOB_NAME}');
        end if;
      end $$;`
  )
}

test.describe('Cron Jobs', () => {
  test.beforeAll(async () => {
    await ensureExtensions('create extension if not exists pg_cron schema pg_catalog;')
    // The Create cron job sheet renders extra <code>pg_net</code> hints when pg_net is missing,
    // which makes the `getByRole('code')` editor locator ambiguous. The CLI v3 stack no longer
    // ships with pg_net installed.
    await ensureExtensions('create extension if not exists pg_net schema extensions;')
  })
  test.describe('Cron Jobs Integration', () => {
    test.describe('Cron Jobs CRUD Operations', () => {
      test('can view cron jobs page', async ({ screen, browser, ref }) => {
        await navigateToCronJobsPage({ screen, browser }, ref)

        // Verify the page elements
        await expect(screen.getByRole('button', 'Create job', { exact: false })).toBeVisible()
        await expect(screen.getByRole('button', 'Refresh', { exact: false })).toBeVisible()
        await expect(screen.getByPlaceholder('Search for a job', { exact: false })).toBeVisible()
      })

      test('can create a new cron job', async ({ screen, browser, request, ref }) => {
        const cronJobName = 'pw_cron_create_job'
        await navigateToCronJobsPage({ screen, browser }, ref)
        await using _ = await withSetupCleanup(
          async () => {
            // Nothing
          },
          async () => {
            await deleteJobViaAPI(request, ref, cronJobName)
          }
        )

        // Click create job button
        await screen.getByRole('button', 'Create job', { exact: false }).click()

        // Wait for the dialog to open
        await expect(
          screen.getByRole('heading', 'Create a new cron job', { exact: false })
        ).toBeVisible()

        // Fill in job name using the input name attribute
        await browser.locator('input[name="name"]').fill(cronJobName)

        // Click the "Every minute" preset button to set schedule
        await screen.getByRole('button', 'Every minute', { exact: false }).click()

        // Fill in the SQL command using the Monaco editor
        await browser.locator('.monaco-editor').click()
        await screen.getByRole('textbox', /Editor content/).fill("SELECT 'test';")

        // Save the job
        await screen.getByRole('button', 'Create cron job', { exact: false }).click()

        // Wait for success toast
        await expect(screen.getByText(/Successfully created cron job/)).toBeVisible({
          timeout: 10000,
        })

        // Verify the job appears in the list
        await expect(screen.getByRole('row', new RegExp(cronJobName))).toBeVisible()
      })

      test('can search for cron jobs', async ({ screen, browser, request, ref }) => {
        const cronJobName = 'pw_cron_search_job'
        await using _ = await withSetupCleanup(
          async () => {
            await createJobViaAPI(request, ref, cronJobName)
          },
          async () => {
            await deleteJobViaAPI(request, ref, cronJobName)
          }
        )
        await navigateToCronJobsPage({ screen, browser }, ref)

        // Search for the test job
        const searchInput = screen.getByPlaceholder('Search for a job', { exact: false })
        await searchInput.fill(cronJobName)
        await searchInput.press('Enter')

        // Should find the job
        await expect(screen.getByRole('row', new RegExp(cronJobName))).toBeVisible()

        // Search for non-existent job
        await searchInput.fill('nonexistent_job_xyz_12345')
        await searchInput.press('Enter')

        // Should show empty state
        await expect(screen.getByText('No cron jobs found', { exact: false })).toBeVisible()

        // Clear search by clearing the input
        await searchInput.clear()
        await searchInput.press('Enter')
      })

      test('can edit a cron job', async ({ screen, browser, request, ref }) => {
        const cronJobName = 'pw_cron_edit_job'
        await using _ = await withSetupCleanup(
          async () => {
            await createJobViaAPI(request, ref, cronJobName)
          },
          async () => {
            await deleteJobViaAPI(request, ref, cronJobName)
          }
        )
        await navigateToCronJobsPage({ screen, browser }, ref)

        // Find the test job row and right-click to open context menu
        const jobRow = screen.getByRole('row', new RegExp(cronJobName))
        await jobRow.secondaryTap()

        // Click "Edit job" in the context menu
        await screen.getByRole('menuitem', 'Edit job', { exact: false }).click()

        // Wait for the edit sheet to open
        await expect(
          screen.getByRole('heading', `Edit ${cronJobName}`, { exact: false })
        ).toBeVisible()

        // Note: Job names cannot be changed after creation, so we'll verify we can change the schedule
        // Click a different schedule preset
        await screen.getByRole('button', 'Every 5 minutes', { exact: false }).click()

        // Save the changes
        await screen.getByRole('button', 'Save cron job', { exact: false }).click()

        // Wait for success toast
        await expect(screen.getByText(/Successfully updated cron job/)).toBeVisible({
          timeout: 10000,
        })
      })

      // Regression test for FE-3489: editing a cron job that has no name used to create a brand
      // new job (via cron.schedule) instead of updating the existing one. The edit now goes
      // through cron.alter_job by jobid, so the original job is updated in place.
      test('editing an unnamed cron job updates it in place instead of creating a new job', async ({
        screen,
        browser,
        request,
        ref,
      }) => {
        // Unique command so we can reliably find this job (it has no name to search by)
        const command = `select 'pw_unnamed_edit_job';`
        let jobId: number | undefined

        await using _ = await withSetupCleanup(
          async () => {
            jobId = await createUnnamedJobViaAPI(request, ref, command)
          },
          async () => {
            if (jobId !== undefined) await unscheduleJobByIdViaAPI(request, ref, jobId)
          }
        )

        // Unnamed jobs can't be edited from the list context menu, so edit from the detail page
        await browser.goto(`/project/${ref}/integrations/cron/jobs/${jobId}`)
        await screen.getByRole('button', 'Edit').click()

        // The sheet falls back to a generic title when the job has no name
        await expect(
          screen.getByRole('heading', 'Edit cron job', { exact: false }),
          'Edit sheet should open for the unnamed job'
        ).toBeVisible({ timeout: 30000 })

        // Change the schedule and save
        await screen.getByRole('button', 'Every 5 minutes', { exact: false }).click()
        await screen.getByRole('button', 'Save cron job', { exact: false }).click()

        await expect(screen.getByText(/Successfully updated cron job/)).toBeVisible({
          timeout: 10000,
        })

        // The original job should be updated in place: exactly one job with this command, and its
        // schedule should reflect the edit. Before the fix a second job would have been created.
        const jobs = await query<CronJobRow>(
          `select jobid, schedule from cron.job where command = $$${command}$$;`
        )
        expect(jobs, 'Editing should not create a duplicate job').toHaveLength(1)
        expect(jobs[0].jobid, 'The existing job should be the one updated').toBe(jobId!)
        expect(jobs[0].schedule, 'The schedule should have been updated').toBe('*/5 * * * *')
      })

      test('can delete a cron job', async ({ screen, browser, request, ref }) => {
        const cronJobName = 'pw_cron_delete_job'
        let shouldCleanup = true
        await using _ = await withSetupCleanup(
          async () => {
            await createJobViaAPI(request, ref, cronJobName)
          },
          async () => {
            if (!shouldCleanup) return
            await deleteJobViaAPI(request, ref, cronJobName)
          }
        )
        await navigateToCronJobsPage({ screen, browser }, ref)

        // Find the row and right-click to open context menu
        const jobRow = screen.getByRole('row', new RegExp(cronJobName))
        await jobRow.secondaryTap()

        // Click "Delete job" in the context menu
        await screen.getByRole('menuitem', 'Delete job', { exact: false }).click()

        // The modal requires typing the job name - fill it in
        await expect(
          screen.getByRole('heading', 'Delete this cron job', { exact: false })
        ).toBeVisible()
        await screen
          .getByPlaceholder('Type in name of cron job', { exact: false })
          .fill(cronJobName)

        // Click the delete button
        await screen.getByRole('button', `Delete cron job ${cronJobName}`, { exact: false }).click()

        // Wait for success toast and for the row to be removed from the grid
        await expect(screen.getByText(/Successfully removed cron job/)).toBeVisible({
          timeout: 10000,
        })
        await expect(jobRow).not.toBeVisible({ timeout: 10000 })
        shouldCleanup = false
      })

      test('can view cron job run history', async ({ screen, browser, request, ref }) => {
        const cronJobName = 'pw_cron_history_job'
        await using _ = await withSetupCleanup(
          async () => {
            await createJobViaAPI(request, ref, cronJobName)
          },
          async () => {
            await deleteJobViaAPI(request, ref, cronJobName)
          }
        )
        await navigateToCronJobsPage({ screen, browser }, ref)

        // Click on the job row to view history (click on the name cell, not the action button)
        const jobRow = screen.getByRole('row', new RegExp(cronJobName))
        await jobRow.getByRole('gridcell', cronJobName, { exact: false }).click()

        // Should navigate to the job detail page
        await browser.waitForURL(/.*\/integrations\/cron\/jobs\/\d+/)

        // Verify we're on the job history page - should show the job name in the heading
        await expect(screen.getByRole('heading', cronJobName, { exact: false })).toBeVisible()

        // Go back to jobs list
        await browser.back()
        await expect(screen.getByRole('grid')).toBeVisible()
      })
    })

    test.describe('Cron Jobs Page Features', () => {
      test('refresh button reloads cron jobs', async ({ screen, browser, ref }) => {
        await navigateToCronJobsPage({ screen, browser }, ref)

        // Click refresh - it should not throw an error
        await screen.getByRole('button', 'Refresh', { exact: false }).click()

        // The grid should still be visible after refresh
        await expect(screen.getByRole('grid')).toBeVisible()
      })

      test('navigation tabs work correctly', async ({ screen, browser, ref }) => {
        await navigateToCronOverview(browser, ref)
        await navigateToCronJobsPage({ screen, browser }, ref)

        // Click on Jobs tab
        await screen.getByRole('link', 'Jobs', { exact: false }).click()
        await browser.waitForURL(/.*\/integrations\/cron\/jobs/)

        // Verify we're on the jobs page
        await expect(screen.getByRole('button', 'Create job', { exact: false })).toBeVisible()

        // Click on Overview tab (use exact match to avoid ambiguity)
        await screen.getByRole('link', 'Overview').click()
        await browser.waitForURL(/.*\/integrations\/cron\/overview/)

        // Verify we're on the overview page. The hero renders the description twice (one per
        // breakpoint, one is hidden), so only match the visible one.
        await expect(
          screen.getByText('Schedule recurring Jobs in Postgres', { exact: false, visible: true })
        ).toBeVisible()
      })
    })
  })

  // Both groups below schedule the product-wide delete-job-run-details job, so they contend
  // on a single global job name. Opt out of fullyParallel for them (sequential, same worker)
  // to avoid cross-worker races on that name.
  test.describe('Cleanup Job Scheduling', { parallel: false }, () => {
    // Regression test for FE-3724: the "Enable cleanup" header button schedules the daily
    // job_run_details cleanup job without waiting for the high-query-cost banner. Covers the
    // full cycle in one scenario because the states are causally chained: schedule via the
    // dialog (button hides), then delete the job and verify the button reappears without a
    // reload (the cache-invalidation regression).
    test.describe('Enable Cleanup Button', () => {
      test('schedules the cleanup job and reappears after the job is deleted', async ({
        screen,
        browser,
        request,
        ref,
      }) => {
        await using _ = await withSetupCleanup(
          async () => {
            await unscheduleCleanupJobIfExists(request, ref)
          },
          async () => {
            await unscheduleCleanupJobIfExists(request, ref)
          }
        )
        await navigateToCronJobsPage({ screen, browser }, ref)

        const enableCleanupButton = screen.getByRole('button', 'Enable cleanup', { exact: false })
        await expect(
          enableCleanupButton,
          'Enable cleanup button should be visible when the cleanup job does not exist'
        ).toBeVisible({ timeout: 30000 })

        await enableCleanupButton.click()

        const dialog = screen.getByRole('dialog')
        await expect(
          dialog.getByRole('heading', 'Enable automatic cleanup', { exact: false }),
          'Dialog should open with the enable cleanup title'
        ).toBeVisible()
        await expect(
          dialog.getByRole('combobox'),
          'Retention select should default to 7 days'
        ).toContainText('Older than 7 days')
        await expect(
          dialog.getByText(/cron\.schedule/),
          'Dialog should preview the SQL that will run'
        ).toBeVisible()

        await dialog.getByRole('button', 'Enable cleanup', { exact: false }).click()

        await expect(
          screen.getByText('Scheduled daily cleanup job.', { exact: false }),
          'Success toast should appear after scheduling'
        ).toBeVisible({ timeout: 15000 })

        // The scheduled job shows up in the grid and the header button hides, both without a reload
        const jobRow = screen.getByRole('row', new RegExp(CLEANUP_JOB_NAME))
        await expect(jobRow, 'Scheduled cleanup job should appear in the grid').toBeVisible({
          timeout: 10000,
        })
        await expect(
          enableCleanupButton,
          'Enable cleanup button should hide once the cleanup job exists'
        ).toHaveCount(0)

        // Delete the job from the grid and verify the button comes back without a reload
        await jobRow.secondaryTap()
        await screen.getByRole('menuitem', 'Delete job', { exact: false }).click()
        await expect(
          screen.getByRole('heading', 'Delete this cron job', { exact: false })
        ).toBeVisible()
        await screen
          .getByPlaceholder('Type in name of cron job', { exact: false })
          .fill(CLEANUP_JOB_NAME)
        await screen
          .getByRole('button', `Delete cron job ${CLEANUP_JOB_NAME}`, { exact: false })
          .click()

        await expect(screen.getByText(/Successfully removed cron job/)).toBeVisible({
          timeout: 10000,
        })
        await expect(jobRow).not.toBeVisible({ timeout: 10000 })
        await expect(
          enableCleanupButton,
          'Enable cleanup button should reappear after the cleanup job is deleted'
        ).toBeVisible({ timeout: 10000 })
      })
    })

    test.describe('High Query Cost Banner', () => {
      test('shows banner and still displays cron jobs when query cost exceeds threshold', async ({
        screen,
        browser,
        request,
        ref,
      }) => {
        const testJobName = 'pw_high_cost_test_job'
        await navigateToCronJobsPage({ screen, browser }, ref)
        await using _ = await withSetupCleanup(
          async () => {
            await createJobViaAPI(request, ref, testJobName)
          },
          async () => {
            await deleteJobViaAPI(request, ref, testJobName)
          }
        )

        // Now set up the mock for the EXPLAIN query (preflight check) to return high cost
        // This simulates the scenario where cron.job_run_details is too large
        await browser.route('**/pg-meta/*/query**', async (route) => {
          const postData = JSON.parse(route.request.postData ?? '{}')

          // Intercept EXPLAIN queries for the cron jobs query (the preflight check)
          if (
            postData?.query?.toLowerCase().startsWith('explain') &&
            postData?.query?.includes('cron.job')
          ) {
            // Return a mock EXPLAIN result with very high cost (over 100,000 threshold)
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify([
                {
                  'QUERY PLAN':
                    'Nested Loop Left Join  (cost=0.00..500000.00 rows=1000000 width=100)',
                },
              ]),
            })
          } else {
            await route.continue()
          }
        })

        // Navigate to the cron jobs page - this will trigger the mocked preflight check
        await browser.goto(`/project/${ref}/integrations/cron/jobs`)

        // Wait for the grid to load - this verifies cron jobs are still visible in minimal mode
        await expect(screen.getByRole('grid')).toBeVisible({ timeout: 30000 })

        // Should show the overflow banner (minimal mode indicator)
        await expect(
          screen.getByText('Last run for each cron job omitted due to high query cost', {
            exact: false,
          })
        ).toBeVisible({
          timeout: 15000,
        })

        // The test job should still be visible in the grid (minimal mode shows jobs without last run)
        await expect(screen.getByRole('row', new RegExp(testJobName))).toBeVisible()

        // An alert about high query costs should be visible and contain a "Learn more" button
        await expect(
          screen.getByRole('alert').getByRole('button', 'Learn more', { exact: false })
        ).toBeVisible()

        // Remove the route mock for subsequent tests
        await browser.unroute('**/pg-meta/*/query**')
      })

      test('Learn more dialog shows cleanup options', async ({ screen, browser, ref }) => {
        // Set up the mock again for this test
        await browser.route('**/pg-meta/*/query**', async (route) => {
          const postData = JSON.parse(route.request.postData ?? '{}')

          if (
            postData?.query?.toLowerCase().startsWith('explain') &&
            postData?.query?.includes('cron.job')
          ) {
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify([
                {
                  'QUERY PLAN':
                    'Nested Loop Left Join  (cost=0.00..500000.00 rows=1000000 width=100)',
                },
              ]),
            })
          } else {
            await route.continue()
          }
        })

        await browser.goto(`/project/${ref}/integrations/cron/jobs`)

        // Wait for the banner to appear
        await expect(
          screen.getByText('Last run for each cron job omitted due to high query cost', {
            exact: false,
          })
        ).toBeVisible({
          timeout: 15000,
        })

        // Click the "Learn more" button in the alert to open the dialog
        await screen.getByRole('alert').getByRole('button', 'Learn more', { exact: false }).click()

        // The dialog should open with the explanation
        await expect(
          screen.getByRole('heading', 'Last run for cron jobs omitted for overview', {
            exact: false,
          })
        ).toBeVisible()

        // Should explain the issue
        await expect(
          screen.getByText(/the estimated query cost exceeds safety thresholds/)
        ).toBeVisible()

        // Should show Step 1 with cleanup options
        await expect(
          screen.getByText('Step 1: Delete older entries', { exact: false })
        ).toBeVisible()
        await expect(screen.getByRole('button', 'Delete rows now', { exact: false })).toBeVisible()

        // Should show the interval selector
        await expect(screen.getByRole('combobox')).toBeVisible()

        // Should show Step 2 (disabled until step 1 is complete)
        await expect(
          screen.getByText('Step 2: Schedule an automated cleanup', { exact: false })
        ).toBeVisible()
        await expect(
          screen.getByText('Complete step 1 to enable scheduling a daily cleanup job', {
            exact: false,
          })
        ).toBeVisible()

        // Remove the route mock
        await browser.unroute('**/pg-meta/*/query**')
      })

      test('cleanup workflow: delete rows and schedule cleanup job', async ({
        screen,
        browser,
        request,
        ref,
      }) => {
        // This flow schedules the delete-job-run-details job; remove it afterwards so tests
        // that depend on the job's absence (Enable Cleanup Button) start clean. Deleting via
        // the UI here causes pointer events issues with Radix dialogs, hence via SQL.
        await using _ = await withSetupCleanup(
          async () => {},
          async () => {
            await unscheduleCleanupJobIfExists(request, ref)
          }
        )

        // Set up the mock for the high cost scenario
        await browser.route('**/pg-meta/*/query**', async (route) => {
          const postData = JSON.parse(route.request.postData ?? '{}')

          if (
            postData?.query?.toLowerCase().startsWith('explain') &&
            postData?.query?.includes('cron.job')
          ) {
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify([
                {
                  'QUERY PLAN':
                    'Nested Loop Left Join  (cost=0.00..500000.00 rows=1000000 width=100)',
                },
              ]),
            })
          } else {
            await route.continue()
          }
        })

        await browser.goto(`/project/${ref}/integrations/cron/jobs`)

        // Wait for the banner and click Learn more
        await expect(
          screen.getByText('Last run for each cron job omitted due to high query cost', {
            exact: false,
          })
        ).toBeVisible({
          timeout: 15000,
        })
        await screen.getByRole('alert').getByRole('button', 'Learn more', { exact: false }).click()

        // Wait for dialog to open
        await expect(
          screen.getByRole('heading', 'Last run for cron jobs omitted for overview', {
            exact: false,
          })
        ).toBeVisible()

        // Step 1: Click "Delete rows now" to run the cleanup
        await screen.getByRole('button', 'Delete rows now', { exact: false }).click()

        // Wait for Step 1 to complete - should show success message
        // Note: In a fresh DB, there might be 0 rows deleted, which is still success
        await expect(screen.getByText(/Successfully deleted \d+ rows/)).toBeVisible({
          timeout: 30000,
        })

        // Step 2 should now be enabled - the "Schedule cleanup job" button should be visible
        await expect(
          screen.getByRole('button', 'Schedule cleanup job', { exact: false })
        ).toBeVisible()

        // Should show the SQL preview for the cleanup job
        await expect(screen.getByText(/cron\.schedule/)).toBeVisible()

        // Click "Schedule cleanup job"
        await screen.getByRole('button', 'Schedule cleanup job', { exact: false }).click()

        // Wait for Step 2 to complete - should show success message
        await expect(
          screen.getByText('Daily cleanup job scheduled successfully', { exact: false })
        ).toBeVisible({
          timeout: 15000,
        })

        // Clean up: remove the route mock; the scheduled delete-job-run-details job is
        // removed by the withSetupCleanup teardown at the top of this test.
        await browser.unroute('**/pg-meta/*/query**')
      })
    })
  })
})
