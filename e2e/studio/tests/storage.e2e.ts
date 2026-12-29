import path from 'path'
import { expect } from 'e2e'
import type { Browser } from '@e2e-dev/web'

import { env } from '../env.config.js'
import { expectClipboardValue } from './support/clipboard.ts'
import {
  createBucket,
  createFolder,
  deleteBucket,
  deleteItem,
  downloadFile,
  getStorageRowNameInput,
  navigateToBucket,
  navigateToStorageFiles,
  renameItem,
  uploadFile,
} from './support/storage-helpers.ts'
import {
  createBucket as createBucketViaApi,
  deleteBucket as deleteBucketViaApi,
} from '../utils/storage/index.js'
import { test, withSetupCleanup } from './support/test.ts'
import { waitForApiResponse } from './support/wait-for-response.ts'

const urlParam = async (browser: Browser, name: string) =>
  new URL(await browser.url()).searchParams.get(name)

const bucketNamePrefix = 'pw_bucket'

test.describe('Storage', () => {
  test.beforeEach(async ({ browser, ref }) => {
    await navigateToStorageFiles(browser, ref)
  })

  test('can navigate to storage page', async ({ screen, browser, ref }) => {
    await expect(
      screen.getByRole('button', 'New bucket', { exact: false }),
      'New bucket button should be visible'
    ).toBeVisible()

    // Verify we're on the storage files page
    await expect(browser).toHaveURL(new RegExp(`/project/${ref}/storage/files`))
  })

  test('can create a private bucket', async ({ screen, browser, ref }) => {
    const bucketName = `${bucketNamePrefix}_private`

    await using _ = await withSetupCleanup(
      async () => {
        // Nothing
      },
      async () => {
        await deleteBucketViaApi(bucketName)
      }
    )
    await createBucket({ screen, browser }, ref, bucketName, false)

    // Verify it's marked as private (no "Public" badge should be visible)
    const bucketRow = screen.getByRole('row').filter({ hasText: bucketName })
    await expect(bucketRow, 'Bucket row should be visible').toBeVisible()
    await expect(
      bucketRow.getByText('Public', { exact: false }),
      'Private bucket should not have Public badge'
    ).not.toBeVisible()
  })

  test('can create a public bucket', async ({ screen, browser, ref }) => {
    const bucketName = `${bucketNamePrefix}_public`

    await using _ = await withSetupCleanup(
      async () => {
        // Nothing
      },
      async () => {
        await deleteBucketViaApi(bucketName)
      }
    )
    await createBucket({ screen, browser }, ref, bucketName, true)

    // Verify it's marked as public - wait for the badge to appear
    const bucketRow = screen.getByRole('row').filter({ hasText: bucketName })
    await expect(bucketRow, 'Bucket row should be visible').toBeVisible()

    // The Public badge should be visible within the bucket row
    await expect(bucketRow.getByText('Public'), 'Bucket should be marked as Public').toBeVisible()
  })

  test('can edit bucket settings', async ({ screen, browser, ref }) => {
    const bucketName = `${bucketNamePrefix}_edit`

    // Create a fresh private bucket via API
    await using _ = await withSetupCleanup(
      async () => {
        await createBucketViaApi(bucketName, false)
      },
      async () => {
        await deleteBucketViaApi(bucketName)
      }
    )
    await navigateToStorageFiles(browser, ref)

    // Navigate to the bucket
    await navigateToBucket({ screen, browser }, ref, bucketName)

    // Open edit bucket dropdown
    await screen.getByRole('button', 'Edit bucket', { exact: false }).click()
    await screen.getByRole('menuitem', 'Bucket settings', { exact: false }).click()

    // Toggle public setting
    const publicToggle = screen.getByRole('switch', 'Public bucket', { exact: false })
    await expect(publicToggle, 'Public toggle should be visible').toBeVisible()
    await publicToggle.click()

    // Save changes
    const apiPromise = waitForApiResponse(browser, 'storage', ref, `buckets/${bucketName}`, {
      method: 'PATCH',
    })
    await screen.getByRole('button', 'Save', { exact: false }).click()
    await apiPromise

    // Verify the bucket is now public
    await expect(
      screen.getByText('Public', { exact: false }).first(),
      'Bucket should now be marked as Public'
    ).toBeVisible()
  })

  test('can delete a bucket', async ({ screen, browser, ref }) => {
    const bucketName = `${bucketNamePrefix}_delbkt`

    // Create a bucket via API
    await using _ = await withSetupCleanup(
      async () => {
        await createBucketViaApi(bucketName, false)
      },
      async () => {
        await deleteBucketViaApi(bucketName)
      }
    )
    await navigateToStorageFiles(browser, ref)

    // Delete it via UI
    await deleteBucket({ screen, browser }, ref, bucketName)

    // Verify it's gone
    await expect(
      screen.getByRole('row').filter({ hasText: bucketName }),
      'Bucket should not be visible after deletion'
    ).not.toBeVisible()
  })

  test('can search for buckets', async ({ screen, browser, ref }) => {
    const bucketName1 = `${bucketNamePrefix}_search_1`
    const bucketName2 = `${bucketNamePrefix}_search_2`

    // Create two buckets via API
    await using _ = await withSetupCleanup(
      async () => {
        await createBucketViaApi(bucketName1, false)
        await createBucketViaApi(bucketName2, false)
      },
      async () => {
        await deleteBucketViaApi(bucketName1)
        await deleteBucketViaApi(bucketName2)
      }
    )
    await navigateToStorageFiles(browser, ref)

    // Search for first bucket
    const searchInput = screen.getByPlaceholder('Search for a bucket', { exact: false })
    await searchInput.fill('search_1')

    // Verify only first bucket is visible
    await expect(
      screen.getByRole('row').filter({ hasText: bucketName1 }),
      'First bucket should be visible in search results'
    ).toBeVisible()
    await expect(
      screen.getByRole('row').filter({ hasText: bucketName2 }),
      'Second bucket should not be visible in search results'
    ).not.toBeVisible()

    // Clear search
    await searchInput.clear()

    // Verify both buckets are visible
    await expect(
      screen.getByRole('row').filter({ hasText: bucketName1 }),
      'First bucket should be visible after clearing search'
    ).toBeVisible()
    await expect(
      screen.getByRole('row').filter({ hasText: bucketName2 }),
      'Second bucket should be visible after clearing search'
    ).toBeVisible()
  })

  test('can upload a file', async ({ screen, browser, ref }) => {
    const bucketName = `${bucketNamePrefix}_upload`
    const fileName = 'test-file.txt'

    // Create a bucket via API and navigate to it
    await using _ = await withSetupCleanup(
      async () => {
        await createBucketViaApi(bucketName, false)
      },
      async () => {
        await deleteBucketViaApi(bucketName)
      }
    )
    await navigateToStorageFiles(browser, ref)
    await navigateToBucket({ screen, browser }, ref, bucketName)

    // Upload a file
    const filePath = path.join(import.meta.dirname, '../features/files', fileName)
    await uploadFile({ screen, browser }, filePath, fileName)
  })

  test('can create a folder', async ({ screen, browser, ref }) => {
    const bucketName = `${bucketNamePrefix}_newfolder`
    const folderName = 'test_folder'

    // Create a bucket via API and navigate to it
    await using _ = await withSetupCleanup(
      async () => {
        await createBucketViaApi(bucketName, false)
      },
      async () => {
        await deleteBucketViaApi(bucketName)
      }
    )
    await navigateToStorageFiles(browser, ref)
    await navigateToBucket({ screen, browser }, ref, bucketName)

    // Create a folder
    await createFolder({ screen, browser }, folderName)
  })

  test('deep links to a nested folder and file via the URL', async ({ screen, browser, ref }) => {
    const bucketName = `${bucketNamePrefix}_deeplink`
    const folderName = 'deeplink_folder'
    const fileName = 'test-file.txt'

    await using _ = await withSetupCleanup(
      async () => {
        await createBucketViaApi(bucketName, false)
      },
      async () => {
        await deleteBucketViaApi(bucketName)
      }
    )
    await navigateToStorageFiles(browser, ref)
    await navigateToBucket({ screen, browser }, ref, bucketName)

    // Creating a folder drills into it, so the upload lands inside the folder
    await createFolder({ screen, browser }, folderName)
    await expect(screen.getByText('Drop your files here', { exact: false })).toBeVisible()
    const filePath = path.join(import.meta.dirname, '../features/files', fileName)
    await uploadFile({ screen, browser }, filePath, fileName)

    // Reload at the bucket root so opening the folder is a real navigation rather than
    // the store drilling in on its own — only the former pushes a history entry
    await navigateToStorageFiles(browser, ref)
    await navigateToBucket({ screen, browser }, ref, bucketName)
    await browser.locator(`[title*="${folderName}" i]`).click()
    // Compare the parsed params rather than regex-matching the URL, so dots and other
    // regex metacharacters in file names are treated literally
    await expect.poll(() => urlParam(browser, 'path')).toBe(folderName)

    // Opening the file records it in the URL alongside the folder
    await browser.locator(`[title*="${fileName}" i]`).click()
    await expect.poll(() => urlParam(browser, 'path')).toBe(folderName)
    await expect.poll(() => urlParam(browser, 'preview')).toBe(fileName)

    // A reload restores the same location rather than dropping back to bucket root
    const deepLink = await browser.url()
    await browser.reload()
    await expect(
      browser.locator(`[title*="${fileName}" i]`),
      'File should still be visible after reloading the deep link'
    ).toBeVisible()
    expect(await browser.url()).toBe(deepLink)

    // Back walks up out of the folder
    await browser.back()
    await expect.poll(() => urlParam(browser, 'path')).toBe(null)
    await expect(
      browser.locator(`[title*="${folderName}" i]`),
      'Should be back at bucket root showing the folder'
    ).toBeVisible()

    await deleteBucketViaApi(bucketName)
  })

  test('can rename a file', async ({ screen, browser, ref }) => {
    const bucketName = `${bucketNamePrefix}_rename_file`
    const fileName = 'test-file.txt'
    const newFileName = 'renamed-file.txt'

    // Create a bucket via API, navigate to it, and upload a file
    await using _ = await withSetupCleanup(
      async () => {
        await createBucketViaApi(bucketName, false)
      },
      async () => {
        await deleteBucketViaApi(bucketName)
      }
    )
    await navigateToStorageFiles(browser, ref)
    await navigateToBucket({ screen, browser }, ref, bucketName)

    const filePath = path.join(import.meta.dirname, '../features/files', fileName)
    await uploadFile({ screen, browser }, filePath, fileName)

    // Rename the file
    await renameItem({ screen, browser }, fileName, newFileName)
  })

  test('can rename a folder', async ({ screen, browser, ref }) => {
    const bucketName = `${bucketNamePrefix}_mvdir`
    const folderName = 'old_folder'
    const newFolderName = 'new_folder'

    // Create a bucket via API, navigate to it, and create a folder
    await using _ = await withSetupCleanup(
      async () => {
        await createBucketViaApi(bucketName, false)
      },
      async () => {
        await deleteBucketViaApi(bucketName)
      }
    )
    await navigateToStorageFiles(browser, ref)
    await navigateToBucket({ screen, browser }, ref, bucketName)

    await createFolder({ screen, browser }, folderName)

    // Rename the folder
    await renameItem({ screen, browser }, folderName, newFolderName)
  })

  test('can copy a file url regardless of the opened folders', async ({ screen, browser, ref }) => {
    const bucketName = `${bucketNamePrefix}_urls`
    const folderName = 'test_folder'
    const rootFileName = 'test-file.txt'
    const rootFilePath = path.join(import.meta.dirname, '../features/files', rootFileName)
    const folderFileName = 'test-file-2.txt'
    const folderFilePath = path.join(import.meta.dirname, '../features/files', folderFileName)

    // Create a bucket via API and navigate to it
    await using _ = await withSetupCleanup(
      async () => {
        await createBucketViaApi(bucketName, true)
      },
      async () => {
        await deleteBucketViaApi(bucketName)
      }
    )
    await navigateToStorageFiles(browser, ref)
    await navigateToBucket({ screen, browser }, ref, bucketName)
    await uploadFile({ screen, browser }, rootFilePath, rootFileName)
    // Create a folder
    await createFolder({ screen, browser }, folderName)
    // Wait for the folder file input
    await expect(screen.getByText('Drop your files here', { exact: false })).toBeVisible()
    await uploadFile({ screen, browser }, folderFilePath, folderFileName)

    // Right-click on the folder file to open context menu
    const folderFile = browser.locator(`[title*="${folderFileName}" i]`)
    await folderFile.secondaryTap()
    await screen.getByRole('menuitem', 'Get URL', { exact: false }).click()
    await expectClipboardValue({
      browser,
      value: `storage/v1/object/public/${bucketName}/${folderName}/${folderFileName}`,
    })
    await expect(screen.getByRole('menuitem', 'Get URL', { exact: false })).not.toBeVisible()

    // Right-click on the root file to open context menu while the folder is still open
    const rootFile = browser.locator(`[title*="${rootFileName}" i]`)
    await rootFile.secondaryTap()
    await screen.getByRole('menuitem', 'Get URL', { exact: false }).click()
    await expectClipboardValue({
      browser,
      value: `storage/v1/object/public/${bucketName}/${rootFileName}`,
    })
    await expect(screen.getByRole('menuitem', 'Get URL', { exact: false })).not.toBeVisible()

    // Click the actions button on the folder file to open dropdown menu
    await screen.getByRole('button', `${folderFileName} actions`, { exact: false }).click()
    await screen.getByRole('menuitem', 'Get URL', { exact: false }).click()
    await expectClipboardValue({
      browser,
      value: `storage/v1/object/public/${bucketName}/${folderName}/${folderFileName}`,
    })
    await expect(screen.getByRole('menuitem', 'Get URL', { exact: false })).not.toBeVisible()

    // Click the actions button on the root file to open dropdown menu while the folder is still open
    await screen.getByRole('button', `${rootFileName} actions`, { exact: false }).click()
    await screen.getByRole('menuitem', 'Get URL', { exact: false }).click()
    await expectClipboardValue({
      browser,
      value: `storage/v1/object/public/${bucketName}/${rootFileName}`,
    })
    await expect(screen.getByRole('menuitem', 'Get URL', { exact: false })).not.toBeVisible()

    // Click the folder file to open its preview pane
    await folderFile.click()
    await screen.getByRole('button', 'Get URL', { exact: false }).click()
    await expectClipboardValue({
      browser,
      value: `storage/v1/object/public/${bucketName}/${folderName}/${folderFileName}`,
    })

    // Click the root file to open its preview pane while folder is still open
    await rootFile.click()
    await screen.getByRole('button', 'Get URL', { exact: false }).click()
    await expectClipboardValue({
      browser,
      value: `storage/v1/object/public/${bucketName}/${rootFileName}`,
    })
  })

  test('resets folder name when renaming with empty string', async ({ screen, browser, ref }) => {
    const bucketName = `${bucketNamePrefix}_reset_enter`
    const folderName = 'folder_to_rename'

    // Create a bucket via API, navigate to it, and create a folder
    await using _ = await withSetupCleanup(
      async () => {
        await createBucketViaApi(bucketName, false)
      },
      async () => {
        await deleteBucketViaApi(bucketName)
      }
    )
    await navigateToStorageFiles(browser, ref)
    await navigateToBucket({ screen, browser }, ref, bucketName)
    await createFolder({ screen, browser }, folderName)

    // Right-click on the folder to open context menu
    const folder = browser.locator(`[title*="${folderName}" i]`)
    await expect(folder, `Folder ${folderName} should be visible`).toBeVisible()
    await folder.secondaryTap()

    // Click rename option from context menu
    await screen.getByRole('menuitem', 'Rename', { exact: false }).click()

    // Clear the input and press Enter with empty name
    const nameInput = getStorageRowNameInput(browser)
    await expect(nameInput, 'Rename input should be visible').toBeVisible()
    await nameInput.clear()
    await nameInput.press('Enter')

    // Verify the input disappears (edit mode exits)
    await expect(nameInput, 'Input should disappear after pressing Enter').not.toBeVisible()

    // Verify the folder name is reset to original
    await expect(
      browser.locator(`[title*="${folderName}" i]`),
      'Folder should retain its original name'
    ).toBeVisible()
  })

  test('resets folder name when clicking outside with empty string', async ({
    screen,
    browser,
    ref,
  }) => {
    const bucketName = `${bucketNamePrefix}_reset_blur`
    const folderName = 'folder_to_blur'

    // Create a bucket via API, navigate to it, and create a folder
    await using _ = await withSetupCleanup(
      async () => {
        await createBucketViaApi(bucketName, false)
      },
      async () => {
        await deleteBucketViaApi(bucketName)
      }
    )
    await navigateToStorageFiles(browser, ref)
    await navigateToBucket({ screen, browser }, ref, bucketName)
    await createFolder({ screen, browser }, folderName)

    // Right-click on the folder to open context menu
    const folder = browser.locator(`[title*="${folderName}" i]`)
    await expect(folder, `Folder ${folderName} should be visible`).toBeVisible()
    await folder.secondaryTap()

    // Click rename option from context menu
    await screen.getByRole('menuitem', 'Rename', { exact: false }).click()

    // Clear the input and click outside to blur
    const nameInput = getStorageRowNameInput(browser)
    await expect(nameInput, 'Rename input should be visible').toBeVisible()
    await nameInput.clear()

    // Click outside the input to trigger blur
    await screen.getByRole('button', 'Edit bucket', { exact: false }).click()

    // Verify the folder name is reset to original
    await expect(
      browser.locator(`[title*="${folderName}" i]`),
      'Folder should retain its original name after blur'
    ).toBeVisible()
  })

  test('resets storage view when switching buckets', async ({ screen, browser, ref }) => {
    const bucketName = `${bucketNamePrefix}_navigation`
    const bucketName2 = `${bucketNamePrefix}2_navigation`
    const folderName = 'folder_navigation'
    const fileName = 'test-file.txt'

    // Create 2 bucket via API, navigate to the first
    await using _ = await withSetupCleanup(
      async () => {
        await createBucketViaApi(bucketName, false)
        await createBucketViaApi(bucketName2, false)
      },
      async () => {
        await deleteBucketViaApi(bucketName)
        await deleteBucketViaApi(bucketName2)
      }
    )
    await navigateToStorageFiles(browser, ref)
    await navigateToBucket({ screen, browser }, ref, bucketName)

    // create a folder and add a file
    await createFolder({ screen, browser }, folderName)
    // Open the folder
    await browser.locator(`[title*="${folderName}" i]`).click()
    const filePath = path.join(import.meta.dirname, '../features/files', fileName)
    await uploadFile({ screen, browser }, filePath, fileName)

    // Navigate to bucket list
    await screen.getByRole('link', 'Files', { exact: false }).nth(1).click()
    // Navigate to the 2nd bucket
    await navigateToBucket({ screen, browser }, ref, bucketName2)
    await expect(browser.locator(`[title*="${fileName}" i]`)).not.toBeVisible()
  })

  test('can delete a file', async ({ screen, browser, ref }) => {
    const bucketName = `${bucketNamePrefix}_delete_file`
    const fileName = 'test-file.txt'

    // Create a bucket via API, navigate to it, and upload a file
    await using _ = await withSetupCleanup(
      async () => {
        await createBucketViaApi(bucketName, false)
      },
      async () => {
        await deleteBucketViaApi(bucketName)
      }
    )
    await navigateToStorageFiles(browser, ref)
    await navigateToBucket({ screen, browser }, ref, bucketName)

    const filePath = path.join(import.meta.dirname, '../features/files', fileName)
    await uploadFile({ screen, browser }, filePath, fileName)

    // Delete the file
    await deleteItem({ screen, browser }, fileName)
  })

  test('Deleting a file preserves the current filter', async ({ screen, browser, ref }) => {
    const bucketName = `${bucketNamePrefix}_delete_file_filter`
    const fileName = 'test-file.txt'

    // Create a bucket via API, navigate to it, and upload a file
    await using _ = await withSetupCleanup(
      async () => {
        await createBucketViaApi(bucketName, false)
      },
      async () => {
        await deleteBucketViaApi(bucketName)
      }
    )
    await navigateToStorageFiles(browser, ref)
    await navigateToBucket({ screen, browser }, ref, bucketName)

    await uploadFile(
      { screen, browser },
      path.join(import.meta.dirname, '../features/files', 'test-file.txt'),
      'test-file.txt'
    )
    await uploadFile(
      { screen, browser },
      path.join(import.meta.dirname, '../features/files', 'test-file-2.txt'),
      'test-file-2.txt'
    )
    await uploadFile(
      { screen, browser },
      path.join(import.meta.dirname, '../features/files', 'another-file.txt'),
      'another-file.txt'
    )
    await screen.getByPlaceholder('Search in root directory...', { exact: false }).fill('test')
    await expect(browser.locator('[title*="another-file.txt" i]')).toHaveCount(0)
    await expect(browser.locator('[title*="test-file.txt" i]')).toHaveCount(1)
    await expect(browser.locator('[title*="test-file-2.txt" i]')).toHaveCount(1)

    // Delete the file
    await deleteItem({ screen, browser }, fileName)

    // Check the filter is still applied
    await expect(browser.locator('[title*="test-file.txt" i]')).toHaveCount(0)
    await expect(browser.locator('[title*="test-file-2.txt" i]')).toHaveCount(1)
    await expect(browser.locator('[title*="another-file.txt" i]')).toHaveCount(0)
  })

  test('can delete a folder', async ({ screen, browser, ref }) => {
    const bucketName = `${bucketNamePrefix}_delete_folder`
    const folderName = 'test_folder'

    // Create a bucket via API, navigate to it, and create a folder
    await using _ = await withSetupCleanup(
      async () => {
        await createBucketViaApi(bucketName, false)
      },
      async () => {
        await deleteBucketViaApi(bucketName)
      }
    )
    await navigateToStorageFiles(browser, ref)
    await navigateToBucket({ screen, browser }, ref, bucketName)
    await createFolder({ screen, browser }, folderName)

    // Delete the folder
    await deleteItem({ screen, browser }, folderName)
  })

  test('can download a file', async ({ screen, browser, ref }) => {
    const bucketName = `${bucketNamePrefix}_download`
    const fileName = 'test-file.txt'

    // Create a bucket via API, navigate to it, and upload a file
    await using _ = await withSetupCleanup(
      async () => {
        await createBucketViaApi(bucketName, false)
      },
      async () => {
        await deleteBucketViaApi(bucketName)
      }
    )
    await navigateToStorageFiles(browser, ref)
    await navigateToBucket({ screen, browser }, ref, bucketName)

    const filePath = path.join(import.meta.dirname, '../features/files', fileName)
    await uploadFile({ screen, browser }, filePath, fileName)

    // Download the file
    await downloadFile({ screen, browser }, fileName)
  })
})

