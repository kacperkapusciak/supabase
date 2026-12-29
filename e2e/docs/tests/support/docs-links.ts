import type { WebContext } from '@e2e-dev/web'

import {
  docsOwnedLinkTargets,
  GUIDE_ARTICLE_SELECTOR,
  type LinkCheckResult,
  type LinkTarget,
} from '../../utils/docs-links.ts'

export async function collectDocsOwnedLinks(
  context: WebContext,
  baseURL: string
): Promise<LinkTarget[]> {
  const hrefs = await context.screen.evaluate(
    (selector) =>
      [...document.querySelectorAll(selector)].map((anchor) => anchor.getAttribute('href') ?? ''),
    `${GUIDE_ARTICLE_SELECTOR} a[href]`
  )
  return docsOwnedLinkTargets(hrefs, await context.screen.url(), baseURL)
}

const linkChecks = new Map<string, Promise<LinkCheckResult>>()

// Fetching from inside the page keeps the browser's own user agent and network stack, so a link
// resolves the same way opening it does. Reading the body is slow for large reference pages, so
// only do it when an anchor needs it.
export function checkLinkFromBrowser(
  context: WebContext,
  url: string,
  withAnchors: boolean
): Promise<LinkCheckResult> {
  const key = `${withAnchors}:${url}`
  let check = linkChecks.get(key) ?? (withAnchors ? undefined : linkChecks.get(`true:${url}`))
  if (!check) {
    check = context.screen.evaluate(
      async ({ linkUrl, readAnchors, articleSelector }) => {
        try {
          const response = await fetch(linkUrl)
          if (!response.ok || !readAnchors) {
            return { ok: response.ok, status: response.status, error: '', anchors: [] }
          }

          const doc = new DOMParser().parseFromString(await response.text(), 'text/html')
          const root = doc.querySelector(articleSelector) ?? doc
          const anchors = [
            ...[...root.querySelectorAll('[id]')].map((element) => element.id),
            ...[...root.querySelectorAll('a[name]')].map((element) =>
              element.getAttribute('name')!
            ),
          ]
          return { ok: true, status: response.status, error: '', anchors }
        } catch (error) {
          return { ok: false, status: 0, error: String(error), anchors: [] }
        }
      },
      { linkUrl: url, readAnchors: withAnchors, articleSelector: GUIDE_ARTICLE_SELECTOR }
    )
    check.then(
      (result) => {
        if (!result.ok) linkChecks.delete(key)
      },
      () => linkChecks.delete(key)
    )
    linkChecks.set(key, check)
  }
  return check
}
