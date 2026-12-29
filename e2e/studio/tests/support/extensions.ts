import { query } from '../../utils/db/client.js'

/**
 * Runs `create extension if not exists` statements from a `beforeAll`. Every worker runs them, and
 * Postgres can fail two of them at once with a unique violation, so an advisory lock queues them.
 */
export const ensureExtensions = async (sql: string) => {
  await query(`select pg_advisory_xact_lock(hashtext('e2e-extensions')); ${sql}`)
}