test.describe(
  'Storage Settings - Self Hosted',
  { skip: env.IS_PLATFORM && 'Storage settings are only disabled on self-hosted' },
  () => {
    test('settings tab should not be visible in navigation', async ({ screen, browser, ref }) => {
      // Navigate to storage files page
      await browser.goto(`/project/${ref}/storage/files`)

      // Wait for the page to load
      await expect(
        screen.getByRole('button', 'New bucket', { exact: false }),
        'New bucket button should be visible'
      ).toBeVisible()

      // Verify Buckets and Policies tabs are visible but Settings is not
      // Use href patterns to avoid matching other "Settings" links in the sidebar
      await expect(
        screen.getByRole('link', 'Buckets', { exact: false }).filter({ hasText: /^Buckets$/ }),
        'Buckets tab should be visible'
      ).toBeVisible()
      await expect(
        screen.getByRole('link', 'Policies', { exact: false }).filter({ hasText: /^Policies$/ }),
        'Policies tab should be visible'
      ).toBeVisible()
      await expect(
        browser.locator(`a[href="/project/${ref}/storage/files/settings"]`),
        'Settings tab should NOT be visible for self-hosted'
      ).not.toBeVisible()
    })

    test('direct navigation to settings page should show error', async ({
      screen,
      browser,
      ref,
    }) => {
      // Navigate directly to the settings page
      await browser.goto(`/project/${ref}/storage/files/settings`)

      // Should show an error message indicating settings are not available
      await expect(
        screen.getByText('Storage settings are not available for self-hosted projects', {
          exact: false,
        }),
        'Error message should be visible'
      ).toBeVisible()
    })
  }
)
