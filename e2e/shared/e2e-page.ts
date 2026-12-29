import type { Browser, PageResponse } from '@e2e-dev/web'

/** Opens `path` and returns the response of the document it ended on, after any redirects. */
export async function openPage(browser: Browser, path: string): Promise<PageResponse> {
  const [response] = await Promise.all([
    browser.waitForResponse(
      ({ status, headers }) =>
        !!headers['content-type']?.includes('text/html') && (status < 300 || status >= 400)
    ),
    browser.goto(path),
  ])
  return response
}
