import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, test, type APIRequestContext, type Page } from 'playwright/test'

interface ApiSummary {
  sold_quantity: number
  revenue: number
  cost: number
  expenses: {
    commission: number
    logistics: number
    advertising: number
  }
  expense_total: number
  profit: number
  margin_percent: string | null
  expense_percent: string | null
  stock_quantity: number
  stock_value: number
}

interface ApiInventoryItem {
  product_id: number
  quantity: number
  value: number
  average_unit_cost: number
  batches: unknown[]
}

const baseline: ApiSummary = {
  sold_quantity: 5,
  revenue: 690000,
  cost: 400000,
  expenses: { commission: 69000, logistics: 27000, advertising: 33000 },
  expense_total: 129000,
  profit: 161000,
  margin_percent: '23.33',
  expense_percent: '18.70',
  stock_quantity: 4,
  stock_value: 280000,
}

const day03: ApiSummary = {
  sold_quantity: 0,
  revenue: 0,
  cost: 0,
  expenses: { commission: 0, logistics: 0, advertising: 0 },
  expense_total: 0,
  profit: 0,
  margin_percent: null,
  expense_percent: null,
  stock_quantity: 4,
  stock_value: 380000,
}

const day04: ApiSummary = {
  ...day03,
  stock_quantity: 9,
  stock_value: 680000,
}

const day06: ApiSummary = {
  sold_quantity: 1,
  revenue: 150000,
  cost: 100000,
  expenses: { commission: 15000, logistics: 5000, advertising: 10000 },
  expense_total: 30000,
  profit: 20000,
  margin_percent: '13.33',
  expense_percent: '20.00',
  stock_quantity: 6,
  stock_value: 400000,
}

async function getSummary(
  request: APIRequestContext,
  search: string,
): Promise<ApiSummary> {
  const response = await request.get(`/api/analytics/summary${search}`)
  expect(response.status()).toBe(200)
  return (await response.json()) as ApiSummary
}

async function getInventoryTotals(
  request: APIRequestContext,
  dateTo: string,
): Promise<{ quantity: number; value: number }> {
  const response = await request.get(
    `/api/inventory?date_to=${encodeURIComponent(dateTo)}`,
  )
  expect(response.status()).toBe(200)
  const items = (await response.json()) as ApiInventoryItem[]
  return {
    quantity: items.reduce((total, item) => total + item.quantity, 0),
    value: items.reduce((total, item) => total + item.value, 0),
  }
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflowing = await page.evaluate(
    () => document.documentElement.scrollWidth > innerWidth,
  )
  expect(overflowing).toBe(false)
}

test('shows the default period overview from the live API and expense categories', async ({
  page,
  request,
}) => {
  const summaryRequests: string[] = []
  page.on('request', (requestEvent) => {
    const url = new URL(requestEvent.url())
    if (url.pathname === '/api/analytics/summary') {
      summaryRequests.push(url.search)
    }
  })

  expect(
    await getSummary(request, '?date_from=2026-12-01&date_to=2026-12-07'),
  ).toEqual(baseline)

  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Финансовый обзор' }),
  ).toBeVisible()
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-01')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-07')

  const indicators = page.getByRole('region', { name: 'Показатели за период' })
  await expect(indicators.getByRole('group')).toHaveText([
    /^Выручка\s*6 900 ₽$/,
    /^Расходы\s*1 290 ₽$/,
    /^Прибыль\s*1 610 ₽$/,
    /^Маржинальность\s*23,33%$/,
  ])
  await expect(indicators.getByRole('button')).toHaveCount(1)
  await expect(indicators.getByRole('button')).toHaveText(/^В товарах\s*2 800 ₽$/)

  await expect(page.getByRole('region', { name: 'Показатели за период' }).getByText('Прибыль', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Показатели за период' }).getByText('1 610 ₽', { exact: true })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Маржинальность' }).getByText('23,33%', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Показатели за период' }).getByText('6 900 ₽', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Показатели за период' }).getByText('1 290 ₽', { exact: true })).toBeVisible()
  await expect(
    page.getByText('В товарах', { exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('region', { name: 'Показатели за период' }).getByText('2 800 ₽', { exact: true })).toBeVisible()

  await expect(
    page.getByText('Расходы по категориям', { exact: true }),
  ).toBeVisible()
  for (const [label, value] of [
    ['Комиссия', '690 ₽'],
    ['Логистика', '270 ₽'],
    ['Реклама', '330 ₽'],
  ]) {
    await expect(page.getByText(label, { exact: true }).first()).toBeVisible()
    await expect(page.getByText(value, { exact: true }).first()).toBeVisible()
  }
  const ranking = page.getByRole('region', { name: 'Аналитика за период' })
  await expect(ranking.getByRole('radio', { name: 'Расходы' })).toHaveAttribute('aria-checked', 'true')
  await expect(ranking.getByText('850 ₽', { exact: true })).toBeVisible()
  await expect(ranking.getByText('440 ₽', { exact: true })).toBeVisible()
  await expect(ranking.getByText(/Лидер по расходам:/)).toContainText('Товар А')
  await expect(ranking.getByText('1 290 ₽', { exact: true })).toBeVisible()
  const expenseBreakdown = page.getByRole('region', { name: 'Расходы по категориям' })
  await expect(ranking.locator('[style*="conic-gradient"]')).toBeVisible()
  await expect(expenseBreakdown.getByRole('listitem')).toHaveCount(3)
  for (const text of ['53,5%', '25,6%', '20,9%', '1 290 ₽']) {
    await expect(expenseBreakdown.getByText(text, { exact: true })).toBeVisible()
  }
  expect(summaryRequests.length).toBeGreaterThan(0)
  expect(
    summaryRequests.every(
      (search) => search === '?date_from=2026-12-01&date_to=2026-12-07',
    ),
  ).toBe(true)
  await expectNoHorizontalOverflow(page)
})

