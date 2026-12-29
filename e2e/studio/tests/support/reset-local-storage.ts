import type { WebContext } from '@e2e-dev/web'

export async function resetLocalStorage(context: WebContext, ref: string): Promise<void> {
  // reset page back to table editor page
  await context.screen.evaluate((ref) => {
    localStorage.removeItem('dashboard-history-default')
    localStorage.removeItem(`dashboard-history-${ref}`)
    localStorage.removeItem('last-selected-schema-default')
    localStorage.removeItem(`last-selected-schema-${ref}`)
    return null
  }, ref)
}
