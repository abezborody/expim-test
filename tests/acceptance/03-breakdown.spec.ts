import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import {
  expect,
  test,
  type Locator,
  type Page,
} from 'playwright/test'

const edgeSummary = {
  sold_quantity: 3,
  revenue: 30000,
  cost: 40000,
  expense_total: 1000,
  expenses: { commission: 0, logistics: 0, advertising: 1000 },
  profit: -11000,
  margin_percent: '-36.67',
  expense_percent: '3.33',
  stock_quantity: 0,
  stock_value: 0,
}

const edgeGroups = [
  {
    key: 1,
    name: 'Товар А',
    metrics: {
      sold_quantity: 1,
      revenue: 20000,
      cost: 10000,
      expenses: { commission: 0, logistics: 0, advertising: 0 },
      expense_total: 0,
      profit: 10000,
      margin_percent: '50.00',
    },
    sale_ids: [1],
  },
  {
    key: 2,
    name: 'Товар Б',
    metrics: {
      sold_quantity: 1,
      revenue: 10000,
      cost: 20000,
      expenses: { commission: 0, logistics: 0, advertising: 0 },
      expense_total: 0,
      profit: -10000,
      margin_percent: '-100.00',
    },
    sale_ids: [2],
  },
  {
    key: 3,
    name: 'Товар В',
    metrics: {
      sold_quantity: 1,
      revenue: 0,
      cost: 10000,
      expenses: { commission: 0, logistics: 0, advertising: 1000 },
      expense_total: 1000,
      profit: -11000,
      margin_percent: null,
    },
    sale_ids: [3],
  },
]

function bodyRows(page: Page): Locator {
  return page.getByRole('table').locator('tbody tr')
}

function footerRow(page: Page): Locator {
  return page.getByRole('table').locator('tfoot tr')
}

async function rowCells(page: Page): Promise<string[][]> {
  return bodyRows(page).evaluateAll((rows) =>
    rows.map((row) =>
      Array.from(row.querySelectorAll('td')).map(
        (cell) => cell.textContent?.trim() ?? '',
      ),
    ),
  )
}

async function footerCells(page: Page): Promise<string[]> {
  return footerRow(page)
    .locator('td')
    .evaluateAll((cells) => cells.map((cell) => cell.textContent?.trim() ?? ''))
}

async function focusByKeyboard(page: Page, target: Locator): Promise<void> {
  for (let index = 0; index < 80; index += 1) {
    await page.keyboard.press('Tab')
    if (await target.evaluate((element) => element === document.activeElement)) {
      return
    }
  }
  throw new Error('target was not reachable with Tab')
}

async function setPeriod(page: Page, from: string, to: string): Promise<void> {
  const fromInput = page.getByLabel('Начало периода')
  const toInput = page.getByLabel('Конец периода')
  if (from > (await toInput.inputValue())) {
    await toInput.fill(to)
    await fromInput.fill(from)
  } else {
    await fromInput.fill(from)
    await toInput.fill(to)
  }
  await expect(fromInput).toHaveValue(from)
  await expect(toInput).toHaveValue(to)
}

async function expectNoBodyOverflow(page: Page): Promise<void> {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
  ).toBe(false)
}

async function expectTableScrollsInContainer(page: Page): Promise<void> {
  const overflow = await page
    .locator('[data-slot="table-container"]')
    .evaluate((element) => getComputedStyle(element).overflowX)
  expect(overflow).toBe('auto')
}

async function expectRowOrder(
  page: Page,
  expectedNames: string[],
  expectedBusinessValues: string[][],
): Promise<void> {
  await expect.poll(() => rowCells(page)).toEqual(
    expectedNames.map((name, index) => [name, ...expectedBusinessValues[index]]),
  )
}