test('labels the charts and opens a calendar from each date field', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Аналитика за период' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Отчет по товарам', exact: true })).toBeVisible()
  const ranking = page.getByRole('region', { name: 'Аналитика за период' })
  await expect(ranking.getByRole('radio', { name: 'Расходы' })).toHaveAttribute('aria-checked', 'true')
  await expect(ranking.getByRole('radio', { name: 'Выручка' })).toBeVisible()
  await expect(ranking.getByRole('radio', { name: 'Прибыль' })).toBeVisible()
  await expect(ranking.getByRole('radio', { name: 'Маржа' })).toBeVisible()
  await expect(ranking.getByRole('listitem')).toHaveCount(2)
  await expect(ranking.getByText(/Лидер по расходам:/)).toContainText('Товар А')
  await expect(page.locator('.recharts-pie-sector')).toHaveCount(0)

  const start = page.getByLabel('Начало периода', { exact: true })
  const end = page.getByLabel('Конец периода', { exact: true })
  const reset = page.getByRole('button', { name: 'Сбросить демо', exact: true })
  await expect(reset).toHaveText('')
  await expect(page.getByText('Начало периода', { exact: true })).toHaveCount(0)
  await expect(page.getByText('Конец периода', { exact: true })).toHaveCount(0)
  const [startBox, endBox, resetBox] = await Promise.all(
    [start, end, reset].map((control) => control.boundingBox()),
  )
  expect(startBox?.y).toBe(endBox?.y)
  if (page.viewportSize()!.width >= 768) expect(startBox?.y).toBe(resetBox?.y)

  await start.click()
  const startCalendar = page.getByRole('dialog', { name: 'Календарь · Начало периода' })
  await expect(startCalendar).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await page.keyboard.press('Escape')
  await expect(startCalendar).toBeHidden()
  await expect(start).toBeFocused()

  await start.press('Enter')
  const startDay = startCalendar.getByRole('grid').getByRole('button').filter({ hasText: /^2$/ })
  await startDay.focus()
  await page.keyboard.press('ArrowRight')
  await expect(startCalendar.getByRole('grid').getByRole('button').filter({ hasText: /^3$/ })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(startCalendar).toBeHidden()
  await expect(start).toBeFocused()
  await expect(start).toHaveValue('2026-12-03')
  await expect(end).toHaveValue('2026-12-07')

  await end.click()
  const endCalendar = page.getByRole('dialog', { name: 'Календарь · Конец периода' })
  await endCalendar.getByRole('grid').getByRole('button').filter({ hasText: /^4$/ }).click()
  await expect(end).toHaveValue('2026-12-04')
  await expect(page.getByText('За этот период продаж нет', { exact: true })).toBeVisible()

  await end.press('Enter')
  await endCalendar.getByRole('button', { name: 'Очистить дату' }).click()
  await expect(end).toHaveValue('')
  await expect(start).toHaveValue('2026-12-03')
})

