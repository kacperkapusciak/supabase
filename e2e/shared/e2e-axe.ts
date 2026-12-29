import { createRequire } from 'node:module'
import type { WebContext } from '@e2e-dev/web'
import type { AxeResults, Result, RunOptions } from 'axe-core'

export type ScanOptions = {
  rules?: string[]
  tags?: string[]
  excludeRules?: string[]
  include?: string
}

/** Loads axe-core into every frame of the pages opened after it. */
export async function installAxe(context: WebContext, from: string): Promise<void> {
  await context.addInitScript({ path: createRequire(from).resolve('axe-core/axe.min.js') })
}

export async function settleForAxe(context: WebContext): Promise<void> {
  await context.screen
    .evaluate(
      ({ quietMs, capMs }) =>
        new Promise<null>((resolve) => {
          let timer: ReturnType<typeof setTimeout>
          const observer = new MutationObserver(() => {
            clearTimeout(timer)
            timer = setTimeout(finish, quietMs)
          })

          function finish() {
            clearTimeout(cap)
            clearTimeout(timer)
            observer.disconnect()
            resolve(null)
          }

          const cap = setTimeout(finish, capMs)
          timer = setTimeout(finish, quietMs)
          observer.observe(document.body, { subtree: true, childList: true, attributes: true })
        }),
      { quietMs: 500, capMs: 5_000 }
    )
    .catch(() => {})
}

// Rules and tags are mutually exclusive in one axe run, so `rules` wins when both are given.
export async function scanResults(
  context: WebContext,
  { rules, tags, excludeRules, include }: ScanOptions
): Promise<{ violations: Result[]; incomplete: Result[] }> {
  const options: RunOptions = {
    ...(rules
      ? { runOnly: { type: 'rule', values: rules } }
      : tags && { runOnly: { type: 'tag', values: tags } }),
    ...(excludeRules && {
      rules: Object.fromEntries(excludeRules.map((rule) => [rule, { enabled: false }])),
    }),
  }
  const json = await context.screen.evaluate(
    async ({ include, options }) => {
      const { axe } = window as unknown as {
        axe: { run(context: unknown, options: unknown): Promise<AxeResults> }
      }
      const { violations, incomplete } = await axe.run(include ?? document, JSON.parse(options))
      return JSON.stringify({ violations, incomplete })
    },
    { include: include ?? null, options: JSON.stringify(options) }
  )
  return JSON.parse(json)
}
