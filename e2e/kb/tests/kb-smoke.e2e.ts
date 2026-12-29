import { test } from '@e2e-dev/web'
import { expect } from 'e2e'

import { openPage } from '../../shared/e2e-page.ts'

const GUIDE = '/kb/guides/migrate-from-heroku'

test('home page links to guides', async ({ screen, context }) => {
  expect(await openPage(context, '/kb')).toBeOK()
  await expect(screen.locator('a[href^="/kb/guides/"]').first()).toBeVisible()
})

for (const { path, canvas } of [
  { path: '/kb', canvas: '[data-warp-canvas]' },
  { path: '/kb/topics/migration', canvas: '[data-frame-glyphs]' },
]) {
  test(`hero on ${path} draws without react`, async ({ screen, context }) => {
    await context.route('**/_astro/client.*.js', (route) => route.abort())
    await screen.navigate(path)
    await expect(screen.locator(canvas)).toHaveAttribute('width', /^[1-9]/)
    await expect
      .poll(() =>
        screen.evaluate((selector) => {
          const element = document.querySelector<HTMLCanvasElement>(selector)
          return (
            element
              ?.getContext('2d')
              ?.getImageData(0, 0, element.width, element.height)
              .data.some((value, index) => index % 4 === 3 && value > 0) ?? false
          )
        }, canvas)
      )
      .toBe(true)
  })
}

test('topic page links to a guide that renders', async ({ screen }) => {
  await screen.navigate('/kb/topics/migration')
  await screen.locator('a[href^="/kb/guides/"]').first().click()
  await expect(screen).toHaveURL(/\/kb\/guides\//)
  await expect(screen.locator('main article h1')).toBeVisible()
})

test('troubleshooting article renders', async ({ screen }) => {
  await screen.navigate('/kb/topics/troubleshooting')
  await screen.locator('a[href^="/kb/troubleshooting/"]').first().click()
  await expect(screen).toHaveURL(/\/kb\/troubleshooting\//)
  await expect(screen.locator('main article h1')).toBeVisible()
})

test('guide is available as markdown via .md and Accept header', async ({ request }) => {
  for (const response of [
    await request.get(`${GUIDE}.md`),
    await request.get(GUIDE, { headers: { Accept: 'text/markdown' } }),
  ]) {
    expect(response).toBeOK()
    expect(response.headers.get('content-type')).toContain('text/markdown')
    expect(await response.text()).toMatch(/^# /)
  }
})

test('markdown sitemap lists guides', async ({ request }) => {
  const response = await request.get('/kb/sitemap.md')
  expect(response).toBeOK()
  expect(await response.text()).toContain('/kb/guides/')
})

test('search API returns results and rejects a missing query', async ({ app, request }) => {
  test.skip(
    new URL(app.baseUrl!).origin !== 'https://supabase.com',
    'Search is only configured in production'
  )

  const results = await request.get('/kb/api/search?q=auth&limit=1')
  expect(results).toBeOK()
  expect(await results.json()).toEqual([expect.objectContaining({ title: expect.any(String) })])

  expect((await request.get('/kb/api/search')).status).toBe(400)
})