test('shows zero-sales days 03 and 04 with closing stock and dashed percentages', async ({
  page,
  request,
}) => {
  expect(
    await getSummary(request, '?date_from=2026-12-01&date_to=2026-12-03'),
  ).toEqual(day03)
  expect(
    await getSummary(request, '?date_from=2026-12-01&date_to=2026-12-04'),
  ).toEqual(day04)

  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Показатели за период' }).getByText('1 610 ₽', { exact: true })).toBeVisible()

  const end = page.getByLabel('Конец периода')
  await end.focus()
  await expect(end).toBeFocused()
  await end.fill('2026-12-03')
  await expect(
    page.getByText('В товарах', { exact: true }),
  ).toBeVisible()
  await expect(
    page.getByText('За этот период продаж нет', { exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('group', { name: 'Маржинальность' }).getByText('—', { exact: true })).toBeVisible()
  await expect(page.getByText('3 800 ₽', { exact: true })).toBeVisible()
  expect(
    await page.getByText('0 ₽', { exact: true }).count(),
  ).toBeGreaterThanOrEqual(3)
  const totals03 = await getInventoryTotals(request, '2026-12-03')
  expect(totals03).toEqual({ quantity: 4, value: 380000 })
  expect(totals03.quantity).toBe(day03.stock_quantity)
  expect(totals03.value).toBe(day03.stock_value)

  await end.fill('2026-12-04')
  await expect(
    page.getByText('В товарах', { exact: true }),
  ).toBeVisible()
  await expect(
    page.getByText('За этот период продаж нет', { exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('group', { name: 'Маржинальность' }).getByText('—', { exact: true })).toBeVisible()
  await expect(page.getByText('6 800 ₽', { exact: true })).toBeVisible()
  const ranking = page.getByRole('region', { name: 'Аналитика за период' })
  await expect(ranking.getByText('Нет данных за период', { exact: true })).toBeVisible()
  const totals04 = await getInventoryTotals(request, '2026-12-04')
  expect(totals04).toEqual({ quantity: 9, value: 680000 })
  expect(totals04.quantity).toBe(day04.stock_quantity)
  expect(totals04.value).toBe(day04.stock_value)
  await expectNoHorizontalOverflow(page)
})

test('shows 06.12 alone with FIFO cost, expenses, profit and closing stock', async ({
  page,
  request,
}) => {
  expect(
    await getSummary(request, '?date_from=2026-12-06&date_to=2026-12-06'),
  ).toEqual(day06)

  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Показатели за период' }).getByText('1 610 ₽', { exact: true })).toBeVisible()

  await page.getByLabel('Начало периода').fill('2026-12-06')
  await page.getByLabel('Конец периода').fill('2026-12-06')
  await expect(
    page.getByText('В товарах', { exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('region', { name: 'Показатели за период' }).getByText('200 ₽', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Показатели за период' }).getByText('1 500 ₽', { exact: true })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Маржинальность' }).getByText('13,33%', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Показатели за период' }).getByText('300 ₽', { exact: true })).toBeVisible()
  await expect(page.getByText('4 000 ₽', { exact: true })).toBeVisible()
  await expect(
    page.getByText('За этот период продаж нет', { exact: true }),
  ).toHaveCount(0)
  const totals06 = await getInventoryTotals(request, '2026-12-06')
  expect(totals06).toEqual({ quantity: 6, value: 400000 })
  expect(totals06.quantity).toBe(day06.stock_quantity)
  expect(totals06.value).toBe(day06.stock_value)
  await expectNoHorizontalOverflow(page)
})

test('rejects a reversed period at the API and replaces it with the default period in the UI', async ({
  page,
  request,
}) => {
  const response = await request.get(
    '/api/analytics/summary?date_from=2026-12-07&date_to=2026-12-01',
  )
  expect(response.status()).toBe(422)
  const body = (await response.json()) as { detail: Record<string, unknown>[] }
  expect(Array.isArray(body.detail)).toBe(true)
  expect(body.detail.length).toBeGreaterThan(0)
  for (const item of body.detail) {
    expect(item.loc).toBeInstanceOf(Array)
    expect(typeof item.msg).toBe('string')
    expect(typeof item.type).toBe('string')
  }

  const summaryRequests: URL[] = []
  page.on('request', (outgoing) => {
    const url = new URL(outgoing.url())
    if (url.pathname === '/api/analytics/summary') summaryRequests.push(url)
  })
  await page.goto('/')
  const summary = page.getByRole('region', { name: 'Показатели за период' })
  await expect(summary.getByText('1 610 ₽', { exact: true })).toBeVisible()
  const from = page.getByLabel('Начало периода')
  const to = page.getByLabel('Конец периода')
  await from.fill('2026-12-07')
  await to.fill('2026-12-01')
  await expect(from).toHaveValue('2026-12-01')
  await expect(to).toHaveValue('2026-12-07')
  await expect(summary.getByText('1 610 ₽', { exact: true })).toBeVisible()
  await expect(
    page.getByText('Не удалось загрузить обзор', { exact: true }),
  ).toHaveCount(0)
  expect(summaryRequests.length).toBeGreaterThan(0)
  for (const url of summaryRequests) {
    const dateFrom = url.searchParams.get('date_from') ?? ''
    const dateTo = url.searchParams.get('date_to') ?? ''
    expect(dateFrom <= dateTo).toBe(true)
  }
})

test('shows loading, retries a network failure from the keyboard and stays within the viewport', async ({
  page,
}) => {
  let summaryCalls = 0
  let fail = true
  let releaseRequests = () => {}
  const blocked = new Promise<void>((resolve) => {
    releaseRequests = resolve
  })
  await page.route('**/api/analytics/summary*', async (route) => {
    summaryCalls += 1
    if (fail) {
      await blocked
      await route.abort()
      return
    }
    await route.continue()
  })

  try {
    await page.goto('/')
    await expect(
      page.getByRole('status').filter({ hasText: 'Загрузка обзора' }),
    ).toBeAttached()
  } finally {
    releaseRequests()
  }
  await expect(
    page.getByText('Не удалось загрузить обзор', { exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('alert')).toBeVisible()

  fail = false
  const callsBeforeRetry = summaryCalls
  const retry = page.getByRole('button', { name: 'Повторить', exact: true })
  let reached = false
  for (let index = 0; index < 30; index += 1) {
    await page.keyboard.press('Tab')
    if (await retry.evaluate((element) => element === document.activeElement)) {
      reached = true
      break
    }
  }
  expect(reached).toBe(true)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('region', { name: 'Показатели за период' }).getByText('1 610 ₽', { exact: true })).toBeVisible()
  expect(summaryCalls).toBeGreaterThan(callsBeforeRetry)
  await page.unroute('**/api/analytics/summary*')
  await expectNoHorizontalOverflow(page)
})

test('isolated API scenarios reconcile summary SQL and responses with SPEC', async (
  { request },
  testInfo,
) => {
  test.skip(testInfo.project.name !== 'desktop', 'API-level check runs once')
  const health = await request.get('/api/health')
  expect(health.status()).toBe(200)
  const script = join(process.cwd(), 'tests/acceptance/overview_check.py')
  const result = spawnSync(
    'uv',
    ['run', '--directory', 'apps/api', 'python', script],
    {
      cwd: process.cwd(),
      encoding: 'utf8',
      timeout: 90000,
    },
  )
  expect(
    result.status,
    `${String(result.error ?? '')}\n${result.stdout}\n${result.stderr}`,
  ).toBe(0)
})

test('switches inclusive local periods and clears the preset on manual edits', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-02T12:00:00Z'))
  await page.goto('/')
  const start = page.getByLabel('Начало периода', { exact: true })
  const end = page.getByLabel('Конец периода', { exact: true })
  const presets = page.getByRole('group', { name: 'Последние дни, включая сегодня' })
  for (const [label, from] of [
    ['Сегодня', '2027-01-02'],
    ['3 дня', '2026-12-31'],
    ['7 дней', '2026-12-27'],
    ['30 дней', '2026-12-04'],
  ]) {
    const button = presets.getByRole('button', { name: label, exact: true })
    await button.press('Enter')
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await expect(start).toHaveValue(from)
    await expect(end).toHaveValue('2027-01-02')
  }
  await expectNoHorizontalOverflow(page)
  await start.fill('2026-12-05')
  await expect(presets.getByRole('button', { pressed: true })).toHaveCount(0)
})

test('keeps long rankings compact and exposes exact large amounts', async ({ page }) => {
  const groups = Array.from({ length: 20 }, (_, i) => ({
    key: i + 1,
    name: `Позиция ${i + 1}`,
    sale_ids: [i + 1],
    metrics: {
      ...baseline,
      expense_total: (i + 1) * 100,
      expenses: { commission: (i + 1) * 100, logistics: 0, advertising: 0 },
    },
  }))
  await page.route('**/api/analytics/breakdown**', route => route.fulfill({ json: groups }))
  await page.route('**/api/analytics/summary**', route => route.fulfill({ json: {
    ...baseline,
    revenue: 1234567890,
    profit: -125000000,
    stock_value: 124000000000,
    expenses: { commission: 21000, logistics: 0, advertising: 0 },
    expense_total: 21000,
  } }))
  await page.goto('/')
  const summary = page.getByRole('region', { name: 'Показатели за период' })
  const revenue = summary.getByText('12,35 млн ₽')
  await expect(revenue).toBeVisible()
  await expect(summary.getByText('−1,25 млн ₽')).toBeVisible()
  await expect(summary.getByText('1,24 млрд ₽')).toBeVisible()
  await revenue.hover()
  const tooltip = summary.getByRole('tooltip')
  await expect(tooltip).toHaveText('12 345 678,90 ₽')
  await page.mouse.move(0, 0)
  const info = summary.getByRole('button', { name: /Точная сумма, Выручка/ })
  await info.focus()
  await expect(tooltip).toBeVisible()
  await info.press('Escape')
  await expect(tooltip).toHaveCount(0)
  await summary.getByRole('button', { name: /Точная сумма, В товарах/ }).click()
  await expect(tooltip).toHaveText('1 240 000 000 ₽')
  const ranking = page.getByRole('region', { name: 'Аналитика за период' })
  const expenses = page.getByRole('region', { name: 'Расходы по категориям' })
  await expect(ranking.getByRole('listitem')).toHaveCount(6)
  await expect(ranking.getByRole('listitem').last()).toContainText('Другие (15)120 ₽')
  await expect(expenses.getByRole('listitem')).toHaveCount(3)
  await expect(expenses.getByRole('link', { name: /Комиссия/ })).toContainText('210 ₽')
  await ranking.getByRole('button', { name: 'Показать все (20)' }).press('Enter')
  await expect(ranking.getByRole('listitem')).toHaveCount(20)
  await expect(ranking.getByRole('listitem').last()).toContainText('Позиция 1')
  await ranking.getByRole('button', { name: 'Свернуть' }).press('Space')
  await expectNoHorizontalOverflow(page)
})

test.describe('touch access to large amounts', () => {
  test.use({ hasTouch: true })

  test('shows the exact stock value separately from opening inventory', async ({ page }) => {
    await page.route('**/api/analytics/summary**', route => route.fulfill({
      json: { ...baseline, stock_value: 123456789 },
    }))
    await page.goto('/')
    const summary = page.getByRole('region', { name: 'Показатели за период' })
    await summary.getByRole('button', { name: /Точная сумма, В товарах/ }).tap()
    await expect(summary.getByRole('tooltip')).toHaveText('1 234 567,89 ₽')
    await summary.getByRole('button', { name: /^В товарах/ }).tap()
    await expect(summary).toHaveCount(0)
  })
})

test('expense links retain period and grouping independently of the ranked metric', async ({ page }) => {
  await page.goto('/?from=2026-12-05&groupBy=marketplace&metric=revenue&to=2026-12-07')
  const card = page.getByRole('region', { name: 'Расходы по категориям' })
  const link = card.getByRole('link', { name: /Комиссия/ })
  await expect(link).toContainText('53,5%')
  await expect(link).toHaveAttribute('href', '/report?expense=commission&from=2026-12-05&groupBy=marketplace&to=2026-12-07')
  await link.press('Enter')
  await expect(page.getByText('540 ₽', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('150 ₽', { exact: true }).first()).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await page.goBack()
  await expect(link).toBeVisible()
})
