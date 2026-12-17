import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type APIRequestContext, type Page } from 'playwright/test'

interface ApiBatch {
  batch_id: number
  date: string
  quantity: number
  unit_cost: number
  value: number
}

interface ApiInventoryItem {
  product_id: number
  quantity: number
  value: number
  average_unit_cost: number
  batches: ApiBatch[]
}

interface InventorySnapshot {
  product_id: number
  quantity: number
  value: number
  average_unit_cost: number
  batches: Omit<ApiBatch, 'batch_id'>[]
}

const expected03: InventorySnapshot[] = [
  {
    product_id: 1,
    quantity: 4,
    value: 380000,
    average_unit_cost: 95000,
    batches: [
      { date: '2026-12-01', quantity: 1, unit_cost: 80000, value: 80000 },
      { date: '2026-12-03', quantity: 3, unit_cost: 100000, value: 300000 },
    ],
  },
]

const expected04: InventorySnapshot[] = [
  expected03[0],
  {
    product_id: 2,
    quantity: 5,
    value: 300000,
    average_unit_cost: 60000,
    batches: [
      { date: '2026-12-04', quantity: 5, unit_cost: 60000, value: 300000 },
    ],
  },
]

const expected07: InventorySnapshot[] = [
  {
    product_id: 1,
    quantity: 1,
    value: 100000,
    average_unit_cost: 100000,
    batches: [
      { date: '2026-12-03', quantity: 1, unit_cost: 100000, value: 100000 },
    ],
  },
  {
    product_id: 2,
    quantity: 3,
    value: 180000,
    average_unit_cost: 60000,
    batches: [
      { date: '2026-12-04', quantity: 3, unit_cost: 60000, value: 180000 },
    ],
  },
]

function withoutBatchIds(items: ApiInventoryItem[]): InventorySnapshot[] {
  return items.map((item) => ({
    ...item,
    batches: item.batches.map((batch) => {
      expect(Number.isInteger(batch.batch_id) && batch.batch_id > 0).toBe(true)
      return {
        date: batch.date,
        quantity: batch.quantity,
        unit_cost: batch.unit_cost,
        value: batch.value,
      }
    }),
  }))
}

async function getInventory(
  request: APIRequestContext,
  dateTo?: string,
): Promise<ApiInventoryItem[]> {
  const path = dateTo
    ? `/api/inventory?date_to=${encodeURIComponent(dateTo)}`
    : '/api/inventory'
  const response = await request.get(path)
  expect(response.status()).toBe(200)
  return (await response.json()) as ApiInventoryItem[]
}

function productRow(page: Page, name: string) {
  return page.getByRole('row').filter({
    has: page.getByRole('button', { name: `Партии товара ${name}`, exact: true }),
  })
}

test('catalog and closing inventory match SPEC on 03.12 and 04.12', async ({
  page,
  request,
}) => {
  const fixture = JSON.parse(
    readFileSync(join(process.cwd(), 'docs/fixtures/demo.json'), 'utf8'),
  ) as { products: unknown[] }

  const productsResponse = await request.get('/api/products')
  expect(productsResponse.status()).toBe(200)
  expect(await productsResponse.json()).toEqual(fixture.products)

  await page.goto('/#inventory')
  await expect(page.getByText('на 07.12.2026')).toBeVisible()
  await expect(productRow(page, 'Товар Б')).toContainText('3 шт.')

  await page.getByLabel('Конец периода').fill('2026-12-03')
  await expect(page.getByText('на 03.12.2026')).toBeVisible()
  expect(withoutBatchIds(await getInventory(request, '2026-12-03'))).toEqual(expected03)
  const rowA03 = productRow(page, 'Товар А')
  await expect(rowA03).toContainText('4 шт.')
  await expect(rowA03).toContainText('3 800 ₽')
  await expect(rowA03).toContainText('950 ₽')
  await expect(productRow(page, 'Товар Б')).toHaveCount(0)

  await page.getByLabel('Конец периода').fill('2026-12-04')
  await expect(page.getByText('на 04.12.2026')).toBeVisible()
  const items04 = await getInventory(request, '2026-12-04')
  expect(withoutBatchIds(items04)).toEqual(expected04)
  expect(items04.reduce((total, item) => total + item.quantity, 0)).toBe(9)
  expect(items04.reduce((total, item) => total + item.value, 0)).toBe(680000)
  await expect(productRow(page, 'Товар А')).toContainText('4 шт.')
  await expect(productRow(page, 'Товар А')).toContainText('3 800 ₽')
  const rowB04 = productRow(page, 'Товар Б')
  await expect(rowB04).toContainText('5 шт.')
  await expect(rowB04).toContainText('3 000 ₽')
  await expect(rowB04).toContainText('600 ₽')

  const bodyOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > innerWidth,
  )
  expect(bodyOverflow).toBe(false)
})

