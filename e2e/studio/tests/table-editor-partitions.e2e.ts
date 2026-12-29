import crypto from 'node:crypto'
import { expect } from 'e2e'
import type { WebContext, WebScreen } from '@e2e-dev/web'

import { query } from '../utils/db/index.js'
import { dropTable } from '../utils/db/queries.js'
import { test } from './support/test.ts'
import { createApiResponseWaiter } from './support/wait-for-response.ts'

const uniqueSuffix = () => crypto.randomBytes(4).toString('hex')

/**
 * Parent partitioned table (RLS off) with two flat partitions.
 */
const setupFlatFixture = async () => {
  const suffix = uniqueSuffix()
  const parent = `pw_part_flat_${suffix}`
  const childA = `${parent}_a`
  const childB = `${parent}_b`
  await query(`create table public.${parent} (id int not null, note text) partition by range (id)`)
  await query(
    `create table public.${childA} partition of public.${parent} for values from (0) to (100)`
  )
  await query(
    `create table public.${childB} partition of public.${parent} for values from (100) to (200)`
  )
  return {
    parent,
    childA,
    childB,
    async [Symbol.asyncDispose]() {
      await dropTable(`public.${parent}`)
    },
  }
}

/**
 * Parent -> child (itself partitioned) -> grandchild, plus a sibling leaf.
 */
const setupNestedFixture = async () => {
  const suffix = uniqueSuffix()
  const parent = `pw_part_nested_${suffix}`
  const child = `${parent}_mid`
  const grandchild = `${parent}_leaf`
  const sibling = `${parent}_sibling`
  await query(`create table public.${parent} (id int not null, note text) partition by range (id)`)
  await query(
    `create table public.${child} partition of public.${parent} for values from (0) to (100) partition by range (id)`
  )
  await query(
    `create table public.${grandchild} partition of public.${child} for values from (0) to (50)`
  )
  await query(
    `create table public.${sibling} partition of public.${parent} for values from (100) to (200)`
  )
  return {
    parent,
    child,
    grandchild,
    sibling,
    async [Symbol.asyncDispose]() {
      await dropTable(`public.${parent}`)
    },
  }
}

const goToTableEditor = async (context: WebContext, ref: string) => {
  const tableLoadWait = createApiResponseWaiter(
    context,
    'pg-meta',
    ref,
    'query?key=entity-types-public-'
  )
  await context.screen.navigate(`/project/${ref}/editor?schema=public`)
  await tableLoadWait
}

const entityRow = (screen: WebScreen, name: string) => screen.getByRole('button', `View ${name}`)

test.describe('table editor partitions', () => {
  test('only the parent is listed, and its partitions open in a second-level list', async ({
    screen,
    context,
    ref,
  }) => {
    await using fixture = await setupFlatFixture()
    await goToTableEditor(context, ref)

    await expect(
      entityRow(screen, fixture.parent),
      'Parent partitioned table should be listed'
    ).toBeVisible({ timeout: 30000 })
    await expect(
      entityRow(screen, fixture.childA),
      'Child partitions should not be listed alongside regular tables'
    ).toHaveCount(0)

    // Parent has RLS disabled, so it should be flagged as unrestricted
    await expect(
      entityRow(screen, fixture.parent).getByText('Unrestricted', { exact: false }),
      'Parent without RLS should show the Unrestricted badge'
    ).toBeVisible()

    await entityRow(screen, fixture.parent)
      .getByRole('button', 'View 2 partitions', { exact: false })
      .click()

    await expect(
      screen.getByTestId('partitions-list'),
      'Partitions list should open after clicking the partition count'
    ).toBeVisible({ timeout: 30000 })
    await expect(entityRow(screen, fixture.childA)).toBeVisible()
    await expect(entityRow(screen, fixture.childB)).toBeVisible()

    // Search narrows the partitions
    await screen.getByPlaceholder('Search partitions...', { exact: false }).fill(fixture.childB)
    await expect(entityRow(screen, fixture.childB)).toBeVisible()
    await expect(entityRow(screen, fixture.childA)).toHaveCount(0)

    // Back returns to the full table list
    await screen.getByRole('button', 'Back to all tables', { exact: false }).click()
    await expect(entityRow(screen, fixture.parent)).toBeVisible()
    await expect(entityRow(screen, fixture.childA)).toHaveCount(0)
  })

  test('nested partitions navigate down and back up one level at a time', async ({
    screen,
    context,
    ref,
  }) => {
    await using fixture = await setupNestedFixture()
    await goToTableEditor(context, ref)

    await entityRow(screen, fixture.parent)
      .getByRole('button', /View \d+ partitions?/)
      .click()
    await expect(entityRow(screen, fixture.child)).toBeVisible({ timeout: 30000 })
    await expect(entityRow(screen, fixture.sibling)).toBeVisible()
    await expect(
      entityRow(screen, fixture.grandchild),
      'Only direct children should be listed at the first level'
    ).toHaveCount(0)

    // Drill into the sub-partitioned child
    await entityRow(screen, fixture.child)
      .getByRole('button', /View \d+ partitions?/)
      .click()
    await expect(entityRow(screen, fixture.grandchild)).toBeVisible({ timeout: 30000 })
    await expect(entityRow(screen, fixture.sibling)).toHaveCount(0)

    // Back goes to the parent's partitions, not all the way out
    await screen.getByRole('button', 'Back to parent partitions', { exact: false }).click()
    await expect(entityRow(screen, fixture.child)).toBeVisible()
    await expect(entityRow(screen, fixture.sibling)).toBeVisible()

    await screen.getByRole('button', 'Back to all tables', { exact: false }).click()
    await expect(entityRow(screen, fixture.parent)).toBeVisible()
  })
})
