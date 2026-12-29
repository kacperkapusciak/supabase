import { expect } from 'e2e'
import type { WebContext } from '@e2e-dev/web'
import type { Web } from './test.ts'

import { dismissToastsIfAny } from './dismiss-toast.ts'
import { waitForApiResponse } from './wait-for-response.ts'

/** Inline rename/create input in the storage file explorer (not the search box). */
export const getStorageRowNameInput = (context: WebContext) =>
  context.screen.locator('.storage-row-input')

/**
 * Navigates to a the storage home view
 * @param context - the browser context
 * @param ref - Project reference
 */
export const navigateToStorageFiles = async (context: WebContext, ref: string) => {
  await context.screen.navigate(`/project/${ref}/storage/files`, { waitUntil: 'networkidle' })
}

/**
 * Creates a new storage bucket
 * @param context - the browser context
 * @param ref - Project reference
 * @param bucketName - Name of the bucket to create
 * @param isPublic - Whether the bucket should be public (default: false)
 */
export const createBucket = async (
  { screen, context }: Web,
  ref: string,
  bucketName: string,
  isPublic: boolean = false
) => {
  await navigateToStorageFiles(context, ref)
  // Check if bucket already exists
  const bucketRow = screen.getByRole('row').filter({ hasText: bucketName })
  if ((await bucketRow.count()) > 0) return

  // Dismiss any toasts that might block the button
  await dismissToastsIfAny(screen)

  // Click "New bucket" button
  const newBucketBtn = screen.getByRole('button', 'New bucket', { exact: false })
  await expect(newBucketBtn, 'New bucket button should be visible').toBeVisible()
  await newBucketBtn.click()

  // Fill in bucket name
  const nameInput = screen.getByRole('textbox', 'Bucket name', { exact: false })
  await expect(nameInput, 'Bucket name input should be visible').toBeVisible()
  await nameInput.fill(bucketName)

  // Toggle public setting if needed
  if (isPublic) {
    const publicToggle = screen.getByRole('switch', 'Public bucket', { exact: false })
    await publicToggle.click()
  }

  // Wait for bucket creation API call and click create button
  const apiPromise = waitForApiResponse(context, 'storage', ref, 'bucket', { method: 'POST' })
  await screen.getByRole('button', 'Create', { exact: false }).click()
  await apiPromise

  // Verify bucket was created - bucket appears in table row
  await expect(
    screen.getByRole('row').filter({ hasText: bucketName }),
    `Bucket ${bucketName} should be visible after creation`
  ).toBeVisible()
}

/**
 * Deletes a storage bucket
 * @param context - the browser context
 * @param ref - Project reference
 * @param bucketName - Name of the bucket to delete
 */
export const deleteBucket = async ({ screen, context }: Web, ref: string, bucketName: string) => {
  // Check if bucket exists
  const bucketRow = screen.getByRole('row').filter({ hasText: bucketName })
  if ((await bucketRow.count()) === 0) return

  // Navigate to the bucket first
  await bucketRow.click()
  await screen.waitForURL(new RegExp(`/storage/files/buckets/${bucketName}`))

  // Click "Edit bucket" dropdown
  await screen.getByRole('button', 'Edit bucket', { exact: false }).click()

  // Click "Delete bucket" option from dropdown
  await screen.getByRole('menuitem', 'Delete bucket', { exact: false }).click()

  // Type bucket name in the confirmation textbox (placeholder: "Type bucket name")
  const confirmInput = screen.getByPlaceholder('Type bucket name', { exact: false })
  await expect(confirmInput, 'Confirmation input should be visible').toBeVisible({
    timeout: 15_000,
  })
  await confirmInput.fill(bucketName)

  // Wait for API call and click Delete bucket button
  const apiPromise = waitForApiResponse(context, 'storage', ref, `buckets/${bucketName}`, {
    method: 'DELETE',
  })
  await screen.getByRole('button', 'Delete bucket', { exact: false }).click()
  await apiPromise

  // Verify bucket is no longer in the list. The post-delete redirect to
  // /storage/files can race other history updates, so asserting the row
  // is gone is a more stable signal that the delete actually succeeded.
  await expect(
    screen.getByRole('row').filter({ hasText: bucketName }),
    `Bucket ${bucketName} should not be visible after deletion`
  ).not.toBeVisible({ timeout: 10000 })
}

