import { test, type WebContext } from '@e2e-dev/web'
import { expect } from 'e2e'

import { openPage } from '../../../shared/e2e-page.ts'

const SUPABASE_URL_ERROR = /supabaseUrl is required/i

/** Records uncaught errors and `console.error` calls of the page. Call it before opening one. */
async function collectPageErrors(context: WebContext) {
  await context.addInitScript(() => {
    const errors: string[] = []
    Object.assign(window, { __pageErrors: errors })
    window.addEventListener('error', (event) => errors.push(event.message))
    window.addEventListener('unhandledrejection', (event) => errors.push(String(event.reason)))
    const original = console.error
    console.error = (...args) => {
      errors.push(args.map(String).join(' '))
      original(...args)
    }
  })
  return () =>
    context.screen.evaluate(() => (window as unknown as { __pageErrors: string[] }).__pageErrors)
}

test.describe('docs dev runs locally without credentials', () => {
  test('a normal guide page renders and the feedback widget does not crash', async ({
    context,
    screen,
  }) => {
    const pageErrors = await collectPageErrors(context)

    expect(await openPage(context, '/docs/guides/database/postgres/row-level-security')).toBeOK()

    const yesButton = screen.getByRole('button', 'Yes, this page helped')
    await expect(yesButton).toBeVisible()
    await yesButton.click()

    expect((await pageErrors()).some((message) => SUPABASE_URL_ERROR.test(message))).toBeFalsy()
  })

  test('advisors page renders (full content or graceful fallback, never a crash)', async ({
    context,
    screen,
  }) => {
    expect(await openPage(context, '/docs/guides/observability/advisors')).toBeOK()

    await expect(screen.getByRole('heading', 'Advisors', { exact: false })).toBeVisible()
  })

  test('a federated guide missing locally returns a clean 404, not a crash', async ({
    context,
  }) => {
    expect((await openPage(context, '/docs/guides/graphql')).status).toBe(404)
  })

  test('the wrappers overview page renders without GitHub credentials', async ({
    context,
    screen,
  }) => {
    const pageErrors = await collectPageErrors(context)

    const response = await openPage(context, '/docs/guides/database/extensions/wrappers/overview')
    expect(response.status).toBe(200)

    await expect(
      screen.getByRole('heading', 'Foreign Data Wrappers', { exact: false })
    ).toBeVisible()

    expect((await pageErrors()).some((message) => SUPABASE_URL_ERROR.test(message))).toBeFalsy()
  })

  test('a federated wrappers page missing locally returns a clean 404, not a crash', async ({
    context,
  }) => {
    const response = await openPage(context, '/docs/guides/database/extensions/wrappers/stripe')
    expect(response.status).toBe(404)
  })
})
