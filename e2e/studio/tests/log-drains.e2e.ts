import { expect } from 'e2e'
import { test } from './support/test.ts'
import { env } from '../env.config.js'

const LOG_DRAIN_OPTIONS = [
  {
    name: 'Custom Endpoint',
    buttonText: 'Custom Endpoint Forward logs',
  },
  {
    name: 'Datadog',
    buttonText: 'Datadog Datadog is a',
  },
  {
    name: 'Loki',
    buttonText: 'Loki Loki is an open-source',
  },
]

test.describe(
  'Log Drains Settings',
  { skip: env.IS_PLATFORM && 'Log drains are not supported on platform' },
  () => {
    test.beforeEach(async ({ screen, browser, ref }) => {
      // Navigate to the log drains settings page
      await browser.goto(`/project/${ref}/settings/log-drains`)

      // Wait for the page to load
      await expect(
        screen.getByRole('heading', 'Log Drains', { level: 1, exact: false }),
        'Log Drains heading should be visible'
      ).toBeVisible()
    })

    for (const option of LOG_DRAIN_OPTIONS) {
      test(`Opens ${option.name} panel when clicked`, async ({ screen, browser }) => {
        // Click on the log drain option button
        const optionButton = screen.getByRole('button', option.buttonText, { exact: false })
        await expect(optionButton, `${option.name} button should be visible`).toBeVisible()

        await optionButton.click()

        // Verify that the "Add destination" dialog opens
        const dialog = screen.getByRole('dialog', 'Add destination', { exact: false })
        await expect(
          dialog,
          `Add destination dialog should be visible for ${option.name}`
        ).toBeVisible()

        // Verify the dialog heading
        await expect(
          dialog.getByRole('heading', 'Add destination', { level: 2, exact: false }),
          'Dialog heading should be visible'
        ).toBeVisible()

        // Verify that the Type field shows the correct option
        const typeCombobox = dialog.getByRole('combobox').first()
        await expect(typeCombobox, `Type combobox should contain ${option.name}`).toContainText(
          option.name
        )

        // Close the dialog by pressing Escape
        await browser.keyboard.press('Escape')

        // Verify the dialog is closed
        await expect(dialog, 'Dialog should be hidden after pressing Escape').not.toBeVisible()
      })
    }

    test('All log drain options are visible on the page', async ({ screen }) => {
      // Verify all three options are displayed
      for (const option of LOG_DRAIN_OPTIONS) {
        const optionButton = screen.getByRole('button', option.buttonText, { exact: false })
        await expect(optionButton, `${option.name} option should be visible`).toBeVisible()
      }
    })
  }
)
