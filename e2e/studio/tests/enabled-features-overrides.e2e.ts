import { expect } from 'e2e'

import { env } from '../env.config.js'
import { test } from './support/test.ts'

test.describe(
  'Enabled features runtime override',
  {
    skip:
      env.IS_PLATFORM &&
      'runtime override is only served on self-hosted; the hook is disabled when IS_PLATFORM',
  },
  () => {
    test('GET /api/enabled-features-overrides returns an empty disabled_features list with no overrides set', async ({
      request,
    }) => {
      const res = await request.get('/api/enabled-features-overrides')

      expect(res, 'route should respond 2xx').toBeOK()

      const body = await res.json()
      expect(
        body,
        'route should return { disabled_features: [] } when no ENABLED_FEATURES_* env vars are set'
      ).toEqual({ disabled_features: [] })
    })

    test('UI hides the logs templates page when override disables logs:templates', async ({
      screen,
      context,
      ref,
    }) => {
      await context.route('**/api/enabled-features-overrides', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ disabled_features: ['logs:templates'] }),
        })
      })

      await screen.navigate(`/project/${ref}/logs/explorer/templates`)

      await expect(
        screen.getByText('Looking for something?'),
        'UnknownInterface fallback should render when logs:templates is disabled by the runtime override'
      ).toBeVisible({ timeout: 15000 })
    })
  }
)
