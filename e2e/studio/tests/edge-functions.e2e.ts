import { expect } from 'e2e'

import { test } from './support/test.ts'

const FUNCTION_SLUG = 'error-code-docs'

test.describe('Edge Functions', () => {
  test('links an sb-error-code response to its documentation', async ({ screen, context, ref }) => {
    await context.route(`**/api/v1/projects/${ref}/functions/${FUNCTION_SLUG}`, async (route) => {
      const timestamp = Date.now()
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          id: '00000000-0000-0000-0000-000000000000',
          slug: FUNCTION_SLUG,
          name: FUNCTION_SLUG,
          version: 1,
          status: 'ACTIVE',
          entrypoint_path: `supabase/functions/${FUNCTION_SLUG}/index.ts`,
          created_at: timestamp,
          updated_at: timestamp,
        }),
      })
    })
    await context.route('**/api/edge-functions/test', async (route) => {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          status: 401,
          headers: { 'sb-error-code': 'UNAUTHORIZED_INVALID_JWT_FORMAT' },
          body: '',
        }),
      })
    })

    await screen.navigate(`/project/${ref}/functions/${FUNCTION_SLUG}`)
    await screen.getByRole('button', 'Test').click()

    const testResponse = context.waitForResponse(
      (response) =>
        response.url.includes('/api/edge-functions/test') && response.request.method === 'POST'
    )
    await screen.getByRole('button', 'Send Request', { exact: false }).click()
    expect(await testResponse, 'Studio proxy should return a successful response envelope').toBeOK()

    await expect(
      screen.getByRole(
        'link',
        'View documentation for UNAUTHORIZED_INVALID_JWT_FORMAT (opens in new tab)',
        { exact: false }
      ),
      'Error response should link to its documentation section'
    ).toHaveAttribute(
      'href',
      'https://supabase.com/docs/guides/functions/error-codes#unauthorizedinvalidjwtformat'
    )
  })
})