test('07.12 closing stock matches SPEC and changing start date keeps stock', async ({
  page,
  request,
}) => {
  const inventoryRequests: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname === '/api/inventory') inventoryRequests.push(url.search)
  })

  await page.goto('/#inventory')
  await expect(page.getByText('на 07.12.2026')).toBeVisible()
  expect(withoutBatchIds(await getInventory(request, '2026-12-07'))).toEqual(expected07)
  await expect(productRow(page, 'Товар А')).toContainText('1 шт.')
  await expect(productRow(page, 'Товар А')).toContainText('1 000 ₽')
  const rowB = productRow(page, 'Товар Б')
  await expect(rowB).toContainText('3 шт.')
  await expect(rowB).toContainText('1 800 ₽')
  await expect(rowB).toContainText('600 ₽')
  expect(inventoryRequests.every((search) => search === '?date_to=2026-12-07')).toBe(true)

  const initialRequests = inventoryRequests.length
  await page.getByLabel('Начало периода').fill('2026-12-04')
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-04')
  await page.waitForTimeout(150)
  expect(inventoryRequests).toHaveLength(initialRequests)
  await expect(page.getByText('на 07.12.2026')).toBeVisible()
  await expect(productRow(page, 'Товар А')).toContainText('1 шт.')
  await expect(productRow(page, 'Товар Б')).toContainText('3 шт.')
})

test('navigation works from the keyboard and the desktop logo stays in place', async ({ page }) => {
  const width = page.viewportSize()?.width ?? 1280
  await page.goto('/#inventory')
  await expect(productRow(page, 'Товар А')).toBeVisible()

  if (width < 768) {
    const navigation = page.getByRole('navigation', { name: 'Основная навигация' })
    await expect(navigation).toHaveCSS('position', 'fixed')
    await expect(navigation).toHaveCSS('bottom', '0px')
    await expect(navigation.getByRole('link')).toHaveCount(4)
    const items = navigation.getByRole('listitem')
    await expect(items).toHaveCount(5)
    const navigationBox = await navigation.boundingBox()
    expect(navigationBox).not.toBeNull()
    const itemBoxes = await items.evaluateAll((elements) =>
      elements.map((element) => {
        const rect = element.getBoundingClientRect()
        return {
          top: rect.top,
          bottom: rect.bottom,
          left: rect.left,
          right: rect.right,
          width: rect.width,
          height: rect.height,
        }
      }),
    )
    expect(itemBoxes).toHaveLength(5)
    for (const box of itemBoxes) {
      expect(box.width).toBeGreaterThan(0)
      expect(box.height).toBeGreaterThan(0)
      expect(box.left).toBeGreaterThanOrEqual(0)
      expect(box.right).toBeLessThanOrEqual(width)
      expect(box.top).toBeGreaterThanOrEqual(navigationBox!.y - 1)
      expect(box.bottom).toBeLessThanOrEqual(navigationBox!.y + navigationBox!.height + 1)
    }
    expect(new Set(itemBoxes.map((box) => Math.round(box.top))).size).toBe(1)
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    const reportLink = navigation.getByRole('link', {
      name: 'Отчёт по товарам',
      exact: true,
    })
    await expect(reportLink).toBeVisible()
    const addOperation = items.last().getByRole('button', { name: 'Добавить операцию' })
    await expect(addOperation).toHaveAttribute('data-variant', 'ghost')
    await expect(addOperation).toHaveText('Операция')
    await addOperation.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Операция' })
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(addOperation).toBeFocused()
    await expect(navigation.getByRole('link', { name: 'Остатки' })).toHaveAttribute('aria-current', 'page')
    const journal = navigation.getByRole('link', { name: 'Операции' })
    await journal.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: 'Журнал', exact: true })).toBeVisible()
    await expect(journal).toHaveAttribute('aria-current', 'page')
    await reportLink.focus()
    await page.keyboard.press('Enter')
    await expect(
      page.getByRole('heading', { name: 'Отчёт по товарам', exact: true }),
    ).toBeVisible()
    await expect(reportLink).toHaveAttribute('aria-current', 'page')
    return
  }

  const trigger = page.getByRole('button', { name: 'Открыть меню', exact: true })
  const sidebar = page.locator('[data-slot="sidebar"]')
  const addOperation = sidebar.getByRole('button', { name: 'Добавить операцию' })
  await expect(addOperation).toHaveAttribute('data-variant', 'default')
  const brand = sidebar.locator('[data-sidebar="header"]')
  const mark = brand.getByText('E', { exact: true })
  const name = brand.getByText('EXPIM', { exact: true })
  const expandedMark = await mark.boundingBox()
  await trigger.focus()
  await page.keyboard.press('Enter')
  await expect(sidebar).toHaveAttribute('data-state', 'collapsed')
  await expect(brand.locator('a, button')).toHaveCount(0)
  await expect(name).toHaveCSS('position', 'absolute')
  await expect(mark).toHaveCSS('width', '28px')
  await expect(mark).toHaveCSS('height', '28px')
  await expect(addOperation).toHaveCSS('width', '32px')
  expect(await mark.boundingBox()).toEqual(expandedMark)
  await page.keyboard.press('Enter')
  await expect(sidebar).toHaveAttribute('data-state', 'expanded')
  await expect(name).toHaveCSS('position', 'static')
})

