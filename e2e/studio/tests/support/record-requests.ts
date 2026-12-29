import type { WebContext, WebRequest } from '@e2e-dev/web'

/** Lets every request matching `pattern` through and returns a live list of the ones `matches` keeps. */
export const recordRequests = async (
  context: WebContext,
  pattern: string | RegExp,
  matches: (request: WebRequest) => boolean = () => true
): Promise<WebRequest[]> => {
  const requests: WebRequest[] = []
  await context.route(pattern, async (route) => {
    if (matches(route.request)) requests.push(route.request)
    await route.fallback()
  })
  return requests
}
