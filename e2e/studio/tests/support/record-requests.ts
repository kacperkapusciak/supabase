import type { Browser, WebRequest } from '@e2e-dev/web'

/** Lets every request matching `pattern` through and returns a live list of the ones `matches` keeps. */
export const recordRequests = async (
  browser: Browser,
  pattern: string | RegExp,
  matches: (request: WebRequest) => boolean = () => true
): Promise<WebRequest[]> => {
  const requests: WebRequest[] = []
  await browser.route(pattern, async (route) => {
    if (matches(route.request)) requests.push(route.request)
    await route.fallback()
  })
  return requests
}
