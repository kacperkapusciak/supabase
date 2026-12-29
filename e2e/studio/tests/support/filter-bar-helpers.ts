import { expect } from 'e2e'
import type { WebContext, WebScreen } from '@e2e-dev/web'
import type { Web } from './test.ts'

import { createApiResponseWaiter, waitForTableToLoad } from './wait-for-response.ts'

export function getFilterBarInput(screen: WebScreen) {
  return screen.getByTestId('filter-bar-freeform-input')
}

export async function navigateToTable({ screen, context }: Web, ref: string, tableName: string) {
  const gridWaiter = createApiResponseWaiter(context, 'pg-meta', ref, 'query?key=table-rows-')
  await screen.getByRole('button', `View ${tableName}`).click()
  await screen.waitForURL(/\/editor\/\d+\?schema=public$/)
  await gridWaiter
}

export async function selectColumnFilter({ screen }: Web, columnName: string) {
  const freeformInput = getFilterBarInput(screen)
  await freeformInput.click()
  await freeformInput.fill(columnName)
  await expect(screen.getByTestId(`filter-menu-item-${columnName}`)).toBeVisible()
  await screen.keyboard.press('Enter')
  await expect(screen.getByTestId(`filter-operator-${columnName}`)).toBeFocused()
}

export async function selectOperator({ screen }: Web, columnName: string, operator: string) {
  await expect(screen.getByTestId(`filter-menu-item-${operator}`)).toBeVisible()
  await screen.keyboard.press('Enter')
  await expect(screen.getByTestId(`filter-value-${columnName}`)).toBeFocused()
}

export async function addFilter(
  { screen, context }: Web,
  ref: string,
  columnName: string,
  operator: string,
  value: string
) {
  await selectColumnFilter({ screen, context }, columnName)
  await selectOperator({ screen, context }, columnName, operator)
  const rowsWaiter = createApiResponseWaiter(context, 'pg-meta', ref, 'query?key=table-rows-')
  const valueInput = screen.getByTestId(`filter-value-${columnName}`)
  await valueInput.fill(value)
  await screen.keyboard.press('Enter')
  await rowsWaiter
}

export async function selectOperatorByClick(
  screen: WebScreen,
  columnName: string,
  operator: string
) {
  await expect(screen.getByTestId(`filter-menu-item-${operator}`)).toBeVisible()
  await screen.getByTestId(`filter-menu-item-${operator}`).click()
  await expect(screen.getByTestId(`filter-value-${columnName}`)).toBeFocused()
}

export async function addFilterWithDropdownValue(
  { screen, context }: Web,
  ref: string,
  columnName: string,
  operator: string,
  optionValue: string
) {
  await selectColumnFilter({ screen, context }, columnName)
  await selectOperatorByClick(screen, columnName, operator)
  const rowsWaiter = createApiResponseWaiter(context, 'pg-meta', ref, 'query?key=table-rows-')
  await expect(screen.getByTestId(`filter-menu-item-${optionValue}`)).toBeVisible()
  await screen.getByTestId(`filter-menu-item-${optionValue}`).click()
  await rowsWaiter
}

export async function switchProperty(
  screen: WebScreen,
  currentColumnName: string,
  newColumnName: string
) {
  const conditionEl = screen.getByTestId(`filter-condition-${currentColumnName}`)
  await conditionEl
    .getByRole('button', `Change property from ${currentColumnName}`, { exact: false })
    .click()

  const searchInput = screen.getByTestId(`filter-property-search-${currentColumnName}`)
  await expect(searchInput).toBeVisible()

  await searchInput.fill(newColumnName)

  await expect(screen.getByTestId(`filter-menu-item-${newColumnName}`)).toBeVisible()
  await screen.getByTestId(`filter-menu-item-${newColumnName}`).click()

  await expect(screen.getByTestId(`filter-condition-${newColumnName}`)).toBeVisible()
}

export async function setupFilterBarPage(context: WebContext, ref: string, editorUrl: string) {
  const loadPromise = waitForTableToLoad(context, ref)
  await context.screen.navigate(editorUrl)
  await loadPromise
}
