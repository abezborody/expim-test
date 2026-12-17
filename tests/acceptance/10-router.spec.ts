import { expect, test, type Page } from 'playwright/test'

async function resetDemo(request: {
  post: (url: string) => Promise<{ status: () => number }>
}): Promise<void> {
  const response = await request.post('/api/demo/reset')
  expect(response.status()).toBe(204)
}

test.beforeEach(async ({ request }) => {
  await resetDemo(request)
})

test.afterEach(async ({ request }) => {
  await resetDemo(request)
})

async function expectPathname(page: Page, pathname: string): Promise<URL> {
  await expect.poll(() => new URL(page.url()).pathname).toBe(pathname)
  return new URL(page.url())
}

async function expectSearchParam(
  page: Page,
  key: string,
  value: string | null,
): Promise<void> {
  await expect.poll(() => new URL(page.url()).searchParams.get(key)).toBe(value)
}

async function selectOption(
  page: Page,
  label: string,
  option: string,
): Promise<void> {
  await page.getByRole('combobox', { name: label }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

test('resolves direct paths, unknown paths and legacy hashes to canonical routes', async ({
  page,
}) => {
  await page.goto('/inventory')
  await expect(
    page.getByRole('heading', { name: 'Остатки', level: 1 }),
  ).toBeVisible()
  const directInventoryUrl = await expectPathname(page, '/inventory')
  expect(directInventoryUrl.search).toBe('')
  expect(directInventoryUrl.hash).toBe('')
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-01')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-07')
  await expect(
    page.getByRole('button', { name: 'Партии товара Товар А', exact: true }),
  ).toBeVisible()

  await page.goto('/report?from=2026-12-06&to=2026-12-06')
  await expect(
    page.getByRole('heading', { name: 'Отчёт по товарам', level: 1 }),
  ).toBeVisible()
  expect(new URL(page.url()).pathname).toBe('/report')
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-06')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-06')

  await page.goto('/missing/unknown-path')
  await expect(
    page.getByRole('heading', { name: 'Финансовый обзор', level: 1 }),
  ).toBeVisible()
  const unknown = await expectPathname(page, '/')
  expect(unknown.hash).toBe('')
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-01')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-07')

  const legacyRoutes = [
    { hash: '/#overview', path: '/', heading: 'Финансовый обзор' },
    { hash: '/#inventory', path: '/inventory', heading: 'Остатки' },
    { hash: '/#report', path: '/report', heading: 'Отчёт по товарам' },
    { hash: '/#journal', path: '/journal', heading: 'Журнал' },
  ]
  for (const route of legacyRoutes) {
    await page.goto('about:blank')
    await page.goto(route.hash)
    await expect(
      page.getByRole('heading', { name: route.heading, level: 1 }),
    ).toBeVisible()
    await expect
      .poll(() => {
        const url = new URL(page.url())
        return `${url.pathname}${url.search}${url.hash}`
      })
      .toBe(route.path)
  }

  await page.goto('about:blank')
  const historyBefore = await page.evaluate(() => history.length)
  await page.goto('/#journal?metric=profit')
  await expect(
    page.getByText('Продажи · Прибыль', { exact: true }).first(),
  ).toBeVisible()
  await expect
    .poll(() => {
      const url = new URL(page.url())
      return `${url.pathname}${url.search}${url.hash}`
    })
    .toBe('/journal?metric=profit')
  expect(await page.evaluate(() => history.length)).toBe(historyBefore + 1)
})

test('restores the shared period from URL across screens, reload and history', async ({
  page,
}) => {
  await page.goto('/?from=2026-12-03&to=2026-12-04')
  await expect(
    page.getByRole('heading', { name: 'Финансовый обзор', level: 1 }),
  ).toBeVisible()
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-03')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-04')
  await expect(
    page
      .getByRole('region', { name: 'Показатели за период' })
      .getByText('6 800 ₽', { exact: true }),
  ).toBeVisible()

  await page.getByRole('link', { name: 'Остатки', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Остатки', level: 1 }),
  ).toBeVisible()
  const inventoryUrl = await expectPathname(page, '/inventory')
  expect(inventoryUrl.searchParams.get('from')).toBe('2026-12-03')
  expect(inventoryUrl.searchParams.get('to')).toBe('2026-12-04')
  await expect(page.getByText('на 04.12.2026')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Партии товара Товар Б', exact: true }),
  ).toBeVisible()

  await page.getByRole('link', { name: 'Операции', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Журнал', level: 1 }),
  ).toBeVisible()
  const journalUrl = await expectPathname(page, '/journal')
  expect(journalUrl.searchParams.get('from')).toBe('2026-12-03')
  expect(journalUrl.searchParams.get('to')).toBe('2026-12-04')
  await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(2)

  await page.getByRole('link', { name: 'Отчёт по товарам', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Отчёт по товарам', level: 1 }),
  ).toBeVisible()
  const reportUrl = await expectPathname(page, '/report')
  expect(reportUrl.searchParams.get('from')).toBe('2026-12-03')
  expect(reportUrl.searchParams.get('to')).toBe('2026-12-04')
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-03')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-04')

  await page.goBack()
  await expect(
    page.getByRole('heading', { name: 'Журнал', level: 1 }),
  ).toBeVisible()
  const backUrl = await expectPathname(page, '/journal')
  expect(backUrl.searchParams.get('from')).toBe('2026-12-03')
  expect(backUrl.searchParams.get('to')).toBe('2026-12-04')
  await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(2)

  await page.goForward()
  await expect(
    page.getByRole('heading', { name: 'Отчёт по товарам', level: 1 }),
  ).toBeVisible()
  await expectPathname(page, '/report')
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-03')

  await page.reload()
  await expect(
    page.getByRole('heading', { name: 'Отчёт по товарам', level: 1 }),
  ).toBeVisible()
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-03')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-04')
})