test('shows SPEC product and marketplace rows, chart labels, summary total and keyboard grouping switch', async ({
  page,
}) => {
  const breakdownQueries: string[] = []
  page.on('request', (outgoing) => {
    const url = new URL(outgoing.url())
    if (url.pathname === '/api/analytics/breakdown') {
      breakdownQueries.push(url.search)
    }
  })

  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Финансовый обзор' }),
  ).toBeVisible()
  await expect(bodyRows(page)).toHaveCount(2)
  await expectRowOrder(
    page,
    ['Товар А', 'Товар Б'],
    [
      ['4 500 ₽', '2 800 ₽', '850 ₽', '850 ₽', '18,89%'],
      ['2 400 ₽', '1 200 ₽', '440 ₽', '760 ₽', '31,67%'],
    ],
  )
  await expect(footerRow(page)).toHaveCount(1)
  expect(await footerCells(page)).toEqual([
    'Итого',
    '6 900 ₽',
    '4 000 ₽',
    '1 290 ₽',
    '1 610 ₽',
    '23,33%',
  ])
  expect(breakdownQueries[0]).toBe(
    '?date_from=2026-12-01&date_to=2026-12-07&group_by=product',
  )

  const chart = page.getByRole('region', { name: 'Аналитика за период' })
  for (const text of ['Товар А', 'Товар Б', '850 ₽', '440 ₽']) {
    await expect(chart.getByText(text, { exact: true }).first()).toBeVisible()
  }
  await expect(chart.getByRole('radio', { name: 'Расходы' })).toHaveAttribute('aria-checked', 'true')
  await expect(chart.getByText(/Лидер по расходам:/)).toContainText('Товар А')
  const expenseBreakdown = page.getByRole('region', { name: 'Расходы по категориям' })
  for (const text of ['690 ₽', '270 ₽', '330 ₽', '1 290 ₽', '53,5%', '25,6%', '20,9%']) {
    await expect(expenseBreakdown.getByText(text, { exact: true }).first()).toBeVisible()
  }
  const summary = page.getByRole('region', { name: 'Показатели за период' })
  await expect(summary.getByText('1 610 ₽', { exact: true })).toBeVisible()
  await expect(summary.getByRole('group', { name: 'Маржинальность' }).getByText('23,33%', { exact: true })).toBeVisible()

  const productToggle = page.getByRole('radio', { name: 'Товары' })
  const marketplaceToggle = page.getByRole('radio', { name: 'Маркетплейсы' })
  await focusByKeyboard(page, productToggle)
  await expect(productToggle).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(marketplaceToggle).toBeFocused()
  await page.keyboard.press('Space')

  await expect(marketplaceToggle).toHaveAttribute('aria-checked', 'true')
  await expect(productToggle).toHaveAttribute('aria-checked', 'false')
  await expect
    .poll(() => breakdownQueries.at(-1))
    .toBe('?date_from=2026-12-01&date_to=2026-12-07&group_by=marketplace')
  await expect(bodyRows(page)).toHaveCount(2)
  await expect
    .poll(async () => (await rowCells(page))[0])
    .toEqual([
      'Ozon',
      '5 400 ₽',
      '3 000 ₽',
      '990 ₽',
      '1 410 ₽',
      '26,11%',
    ])
  const rows = await rowCells(page)
  expect(['WB', 'Wildberries']).toContain(rows[1][0])
  expect(rows[1].slice(1)).toEqual([
    '1 500 ₽',
    '1 000 ₽',
    '300 ₽',
    '200 ₽',
    '13,33%',
  ])
  expect(await footerCells(page)).toEqual([
    'Итого',
    '6 900 ₽',
    '4 000 ₽',
    '1 290 ₽',
    '1 610 ₽',
    '23,33%',
  ])
  await expect(chart).toContainText('Маркетплейсы')
  await expect(chart.getByText('Ozon', { exact: true })).toBeVisible()
  await expect(chart.getByText(/^(WB|Wildberries)$/)).toBeVisible()
  await expect(chart.getByRole('listitem').nth(0)).toContainText('990 ₽')
  await expect(chart.getByRole('listitem').nth(1)).toContainText('300 ₽')
  await expect(chart.getByText(/Лидер по расходам:/)).toContainText('Ozon')
  const articles = expenseBreakdown.getByRole('listitem')
  await expect(articles).toHaveCount(3)
  await expect(articles.nth(0)).toContainText('690 ₽')
  await expect(articles.nth(1)).toContainText('330 ₽')
  await expect(articles.nth(2)).toContainText('270 ₽')
  await expect(articles.first().getByRole('link')).toHaveAttribute('href', '/report?expense=commission&groupBy=marketplace')
  await expect(page.locator('.recharts-pie-sector')).toHaveCount(0)
  await expect(summary.getByText('1 610 ₽', { exact: true })).toBeVisible()
  await expect(summary.getByRole('group', { name: 'Маржинальность' }).getByText('23,33%', { exact: true })).toBeVisible()
  await expectNoBodyOverflow(page)
  await expectTableScrollsInContainer(page)
})

