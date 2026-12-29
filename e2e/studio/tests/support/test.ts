import type { APIRequest } from 'e2e'
import { test as base, type WebContext, type WebScreen } from '@e2e-dev/web'

import { env } from '../../env.config.js'

type WebFixtures = { screen: WebScreen; context: WebContext; request: APIRequest }

/** The fixtures a helper needs, `screen` and `context` unless it says otherwise. */
export type Web<Names extends keyof WebFixtures = 'screen' | 'context'> = Pick<WebFixtures, Names>

export const test = base.extend<{ ref: string; dismissedQueueBanner: void }>({
  ref: async ({}, use) => {
    await use(env.PROJECT_REF ?? 'default')
  },
  dismissedQueueBanner: [
    async ({ context, ref }, use) => {
      await context.addInitScript((ref: string) => {
        localStorage.setItem(
          `table-editor-queue-operations-banner-dismissed-${ref}`,
          JSON.stringify(true)
        )
      }, ref)
      await use()
    },
    { auto: true },
  ],
})

/**
 * Runs `setup` and returns a disposable, so `await using` runs `cleanup` whether the test passed
 * or not.
 */
export const withSetupCleanup = async (
  setup: () => Promise<unknown>,
  cleanup: () => Promise<unknown>
) => {
  await setup()
  return {
    async [Symbol.asyncDispose]() {
      await cleanup()
    },
  }
}

/** A suffix for names in the shared database, so parallel tests and leftovers never collide. */
export const uniqueId = () => Math.random().toString(36).slice(2, 8)