test('keeps overview grouping and metric in URL and carries only the period between screens', async ({
  page,
}) => {
  await page.goto('/?groupBy=marketplace&metric=profit')
  await expect(
    page.getByRole('heading', { name: 'Финансовый обзор', level: 1 }),
  ).toBeVisible()
  const ranking = page.getByRole('region', { name: 'Аналитика за период' })
  await expect(
    page.getByRole('radio', { name: 'Маркетплейсы' }),
  ).toHaveAttribute('aria-checked', 'true')
  await expect(
    ranking.getByRole('radio', { name: 'Прибыль' }),
  ).toHaveAttribute('aria-checked', 'true')
  await expect(
    page.getByRole('table').getByRole('row').filter({ hasText: 'Ozon' }),
  ).toContainText('1 410 ₽')

  await page.reload()
  await expect(
    page.getByRole('radio', { name: 'Маркетплейсы' }),
  ).toHaveAttribute('aria-checked', 'true')
  await expect(
    ranking.getByRole('radio', { name: 'Прибыль' }),
  ).toHaveAttribute('aria-checked', 'true')

  await ranking.getByRole('radio', { name: 'Маржа' }).click()
  await expectSearchParam(page, 'metric', 'margin_percent')
  await expectSearchParam(page, 'groupBy', 'marketplace')

  const from = page.getByLabel('Начало периода')
  const to = page.getByLabel('Конец периода')
  await from.fill('2026-12-03')
  await to.fill('2026-12-03')
  await expect(from).toHaveValue('2026-12-03')
  await expect(to).toHaveValue('2026-12-03')
  await expectSearchParam(page, 'from', '2026-12-03')
  await expectSearchParam(page, 'to', '2026-12-03')
  await expectSearchParam(page, 'groupBy', 'marketplace')
  await expectSearchParam(page, 'metric', 'margin_percent')
  await expect(
    page.getByRole('radio', { name: 'Маркетплейсы' }),
  ).toHaveAttribute('aria-checked', 'true')
  await expect(
    ranking.getByRole('radio', { name: 'Маржа' }),
  ).toHaveAttribute('aria-checked', 'true')

  await page.getByRole('link', { name: 'Операции', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Журнал', level: 1 }),
  ).toBeVisible()
  const journalUrl = await expectPathname(page, '/journal')
  expect(journalUrl.searchParams.get('from')).toBe('2026-12-03')
  expect(journalUrl.searchParams.get('to')).toBe('2026-12-03')
  expect(journalUrl.searchParams.get('groupBy')).toBeNull()
  expect(journalUrl.searchParams.get('metric')).toBeNull()
  await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(1)

  await page.getByRole('link', { name: 'Обзор', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Финансовый обзор', level: 1 }),
  ).toBeVisible()
  const overviewUrl = await expectPathname(page, '/')
  expect(overviewUrl.searchParams.get('from')).toBe('2026-12-03')
  expect(overviewUrl.searchParams.get('to')).toBe('2026-12-03')
  expect(overviewUrl.searchParams.get('groupBy')).toBeNull()
  expect(overviewUrl.searchParams.get('metric')).toBeNull()
  await expect(page.getByRole('radio', { name: 'Товары' })).toHaveAttribute(
    'aria-checked',
    'true',
  )
  await expect(
    ranking.getByRole('radio', { name: 'Расходы' }),
  ).toHaveAttribute('aria-checked', 'true')

  await page.getByRole('radio', { name: 'Маркетплейсы' }).click()
  await expectSearchParam(page, 'groupBy', 'marketplace')
  await ranking.getByRole('radio', { name: 'Выручка' }).click()
  await expectSearchParam(page, 'metric', 'revenue')
})

test('validates period params and supports one open boundary and full history', async ({
  page,
}) => {
  const summaryRequests: string[] = []
  const operationRequests: string[] = []
  const inventoryRequests: string[] = []
  page.on('request', (outgoing) => {
    const url = new URL(outgoing.url())
    if (url.pathname === '/api/analytics/summary') summaryRequests.push(url.search)
    if (url.pathname === '/api/operations') operationRequests.push(url.search)
    if (url.pathname === '/api/inventory') inventoryRequests.push(url.search)
  })

  await page.goto('/?from=2026-12-07&to=2026-12-01&groupBy=invalid&metric=invalid')
  const summary = page.getByRole('region', { name: 'Показатели за период' })
  await expect(summary.getByText('1 610 ₽', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-01')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-07')
  await expect(page.getByRole('radio', { name: 'Товары' })).toHaveAttribute(
    'aria-checked',
    'true',
  )
  await expect(
    page
      .getByRole('region', { name: 'Аналитика за период' })
      .getByRole('radio', { name: 'Расходы' }),
  ).toHaveAttribute('aria-checked', 'true')
  await expect(
    page.getByText('Не удалось загрузить обзор', { exact: true }),
  ).toHaveCount(0)
  expect(summaryRequests.length).toBeGreaterThan(0)
  expect(
    summaryRequests.every(
      (search) => search === '?date_from=2026-12-01&date_to=2026-12-07',
    ),
  ).toBe(true)

  summaryRequests.length = 0
  await page.goto('/?from=2026-02-30&to=2026-03-01')
  await expect(summary.getByText('1 610 ₽', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-01')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-07')
  expect(summaryRequests.length).toBeGreaterThan(0)
  expect(
    summaryRequests.every(
      (search) => search === '?date_from=2026-12-01&date_to=2026-12-07',
    ),
  ).toBe(true)

  await page.goto('/journal?from=2026-12-03')
  await expect(
    page.getByRole('heading', { name: 'Журнал', level: 1 }),
  ).toBeVisible()
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-03')
  await expect(page.getByLabel('Конец периода')).toHaveValue('')
  await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(5)
  expect(operationRequests.at(-1)).toBe('?date_from=2026-12-03')

  await page.goto('/inventory?to=2026-12-03')
  await expect(
    page.getByRole('heading', { name: 'Остатки', level: 1 }),
  ).toBeVisible()
  await expect(page.getByLabel('Начало периода')).toHaveValue('')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-03')
  await expect(page.getByText('на 03.12.2026')).toBeVisible()
  expect(inventoryRequests.at(-1)).toBe('?date_to=2026-12-03')

  await page.goto('/journal?from=&to=')
  await expect(page.getByLabel('Начало периода')).toHaveValue('')
  await expect(page.getByLabel('Конец периода')).toHaveValue('')
  await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(6)
  expect(operationRequests.at(-1)).toBe('')
})

test('restores journal filters from URL, updates them on change and drops them on navigation', async ({
  page,
}) => {
  await page.goto('/journal?kind=sale&product=1&marketplace=wb')
  await expect(
    page.getByRole('heading', { name: 'Журнал', level: 1 }),
  ).toBeVisible()
  const rows = page.getByRole('table').locator('tbody tr')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('06.12.2026')
  await expect(rows.first()).toContainText('WB')
  await expect(page.getByRole('combobox', { name: 'Тип операции' })).toContainText(
    'Продажи',
  )
  await expect(page.getByRole('combobox', { name: 'Товар' })).toContainText(
    'Товар А',
  )
  await expect(page.getByRole('combobox', { name: 'Площадка' })).toContainText(
    'WB',
  )

  await page.reload()
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('06.12.2026')

  await selectOption(page, 'Площадка', 'Ozon')
  await expectSearchParam(page, 'marketplace', 'ozon')
  await expectSearchParam(page, 'kind', 'sale')
  await expectSearchParam(page, 'product', '1')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('05.12.2026')

  await selectOption(page, 'Площадка', 'WB')
  await page.getByLabel('Начало периода').fill('2026-12-06')
  await page.getByLabel('Конец периода').fill('2026-12-06')
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-06')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-06')
  await expectSearchParam(page, 'from', '2026-12-06')
  await expectSearchParam(page, 'to', '2026-12-06')
  await expectSearchParam(page, 'kind', 'sale')
  await expectSearchParam(page, 'product', '1')
  await expectSearchParam(page, 'marketplace', 'wb')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('06.12.2026')

  await page.getByRole('link', { name: 'Обзор', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Финансовый обзор', level: 1 }),
  ).toBeVisible()
  const overviewUrl = await expectPathname(page, '/')
  expect(overviewUrl.searchParams.get('from')).toBe('2026-12-06')
  expect(overviewUrl.searchParams.get('to')).toBe('2026-12-06')
  expect(overviewUrl.searchParams.get('kind')).toBeNull()
  expect(overviewUrl.searchParams.get('product')).toBeNull()
  expect(overviewUrl.searchParams.get('marketplace')).toBeNull()

  await page.goBack()
  await expect(
    page.getByRole('heading', { name: 'Журнал', level: 1 }),
  ).toBeVisible()
  const journalUrl = await expectPathname(page, '/journal')
  expect(journalUrl.searchParams.get('kind')).toBe('sale')
  expect(journalUrl.searchParams.get('product')).toBe('1')
  expect(journalUrl.searchParams.get('marketplace')).toBe('wb')
  expect(journalUrl.searchParams.get('from')).toBe('2026-12-06')
  await expect(page.getByRole('combobox', { name: 'Площадка' })).toContainText(
    'WB',
  )
  await expect(rows).toHaveCount(1)
})

test('handles journal metric and ignores invalid filter params', async ({
  page,
}) => {
  await page.goto('/journal?metric=profit&from=2026-12-03&to=2026-12-07')
  await expect(
    page.getByRole('heading', { name: 'Журнал', level: 1 }),
  ).toBeVisible()
  await expect(
    page.getByText('Продажи · Прибыль', { exact: true }).first(),
  ).toBeVisible()
  await expect(
    page.getByText('Только продажи · 3 из 5 операций', { exact: true }),
  ).toBeVisible()
  const rows = page.getByRole('table').locator('tbody tr')
  await expect(rows).toHaveCount(3)
  await expectSearchParam(page, 'metric', 'profit')

  await page.getByRole('link', { name: 'Все операции', exact: true }).click()
  await expectPathname(page, '/journal')
  await expectSearchParam(page, 'metric', null)
  await expectSearchParam(page, 'from', '2026-12-03')
  await expectSearchParam(page, 'to', '2026-12-07')
  await expect(
    page.getByRole('heading', { name: 'Журнал', level: 1 }),
  ).toBeVisible()
  await expect(rows).toHaveCount(5)

  await page.goto(
    '/journal?kind=sale&product=not-a-number&marketplace=wb&metric=unknown',
  )
  await expect(
    page.getByRole('heading', { name: 'Журнал', level: 1 }),
  ).toBeVisible()
  await expect(page.getByText('Операции за период', { exact: true })).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Тип операции' })).toContainText(
    'Продажи',
  )
  await expect(page.getByRole('combobox', { name: 'Товар' })).toContainText(
    'Все товары',
  )
  await expect(page.getByRole('combobox', { name: 'Площадка' })).toContainText(
    'WB',
  )
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('06.12.2026')
  await expect(rows.first()).toContainText('WB')
})

test('confirmed demo reset restores default period and filters on the current page', async ({
  page,
}) => {
  await page.goto(
    '/journal?from=2026-12-03&to=2026-12-07&kind=sale&product=1&marketplace=wb',
  )
  await expect(
    page.getByRole('heading', { name: 'Журнал', level: 1 }),
  ).toBeVisible()
  await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(1)
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-03')

  await page.getByRole('button', { name: 'Сбросить демо', exact: true }).click()
  const cancelDialog = page.getByRole('dialog')
  await expect(cancelDialog).toBeVisible()
  await cancelDialog.getByRole('button', { name: 'Отмена', exact: true }).click()
  await expect(cancelDialog).toHaveCount(0)
  expect(new URL(page.url()).searchParams.get('kind')).toBe('sale')
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-03')

  await page.getByRole('button', { name: 'Сбросить демо', exact: true }).click()
  const confirmDialog = page.getByRole('dialog')
  await expect(confirmDialog).toBeVisible()
  await confirmDialog.getByRole('button', { name: 'Сбросить', exact: true }).click()
  await expect(confirmDialog).toHaveCount(0)
  await expectPathname(page, '/journal')
  await expect(
    page.getByRole('heading', { name: 'Журнал', level: 1 }),
  ).toBeVisible()
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-01')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-07')
  await expect(page.getByRole('combobox', { name: 'Тип операции' })).toContainText(
    'Все операции',
  )
  await expect(page.getByRole('combobox', { name: 'Товар' })).toContainText(
    'Все товары',
  )
  await expect(page.getByRole('combobox', { name: 'Площадка' })).toContainText(
    'Все площадки',
  )
  await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(6)

  const resetUrl = new URL(page.url())
  expect(resetUrl.searchParams.get('kind')).toBeNull()
  expect(resetUrl.searchParams.get('product')).toBeNull()
  expect(resetUrl.searchParams.get('marketplace')).toBeNull()
  expect(resetUrl.searchParams.get('metric')).toBeNull()
  const from = resetUrl.searchParams.get('from')
  const to = resetUrl.searchParams.get('to')
  if (from !== null || to !== null) {
    expect(from).toBe('2026-12-01')
    expect(to).toBe('2026-12-07')
  }
})