test('expands and collapses batches from the keyboard', async ({ page }) => {
  await page.goto('/#inventory')
  await page.getByLabel('Конец периода').fill('2026-12-03')
  await expect(page.getByText('на 03.12.2026')).toBeVisible()

  const toggle = page.getByRole('button', {
    name: 'Партии товара Товар А',
    exact: true,
  })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.focus()
  await expect(toggle).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')

  const contentId = await toggle.getAttribute('aria-controls')
  expect(contentId).toBeTruthy()
  const batches = page.locator(`#${contentId}`)
  await expect(batches).toBeVisible()
  await expect(batches).toContainText('01.12.2026')
  await expect(batches).toContainText('03.12.2026')
  await expect(batches).toContainText('1 шт.')
  await expect(batches).toContainText('3 шт.')
  await expect(batches).toContainText('800 ₽')
  await expect(batches).toContainText('1 000 ₽')
  await expect(batches).toContainText('3 000 ₽')

  const bodyOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > innerWidth,
  )
  expect(bodyOverflow).toBe(false)

  await page.keyboard.press(' ')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(batches).toHaveCount(0)
})

test('retries a failed inventory read from the keyboard', async ({ page }) => {
  let fail = true
  await page.route('**/api/inventory*', (route) =>
    fail ? route.abort() : route.continue(),
  )
  await page.goto('/#inventory')
  await expect(page.getByText('Не удалось загрузить остатки')).toBeVisible()
  await expect(page.getByRole('alert')).toBeVisible()

  const retry = page.getByRole('button', { name: 'Повторить', exact: true })
  let reached = false
  for (let index = 0; index < 20; index += 1) {
    await page.keyboard.press('Tab')
    if (await retry.evaluate((element) => element === document.activeElement)) {
      reached = true
      break
    }
  }
  expect(reached).toBe(true)

  fail = false
  await page.keyboard.press('Enter')
  await expect(productRow(page, 'Товар А')).toBeVisible()
  await expect(productRow(page, 'Товар Б')).toBeVisible()
  await page.unroute('**/api/inventory*')
})

test('clearing the end date loads full history instead of an empty warehouse', async ({
  page,
}) => {
  const inventoryQueries: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname === '/api/inventory') inventoryQueries.push(url.search)
  })

  await page.goto('/#inventory')
  await expect(page.getByText('на 07.12.2026')).toBeVisible()
  await expect(productRow(page, 'Товар А')).toContainText('1 шт.')
  const initialCount = inventoryQueries.length

  await page.getByLabel('Конец периода').fill('')
  await expect
    .poll(() => inventoryQueries.length, { timeout: 2000 })
    .toBeGreaterThan(initialCount)
  expect(inventoryQueries.slice(initialCount).every((search) => search === '')).toBe(true)
  await expect(productRow(page, 'Товар А')).toBeVisible()
  await expect(productRow(page, 'Товар Б')).toBeVisible()
  await expect(page.getByText('На складе нет товаров')).toHaveCount(0)
})

test('restart preserves additions and does not reload demo data', async (
  { request },
  testInfo,
) => {
  test.skip(testInfo.project.name !== 'desktop', 'API-level check runs once')
  const health = await request.get('/api/health')
  expect(health.status()).toBe(200)
  const script = join(process.cwd(), 'tests/acceptance/restart_check.py')
  const result = spawnSync(
    'uv',
    ['run', '--directory', 'apps/api', 'python', script],
    {
      cwd: process.cwd(),
      encoding: 'utf8',
      timeout: 60000,
    },
  )
  expect(
    result.status,
    `${String(result.error ?? '')}\n${result.stdout}\n${result.stderr}`,
  ).toBe(0)
})
