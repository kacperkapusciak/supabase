import type { WebContext, PageResponse } from '@e2e-dev/web'

/** Opens `path` and returns the response of the document it ended on, after any redirects. */
export async function openPage(context: WebContext, path: string): Promise<PageResponse> {
  const [response] = await Promise.all([
    context.waitForResponse(
      ({ status, headers }) =>
        !!headers['content-type']?.includes('text/html') && (status < 300 || status >= 400)
    ),
    context.screen.navigate(path),
  ])
  return response
}