/**
 * Navigates to a specific bucket
 * @param context - the browser context
 * @param ref - Project reference
 * @param bucketName - Name of the bucket to navigate to
 */
export const navigateToBucket = async (
  { screen, context }: Web,
  ref: string,
  bucketName: string
) => {
  // Identify the bucket row to click
  const bucketRow = screen.getByRole('row').filter({ hasText: bucketName })
  await expect(bucketRow, `Bucket row for ${bucketName} should be visible`).toBeVisible()

  // Wait for the objects list API request to complete
  const objectsListPromise = context.waitForResponse(
    (response) =>
      response.url.includes(`/platform/storage/${ref}/buckets/${bucketName}/objects/list`) &&
      response.request.method === 'POST' &&
      (response.status === 200 || response.status === 201)
  )

  await bucketRow.click()

  // Wait for the API response
  await objectsListPromise

  // Verify we're in the bucket by checking the breadcrumb or "Edit bucket" button
  await expect(
    screen.getByRole('button', 'Edit bucket', { exact: false }),
    `Should be in bucket ${bucketName}`
  ).toBeVisible()
}

/**
 * Creates a new folder in the current bucket
 * @param context - the browser context
 * @param folderName - Name of the folder to create
 */
export const createFolder = async ({ screen, context }: Web, folderName: string) => {
  // Click "Create folder" button
  const createFolderBtn = screen.getByRole('button', 'Create folder', { exact: false })
  await expect(createFolderBtn, 'Create folder button should be visible').toBeVisible()
  await createFolderBtn.click()

  // Inline folder name input appears (search box is a separate textbox)
  const nameInput = getStorageRowNameInput(context)
  await expect(nameInput, 'Folder name input should be visible').toBeVisible()
  await nameInput.fill(folderName)
  // The folder shows up in the list before its placeholder file is uploaded
  const uploadPromise = context.waitForResponse(
    (response) =>
      response.request.method === 'POST' &&
      response.url.includes(`${encodeURIComponent(folderName)}/.emptyFolderPlaceholder`)
  )
  await nameInput.press('Enter')
  await uploadPromise

  // Wait for folder to appear in the list
  await expect(
    screen.locator(`[title*="${folderName}" i]`),
    `Folder ${folderName} should be visible after creation`
  ).toBeVisible()
}

/**
 * Uploads a file to the current folder
 * @param context - the browser context
 * @param filePath - Absolute path to the file to upload
 * @param fileName - Expected file name (for verification)
 */
export const uploadFile = async ({ screen }: Web, filePath: string, fileName: string) => {
  // Find the hidden file input and upload the file
  const fileInput = screen.locator('input[type="file"]')
  await fileInput.setInputFiles(filePath)

  // Wait out the upload progress toast. Scoped to the toast itself — a page-wide
  // `getByRole('status')` also matches any live region the explorer renders.
  await expect(screen.locator('[data-sonner-toast]')).not.toBeVisible()
  // Verify file appears in the explorer by title
  await expect(
    screen.locator(`[title*="${fileName}" i]`),
    `File ${fileName} should be visible in explorer after upload`
  ).toBeVisible()
  // Verify its action button is visible too as it means the upload is indeed complete
  await expect(screen.getByRole('button', `${fileName} actions`, { exact: false })).toBeVisible()
}

/**
 * Deletes a file or folder from the current location
 * @param context - the browser context
 * @param itemName - Name of the file or folder to delete
 */
export const deleteItem = async ({ screen }: Web, itemName: string) => {
  // Right-click on the item to open context menu
  const item = screen.locator(`[title*="${itemName}" i]`)
  await expect(item, `Item ${itemName} should be visible`).toBeVisible()
  await item.secondaryTap()

  // Click delete option from context menu
  await screen.getByRole('menuitem', 'Delete', { exact: false }).click()

  // Confirm deletion in the modal. The label says what it does rather than
  // carrying ConfirmationModal's "Submit" default.
  await screen.getByRole('button', 'Delete').click()

  await expect(
    screen.locator(`[title*="${itemName}" i]`),
    `Item ${itemName} should not be visible after deletion`
  ).not.toBeVisible()
}

