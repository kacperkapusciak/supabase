import type { Browser, PageResponse } from '@e2e-dev/web'

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/**
 * Waits for a API response for a specific endpoint before continuing the test. If no api response we still continue with the test.
 * @param browser - the browser
 * @param basePath - Base path of API endpoint to wait for (e.g. 'pg-meta', 'platform/projects', etc.)
 * @param ref - Project reference
 * @param action - Action path of API endpoint to wait for (e.g. 'types', 'triggers', 'content', etc.)
 * @param options - Optional object which checks more scenarios
 */
export async function waitForApiResponseWithTimeout(
  browser: Browser,
  urlMatcher: string | RegExp | ((response: PageResponse) => boolean),
  timeOutMs?: number
): Promise<PageResponse | null> {
  try {
    return await browser.waitForResponse(urlMatcher, { timeout: timeOutMs || 5000 })
  } catch {
    return null
  }
}
