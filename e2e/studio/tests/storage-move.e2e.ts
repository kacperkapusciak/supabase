import { expect } from 'e2e'
import type { Web } from './support/test.ts'

import {
  confirmMove,
  navigateToBucket,
  navigateToStorageFiles,
  openMoveDialog,
} from './support/storage-helpers.ts'
import { deleteBucket as deleteBucketViaApi, seedBucket } from '../utils/storage/index.js'
import { test } from './support/test.ts'

const bucketNamePrefix = 'pw_move'

/**
 * Seeds a bucket from scratch and lands the explorer inside it. Each test uses its own bucket so
 * the file can run in parallel with the rest of the suite.
 */
const setUpBucket = async (
  { screen, browser }: Web,
  ref: string,
  bucketName: string,
  objectPaths: string[]
) => {
  await deleteBucketViaApi(bucketName)
  await seedBucket(bucketName, objectPaths)
  await navigateToStorageFiles(browser, ref)
  await navigateToBucket({ screen, browser }, ref, bucketName)
}

test.describe('Storage move file', () => {
  test('moves a file into a folder picked from the explorer', async ({ screen, browser, ref }) => {
    const bucketName = `${bucketNamePrefix}_basic`
    const fileName = 'move-me.txt'

    await setUpBucket({ screen, browser }, ref, bucketName, [fileName, 'docs/seed.txt'])

    const dialog = await openMoveDialog({ screen, browser }, fileName)
    const folderList = dialog.getByTestId('folder-picker-list')

    // The destination starts at the bucket root, so the file is already there
    await expect(
      dialog.getByText(`Moving to ${bucketName}`),
      'Destination should start at the bucket root'
    ).toBeVisible()

    await folderList.getByRole('button', 'docs', { exact: false }).click()

    await expect(
      dialog.getByText(`Moving to ${bucketName}/docs`),
      'Destination should follow the folder that was opened'
    ).toBeVisible()

    await confirmMove({ screen, browser }, ref, 'docs')

    await expect(
      screen.getByText(/Successfully moved/),
      'A success toast should confirm the move'
    ).toBeVisible()
    await expect(
      browser.locator(`[title*="${fileName}" i]`),
      'File should no longer sit at the bucket root'
    ).not.toBeVisible()

    // Open the destination folder and confirm the file landed there
    await browser.locator('[title*="docs" i]').click()
    await expect(
      browser.locator(`[title*="${fileName}" i]`),
      'File should be inside the destination folder'
    ).toBeVisible()
  })

  test('offers folders only, never files, as destinations', async ({ screen, browser, ref }) => {
    const bucketName = `${bucketNamePrefix}_folders_only`
    const fileName = 'picker-source.txt'
    const siblingFileName = 'sibling.txt'

    await setUpBucket({ screen, browser }, ref, bucketName, [
      fileName,
      siblingFileName,
      'docs/seed.txt',
    ])

    const dialog = await openMoveDialog({ screen, browser }, fileName)
    const folderList = dialog.getByTestId('folder-picker-list')

    await expect(
      folderList.getByRole('button', 'docs', { exact: false }),
      'Folders should be listed as destinations'
    ).toBeVisible()
    await expect(
      folderList.getByText(siblingFileName, { exact: false }),
      'Files should not be listed in the picker at all'
    ).not.toBeVisible()
    await expect(
      folderList.getByText(fileName),
      'The file being moved should not be listed either'
    ).not.toBeVisible()
  })

  test('blocks confirming a move into the folder the file already sits in', async ({
    screen,
    browser,
    ref,
  }) => {
    const bucketName = `${bucketNamePrefix}_same_folder`
    const fileName = 'already-here.txt'

    await setUpBucket({ screen, browser }, ref, bucketName, [fileName, 'docs/seed.txt'])

    await openMoveDialog({ screen, browser }, fileName)

    // The picker opens at the bucket root, which is where the file already is
    await expect(
      screen.getByRole('button', `Move to ${bucketName}`, { exact: false }),
      'Confirm button should be disabled while the destination matches the source'
    ).toHaveAttribute('aria-disabled', 'true')
  })

  test('finds a nested folder by search and moves into it', async ({ screen, browser, ref }) => {
    const bucketName = `${bucketNamePrefix}_search`
    const fileName = 'needs-filing.txt'

    await setUpBucket({ screen, browser }, ref, bucketName, [fileName, 'reports/2024/q1/seed.txt'])

    const dialog = await openMoveDialog({ screen, browser }, fileName)
    const folderList = dialog.getByTestId('folder-picker-list')

    await dialog.getByPlaceholder(`Search folders in ${bucketName}...`, { exact: false }).fill('q1')

    // Search results name the folder and where it lives, since they span the whole bucket
    const searchResult = folderList.getByRole('button', 'q1 in reports/2024', { exact: false })
    await expect(searchResult, 'Search should surface the deeply nested folder').toBeVisible()
    await searchResult.click()

    await expect(
      dialog.getByText(`Moving to ${bucketName}/reports/2024/q1`),
      'Picking a search result should set it as the destination'
    ).toBeVisible()

    await confirmMove({ screen, browser }, ref, 'q1')

    await expect(
      screen.getByText(/Successfully moved/),
      'A success toast should confirm the move'
    ).toBeVisible()
    await expect(
      browser.locator(`[title*="${fileName}" i]`),
      'File should no longer sit at the bucket root'
    ).not.toBeVisible()
  })

  test('reports when a search matches no folders', async ({ screen, browser, ref }) => {
    const bucketName = `${bucketNamePrefix}_no_results`
    const fileName = 'stays-put.txt'

    await setUpBucket({ screen, browser }, ref, bucketName, [fileName, 'docs/seed.txt'])

    const dialog = await openMoveDialog({ screen, browser }, fileName)
    const folderList = dialog.getByTestId('folder-picker-list')

    await dialog
      .getByPlaceholder(`Search folders in ${bucketName}...`, { exact: false })
      .fill('nothing-matches-this')

    await expect(
      folderList.getByText('No folders match "nothing-matches-this"', { exact: false }),
      'An empty search should say so rather than showing a blank list'
    ).toBeVisible()
  })

  test('collapses the middle of a deep path into a breadcrumb dropdown', async ({
    screen,
    browser,
    ref,
  }) => {
    const bucketName = `${bucketNamePrefix}_breadcrumb`
    const fileName = 'deep-move.txt'

    await setUpBucket({ screen, browser }, ref, bucketName, [fileName, 'alpha/beta/gamma/seed.txt'])

    const dialog = await openMoveDialog({ screen, browser }, fileName)
    const folderList = dialog.getByTestId('folder-picker-list')

    await folderList.getByRole('button', 'alpha', { exact: false }).click()
    await folderList.getByRole('button', 'beta', { exact: false }).click()
    await folderList.getByRole('button', 'gamma', { exact: false }).click()

    await expect(
      dialog.getByText(`Moving to ${bucketName}/alpha/beta/gamma`),
      'Destination should track the folders that were opened'
    ).toBeVisible()

    // The bucket and the two deepest folders stay inline; "alpha" collapses
    const breadcrumb = dialog.getByRole('navigation', 'breadcrumb', { exact: false })
    await expect(
      breadcrumb.getByText('beta'),
      'The second-to-last folder should stay visible'
    ).toBeVisible()
    await expect(
      breadcrumb.getByText('gamma'),
      'The current folder should stay visible'
    ).toBeVisible()
    await expect(
      breadcrumb.getByText('alpha'),
      'The middle of the path should collapse out of the breadcrumb'
    ).not.toBeVisible()

    await breadcrumb.getByRole('button', 'Show the folders in between', { exact: false }).click()
    await screen.getByRole('menuitem', 'alpha', { exact: false }).click()

    await expect(
      dialog.getByText(`Moving to ${bucketName}/alpha`),
      'Choosing a collapsed folder should navigate to it'
    ).toBeVisible()
    await expect(
      folderList.getByRole('button', 'beta', { exact: false }),
      'Navigating back up should list the folder below it again'
    ).toBeVisible()
  })

  test('walks back up the path with the up-one-level button', async ({ screen, browser, ref }) => {
    const bucketName = `${bucketNamePrefix}_up_level`
    const fileName = 'up-level.txt'

    await setUpBucket({ screen, browser }, ref, bucketName, [fileName, 'outer/inner/seed.txt'])

    const dialog = await openMoveDialog({ screen, browser }, fileName)
    const folderList = dialog.getByTestId('folder-picker-list')

    const upOneLevel = dialog.getByRole('button', 'Go up one level', { exact: false })
    await expect(upOneLevel, 'Up-one-level should be disabled at the bucket root').toBeDisabled()

    await folderList.getByRole('button', 'outer', { exact: false }).click()
    await folderList.getByRole('button', 'inner', { exact: false }).click()
    await expect(dialog.getByText(`Moving to ${bucketName}/outer/inner`)).toBeVisible()

    await upOneLevel.click()
    await expect(
      dialog.getByText(`Moving to ${bucketName}/outer`),
      'Going up one level should drop the deepest folder'
    ).toBeVisible()
  })
})