test('sorts profit, expenses and margin numerically in both directions with total pinned', async ({
  page,
}) => {
  await page.goto('/')
  await expect(bodyRows(page)).toHaveCount(2)
  await expectRowOrder(
    page,
    ['Товар А', 'Товар Б'],
    [
      ['4 500 ₽', '2 800 ₽', '850 ₽', '850 ₽', '18,89%'],
      ['2 400 ₽', '1 200 ₽', '440 ₽', '760 ₽', '31,67%'],
    ],
  )

  const profitButton = page.getByRole('button', {
    name: 'Сортировать по прибыли',
  })
  const expensesButton = page.getByRole('button', {
    name: 'Сортировать по расходам',
  })
  const marginButton = page.getByRole('button', {
    name: 'Сортировать по марже',
  })
  const profitHeader = profitButton.locator('xpath=ancestor::th')
  const expensesHeader = expensesButton.locator('xpath=ancestor::th')
  const marginHeader = marginButton.locator('xpath=ancestor::th')
  await expect(profitHeader).toHaveAttribute('aria-sort', 'descending')
  await expect(page.getByText('Сортировка: прибыль, по убыванию', { exact: true })).toBeAttached()

  await focusByKeyboard(page, profitButton)
  await expect(profitButton).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(profitHeader).toHaveAttribute('aria-sort', 'ascending')
  await expect(page.getByText('Сортировка: прибыль, по возрастанию', { exact: true })).toBeAttached()
  await expect
    .poll(async () => (await rowCells(page)).map((row) => row[0]))
    .toEqual(['Товар Б', 'Товар А'])

  await expensesButton.focus()
  await page.keyboard.press('Enter')
  await expect(expensesHeader).toHaveAttribute('aria-sort', 'descending')
  await expect(profitHeader).toHaveAttribute('aria-sort', 'none')
  await expect(page.getByText('Сортировка: расходы, по убыванию', { exact: true })).toBeAttached()
  await expect
    .poll(async () => (await rowCells(page)).map((row) => row[0]))
    .toEqual(['Товар А', 'Товар Б'])

  await page.keyboard.press('Enter')
  await expect(expensesHeader).toHaveAttribute('aria-sort', 'ascending')
  await expect
    .poll(async () => (await rowCells(page)).map((row) => row[0]))
    .toEqual(['Товар Б', 'Товар А'])

  await marginButton.focus()
  await page.keyboard.press('Enter')
  await expect(marginHeader).toHaveAttribute('aria-sort', 'descending')
  await expect(page.getByText('Сортировка: маржа, по убыванию', { exact: true })).toBeAttached()
  await expect
    .poll(async () => (await rowCells(page)).map((row) => row[0]))
    .toEqual(['Товар Б', 'Товар А'])

  await page.keyboard.press('Enter')
  await expect(marginHeader).toHaveAttribute('aria-sort', 'ascending')
  await expect(page.getByText('Сортировка: маржа, по возрастанию', { exact: true })).toBeAttached()
  await expect
    .poll(async () => (await rowCells(page)).map((row) => row[0]))
    .toEqual(['Товар А', 'Товар Б'])

  expect(await footerCells(page)).toEqual([
    'Итого',
    '6 900 ₽',
    '4 000 ₽',
    '1 290 ₽',
    '1 610 ₽',
    '23,33%',
  ])
})