/**
 * Renames a file or folder
 * @param context - the browser context
 * @param oldName - Current name of the item
 * @param newName - New name for the item
 */
export const renameItem = async ({ screen, context }: Web, oldName: string, newName: string) => {
  // Right-click on the item to open context menu
  const item = screen.locator(`[title*="${oldName}" i]`)
  await expect(item, `Item ${oldName} should be visible`).toBeVisible()
  await item.secondaryTap()

  // Click rename option from context menu
  await screen.getByRole('menuitem', 'Rename', { exact: false }).click()

  const nameInput = getStorageRowNameInput(context)
  await expect(nameInput, 'Rename input should be visible').toBeVisible()
  await nameInput.fill(newName)
  await nameInput.press('Enter')

  // Verify item was renamed
  await expect(
    screen.locator(`[title*="${newName}" i]`),
    `Item should be renamed to ${newName}`
  ).toBeVisible({
    timeout: 30_000,
  })
  await expect(
    screen.locator(`[title*="${oldName}" i]`),
    `Old name ${oldName} should not be visible after rename`
  ).not.toBeVisible()
}

/**
 * Downloads a file and returns the download object
 * @param context - the browser context
 * @param fileName - Name of the file to download
 */
export const downloadFile = async ({ screen, context }: Web, fileName: string) => {
  // Right-click on the file to open context menu
  const file = screen.locator(`[title*="${fileName}" i]`)
  await expect(file, `File ${fileName} should be visible`).toBeVisible()
  await file.secondaryTap()

  // Click download option from context menu
  const download = await context.waitForDownload(() =>
    screen.getByRole('menuitem', 'Download', { exact: false }).click()
  )
  expect(download.suggestedFilename).toContain(fileName)
}

export const deleteAllBuckets = async ({ screen, context }: Web, ref: string) => {
  await navigateToStorageFiles(context, ref)

  // Find all bucket rows and collect their IDs
  const bucketRows = await screen.locator('[data-bucket-id]').all()
  const bucketIds = await Promise.all(bucketRows.map((row) => row.getAttribute('data-bucket-id')))

  // Delete each bucket
  for (const bucketId of bucketIds) {
    if (bucketId) {
      await deleteBucket({ screen, context }, ref, bucketId)
    }
  }
}

/**
 * Opens the move dialog for a file from its row actions menu.
 *
 * @param context - the browser context
 * @param fileName - Name of the file to move
 * @returns The move dialog locator, to scope assertions to the picker
 */
export const openMoveDialog = async ({ screen }: Web, fileName: string) => {
  // Opened from the row's context menu rather than its actions button: the actions button sits at
  // the row's right edge, where a top-right toast can cover it, while a right-click targets the
  // row's center. Both menus are built from the same options.
  const row = screen.locator(`[title*="${fileName}" i]`)
  await expect(row, `Row for ${fileName} should be visible`).toBeVisible()
  await row.secondaryTap()
  await screen.getByRole('menuitem', 'Move', { exact: false }).click()

  const dialog = screen.getByRole('dialog')
  await expect(dialog, 'Move dialog should be visible').toBeVisible()
  await expect(
    dialog.getByText(`Move ${fileName}`, { exact: false }),
    'Dialog should name the file'
  ).toBeVisible()

  return dialog
}

/**
 * Confirms the move dialog, waiting for the move request so the assertion that follows runs
 * against a settled explorer.
 *
 * @param context - the browser context
 * @param ref - Project reference
 * @param destinationName - Folder name shown on the confirm button (the bucket name at the root)
 */
export const confirmMove = async (
  { screen, context }: Web,
  ref: string,
  destinationName: string
) => {
  // The confirm button stays focusable when disabled, so it reports aria-disabled rather than
  // the native disabled property
  const moveButton = screen.getByRole('button', `Move to ${destinationName}`, { exact: false })
  await expect(moveButton, `Move to ${destinationName} should be enabled`).not.toHaveAttribute(
    'aria-disabled',
    'true'
  )

  const movePromise = waitForApiResponse(context, 'storage', ref, 'objects/move', {
    method: 'POST',
  })
  await moveButton.click()
  await movePromise
}
