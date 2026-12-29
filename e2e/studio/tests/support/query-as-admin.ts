import { expect, type APIRequest } from 'e2e'

/**
 * Runs SQL through Studio's own API, so it runs as supabase_admin. Objects created through the UI
 * belong to that role, and `query` from `utils/db` can't edit or drop them.
 */
export const queryAsAdmin = async <Row = unknown>(
  request: APIRequest,
  ref: string,
  query: string
): Promise<Row[]> => {
  const response = await request.post(`/api/platform/pg-meta/${ref}/query`, { json: { query } })
  expect(response).toBeOK()
  return response.json() as Promise<Row[]>
}