test('shows empty groups for 03.12 while keeping closing stock visible', async ({
  page,
}) => {
  const breakdownQueries: string[] = []
  page.on('request', (outgoing) => {
    const url = new URL(outgoing.url())
    if (url.pathname === '/api/analytics/breakdown') {
      breakdownQueries.push(url.search)
    }
  })

  await page.goto('/')
  await expect(bodyRows(page)).toHaveCount(2)
  await setPeriod(page, '2026-12-03', '2026-12-03')

  const summary = page.getByRole('region', { name: 'Показатели за период' })
  await expect(summary.getByText('3 800 ₽', { exact: true })).toBeVisible()
  await expect(summary.getByRole('group', { name: 'Маржинальность' }).getByText('—', { exact: true })).toBeVisible()
  await expect(
    page.getByText('За этот период продаж нет', { exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('region', { name: 'Аналитика за период' }).getByText(
      'Нет данных за период',
      { exact: true },
    ),
  ).toBeVisible()
  await expect
    .poll(() => breakdownQueries.at(-1))
    .toBe('?date_from=2026-12-03&date_to=2026-12-03&group_by=product')
  await expect(bodyRows(page)).toHaveCount(0)
  expect(await footerCells(page)).toEqual([
    'Итого',
    '0 ₽',
    '0 ₽',
    '0 ₽',
    '0 ₽',
    '—',
  ])
  await expect(
    page.getByRole('radio', { name: 'Товары' }),
  ).toHaveAttribute('aria-checked', 'true')

  await page.getByRole('radio', { name: 'Маркетплейсы' }).click()
  await expect
    .poll(() => breakdownQueries.at(-1))
    .toBe('?date_from=2026-12-03&date_to=2026-12-03&group_by=marketplace')
  await expect(page.getByRole('columnheader', { name: 'Площадка', exact: true })).toBeVisible()
  await expect(bodyRows(page)).toHaveCount(0)
  expect(await footerCells(page)).toEqual([
    'Итого',
    '0 ₽',
    '0 ₽',
    '0 ₽',
    '0 ₽',
    '—',
  ])
  await expect(summary.getByText('3 800 ₽', { exact: true })).toBeVisible()
  await expectNoBodyOverflow(page)
  await expectTableScrollsInContainer(page)
})

test('rapid grouping changes keep the latest selection when an earlier response arrives late', async ({
  page,
}) => {
  const breakdownQueries: string[] = []
  page.on('request', (outgoing) => {
    const url = new URL(outgoing.url())
    if (url.pathname === '/api/analytics/breakdown') {
      breakdownQueries.push(url.search)
    }
  })

  await page.goto('/')
  await expect(bodyRows(page)).toHaveCount(2)
  await expect(bodyRows(page).first()).toContainText('Товар А')

  await page.route('**/api/analytics/breakdown*', async (route) => {
    const url = new URL(route.request().url())
    if (url.searchParams.get('group_by') === 'marketplace') {
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
    await route.continue()
  })

  const productToggle = page.getByRole('radio', { name: 'Товары' })
  const marketplaceToggle = page.getByRole('radio', { name: 'Маркетплейсы' })
  const marketplaceRequest = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return (
      url.pathname === '/api/analytics/breakdown' &&
      url.searchParams.get('group_by') === 'marketplace'
    )
  })
  await marketplaceToggle.click()
  await marketplaceRequest
  await productToggle.click()
  await expect(productToggle).toHaveAttribute('aria-checked', 'true')
  await expect(bodyRows(page).first()).toContainText('Товар А')
  expect(breakdownQueries).toContain(
    '?date_from=2026-12-01&date_to=2026-12-07&group_by=marketplace',
  )

  await page.waitForTimeout(700)
  await expect(productToggle).toHaveAttribute('aria-checked', 'true')
  await expect(marketplaceToggle).toHaveAttribute('aria-checked', 'false')
  expect((await rowCells(page)).map((row) => row[0])).toEqual([
    'Товар А',
    'Товар Б',
  ])
  await expect(
    page.getByRole('region', { name: 'Аналитика за период' }),
  ).toContainText('Товары')
  await page.unroute('**/api/analytics/breakdown*')
})

test('renders negative values and keeps undefined margin last among numeric percentages (mocked API)', async ({
  page,
}) => {
  await page.route('**/api/analytics/summary*', (route) =>
    route.fulfill({ json: edgeSummary }),
  )
  await page.route('**/api/analytics/breakdown*', (route) =>
    route.fulfill({ json: edgeGroups }),
  )

  await page.goto('/')
  await expect(bodyRows(page)).toHaveCount(3)
  await expectRowOrder(
    page,
    ['Товар А', 'Товар Б', 'Товар В'],
    [
      ['200 ₽', '100 ₽', '0 ₽', '100 ₽', '50,00%'],
      ['100 ₽', '200 ₽', '0 ₽', '−100 ₽', '−100,00%'],
      ['0 ₽', '100 ₽', '10 ₽', '−110 ₽', '—'],
    ],
  )
  const summary = page.getByRole('region', { name: 'Показатели за период' })
  await expect(summary.getByText('−110 ₽', { exact: true })).toBeVisible()
  await expect(summary.getByRole('group', { name: 'Маржинальность' }).getByText('−36,67%', { exact: true })).toBeVisible()
  const chart = page.getByRole('region', { name: 'Аналитика за период' })
  await chart.getByRole('radio', { name: 'Прибыль' }).click()
  await expect(chart.getByText('−100 ₽', { exact: true }).first()).toBeVisible()
  await expect(chart.getByText('−110 ₽', { exact: true }).first()).toBeVisible()
  await expect(chart.locator('[data-bar-sign="negative"]').first()).toBeVisible()
  await chart.getByRole('radio', { name: 'Маржа' }).click()
  await expect(chart.locator('[style*="conic-gradient"]')).toHaveCount(2)
  await expect(chart.locator('[data-zero-axis]')).toHaveCount(0)
  await expect(chart.getByRole('listitem').nth(2)).toContainText('—')
  await expect(chart.getByText(/Лидер по расходам:/)).toContainText('Товар В')
  expect(await footerCells(page)).toEqual([
    'Итого',
    '300 ₽',
    '400 ₽',
    '10 ₽',
    '−110 ₽',
    '−36,67%',
  ])

  const profitButton = page.getByRole('button', {
    name: 'Сортировать по прибыли',
  })
  await profitButton.click()
  await expect
    .poll(async () => (await rowCells(page)).map((row) => row[0]))
    .toEqual(['Товар В', 'Товар Б', 'Товар А'])

  const marginButton = page.getByRole('button', {
    name: 'Сортировать по марже',
  })
  await marginButton.click()
  await expect
    .poll(async () => (await rowCells(page)).map((row) => row[0]))
    .toEqual(['Товар А', 'Товар Б', 'Товар В'])
  await marginButton.click()
  await expect
    .poll(async () => (await rowCells(page)).map((row) => row[0]))
    .toEqual(['Товар Б', 'Товар А', 'Товар В'])
  await expect(
    page.getByRole('button', { name: 'Сортировать по марже' }).locator('xpath=ancestor::th'),
  ).toHaveAttribute('aria-sort', 'ascending')
  await expectNoBodyOverflow(page)
  await expectTableScrollsInContainer(page)
})

test('retries a failed breakdown read from the keyboard while summary stays visible', async ({
  page,
}) => {
  let failBreakdown = true
  await page.route('**/api/analytics/breakdown*', (route) =>
    failBreakdown ? route.abort() : route.continue(),
  )

  await page.goto('/')
  const summary = page.getByRole('region', { name: 'Показатели за период' })
  await expect(summary.getByText('1 610 ₽', { exact: true })).toBeVisible()
  await expect(
    page.getByText('Не удалось загрузить обзор', { exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('alert')).toBeVisible()

  const retry = page.getByRole('button', { name: 'Повторить', exact: true })
  await focusByKeyboard(page, retry)
  await expect(retry).toBeFocused()
  failBreakdown = false
  await page.keyboard.press('Enter')
  await expect(bodyRows(page)).toHaveCount(2)
  await expect(summary.getByText('1 610 ₽', { exact: true })).toBeVisible()
  await expect(
    page.getByRole('region', { name: 'Аналитика за период' }).getByText('Товар А', {
      exact: true,
    }).first(),
  ).toBeVisible()
  await page.unroute('**/api/analytics/breakdown*')
  await expectNoBodyOverflow(page)
})

test(
  'isolated API breakdown scenarios pass against FastAPI',
  async ({ request }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'API-level check runs once')
    const health = await request.get('/api/health')
    expect(health.status()).toBe(200)
    const script = join(process.cwd(), 'tests/acceptance/breakdown_check.py')
    const result = spawnSync(
      'uv',
      ['run', '--directory', 'apps/api', 'python', script],
      {
        cwd: process.cwd(),
        encoding: 'utf8',
        timeout: 120000,
      },
    )
    expect(
      result.status,
      `${String(result.error ?? '')}\n${result.stdout}\n${result.stderr}`,
    ).toBe(0)
  },
)
