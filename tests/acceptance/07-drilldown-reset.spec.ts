import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from 'playwright/test'

interface JournalOperation {
  id: number
  kind: 'purchase' | 'sale'
  date: string
  product_id: number
  quantity: number
  unit_cost?: number
  unit_price?: number
  marketplace?: string
  expenses?: {
    commission: number
    logistics: number
    advertising: number
  }
}

const salePanelTexts = [
  'Выручка',
  '3 000 ₽',
  'Себестоимость FIFO',
  '−1 800 ₽',
  '01.12.2026',
  '1 × 800 ₽',
  '800 ₽',
  '03.12.2026',
  '1 × 1 000 ₽',
  '1 000 ₽',
  'Комиссия',
  '−300 ₽',
  'Логистика',
  '−100 ₽',
  'Реклама',
  '−150 ₽',
  'Прибыль',
  '650 ₽',
  'Маржа',
  '21,67%',
]

async function fetchJournal(
  request: APIRequestContext,
): Promise<JournalOperation[]> {
  const response = await request.get('/api/operations')
  expect(response.status()).toBe(200)
  return (await response.json()) as JournalOperation[]
}

async function setPeriod(page: Page, from: string, to: string): Promise<void> {
  const fromInput = page.getByLabel('Начало периода')
  const toInput = page.getByLabel('Конец периода')
  const currentTo = await toInput.inputValue()
  if (from > currentTo) {
    await toInput.fill(to)
    await fromInput.fill(from)
  } else {
    await fromInput.fill(from)
    await toInput.fill(to)
  }
  await expect(fromInput).toHaveValue(from)
  await expect(toInput).toHaveValue(to)
}

async function navigate(page: Page, name: string, hash: string): Promise<void> {
  const width = page.viewportSize()?.width ?? 1280
  if (width < 768) {
    const trigger = page.getByRole('button', {
      name: 'Открыть меню',
      exact: true,
    })
    await trigger.click()
    const sheet = page.locator(
      '[data-sidebar="sidebar"][data-mobile="true"]',
    )
    await expect(sheet).toBeVisible()
    await sheet.getByRole('link', { name, exact: true }).click()
    await expect.poll(() => new URL(page.url()).hash).toBe(hash)
    if (await sheet.isVisible()) await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
  } else {
    await page
      .locator('[data-slot="sidebar"]')
      .getByRole('link', { name, exact: true })
      .click()
    await expect.poll(() => new URL(page.url()).hash).toBe(hash)
  }
}

async function openResetDialog(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Демо', exact: true }).click()
  await page
    .getByRole('menuitem', { name: 'Сбросить демоданные', exact: true })
    .click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  return dialog
}

function bodyRows(page: Page): Locator {
  return page.locator('tbody tr')
}

test.afterEach(async ({ request }) => {
  const response = await request.post('/api/demo/reset')
  expect(response.status()).toBe(204)
})

test('financial indicators open the sales journal for the chosen metric and keep the filter', async ({
  page,
}) => {
  await page.goto('/')
  let summary = page.getByRole('region', { name: 'Показатели за период' })
  await expect(summary.getByText('1 610 ₽', { exact: true })).toBeVisible()
  await setPeriod(page, '2026-12-03', '2026-12-07')

  for (const metric of [
    { button: /Прибыль/, title: 'Прибыль' },
    { button: /Выручка/, title: 'Выручка' },
    { button: /Расходы/, title: 'Расходы' },
  ]) {
    if (metric.title !== 'Прибыль') {
      await navigate(page, 'Обзор', '#overview')
      await expect(
        page.getByRole('heading', { name: 'Финансовый обзор', exact: true }),
      ).toBeVisible()
      summary = page.getByRole('region', { name: 'Показатели за период' })
      await expect(summary).toBeVisible()
    }
    const indicator = summary.getByRole('button', { name: metric.button })
    await indicator.focus()
    await expect(indicator).toBeFocused()
    await page.keyboard.press('Enter')

    await expect(
      page.getByRole('heading', { name: 'Журнал продаж', exact: true }),
    ).toBeVisible()
    await expect(
      page.getByRole('heading', {
        name: `Продажи · ${metric.title}`,
        exact: true,
      }),
    ).toBeVisible()
    await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-03')
    await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-07')
    const rows = bodyRows(page)
    await expect(rows).toHaveCount(3)
    await expect(rows.first()).toContainText('05.12.2026')
    await expect(rows.last()).toContainText('07.12.2026')
    await expect(page.getByRole('table')).not.toContainText('Поступление')
    await expect(page.getByRole('table')).not.toContainText('03.12.2026')
  }
})

test('group expansion lists only linked sales and opens the same panel as the journal', async ({
  page,
  request,
}) => {
  const operations = await fetchJournal(request)
  const purchaseIds = operations
    .filter((operation) => operation.kind === 'purchase')
    .map((operation) => operation.id)
  const saleIds = operations
    .filter((operation) => operation.kind === 'sale')
    .map((operation) => operation.id)
  expect(purchaseIds.some((id) => saleIds.includes(id))).toBe(true)

  await page.goto('/')
  const summary = page.getByRole('region', { name: 'Показатели за период' })
  await expect(summary.getByText('1 610 ₽', { exact: true })).toBeVisible()
  await setPeriod(page, '2026-12-03', '2026-12-07')

  const sortButton = page.getByRole('button', {
    name: 'Сортировать по прибыли',
    exact: true,
  })
  const sortHeader = sortButton.locator('xpath=ancestor::th')
  await expect(sortHeader).toHaveAttribute('aria-sort', 'descending')
  await sortButton.click()
  await expect(sortHeader).toHaveAttribute('aria-sort', 'ascending')

  const groupButtons = page.getByRole('button', {
    name: /^Продажи группы /,
  })
  await expect(groupButtons).toHaveCount(2)
  const groupOrderBefore = await groupButtons.evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('aria-label')),
  )
  expect(groupOrderBefore).toEqual([
    'Продажи группы Товар Б',
    'Продажи группы Товар А',
  ])

  const toggleA = page.getByRole('button', {
    name: 'Продажи группы Товар А',
    exact: true,
  })
  const rowIndexBefore = await toggleA.evaluate((element) =>
    Array.from(element.closest('tbody')?.children ?? []).indexOf(
      element.closest('tr') as Element,
    ),
  )
  await toggleA.focus()
  await expect(toggleA).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(toggleA).toHaveAttribute('aria-expanded', 'true')

  const contentId = await toggleA.getAttribute('aria-controls')
  expect(contentId).toBeTruthy()
  const expanded = page.locator(`#${contentId}`)
  await expect(expanded.getByText('05.12.2026', { exact: true })).toBeVisible()
  await expect(expanded.getByText('06.12.2026', { exact: true })).toBeVisible()
  await expect(expanded.getByText('Ozon', { exact: true })).toBeVisible()
  await expect(expanded.getByText('WB', { exact: true })).toBeVisible()
  await expect(expanded.getByText('Поступление')).toHaveCount(0)
  await expect(expanded.getByText('01.12.2026')).toHaveCount(0)
  await expect(expanded.getByText('03.12.2026')).toHaveCount(0)
  await expect(expanded.getByText('04.12.2026')).toHaveCount(0)

  const groupTrigger = expanded.getByRole('button', {
    name: 'Открыть продажу Товар А от 05.12.2026',
    exact: true,
  })
  await groupTrigger.focus()
  await expect(groupTrigger).toBeFocused()
  await page.keyboard.press('Enter')

  const reportDialog = page.getByRole('dialog')
  await expect(reportDialog).toBeVisible()
  await expect(
    reportDialog.getByText('Продажа · Ozon · 05.12.2026', { exact: true }),
  ).toBeVisible()
  await expect(
    reportDialog.getByText('Товар А', { exact: true }),
  ).toBeVisible()
  await expect(
    reportDialog.getByText('2 × 1 500 ₽', { exact: true }),
  ).toBeVisible()
  for (const text of salePanelTexts) {
    await expect(
      reportDialog.getByText(text, { exact: true }).first(),
    ).toBeVisible()
  }
  expect(
    await page.evaluate(() =>
      Boolean(document.activeElement?.closest('[role="dialog"]')),
    ),
  ).toBe(true)
  const reportPanelText = await reportDialog.innerText()

  await page.keyboard.press('Escape')
  await expect(reportDialog).toHaveCount(0)
  await expect(groupTrigger).toBeFocused()
  await expect(sortHeader).toHaveAttribute('aria-sort', 'ascending')
  expect(
    await page.getByRole('button', { name: /^Продажи группы / }).evaluateAll(
      (elements) =>
        elements.map((element) => element.getAttribute('aria-label')),
    ),
  ).toEqual(groupOrderBefore)
  const rowIndexAfter = await toggleA.evaluate((element) =>
    Array.from(element.closest('tbody')?.children ?? []).indexOf(
      element.closest('tr') as Element,
    ),
  )
  expect(rowIndexAfter).toBe(rowIndexBefore)
  await expect(toggleA).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-03')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-07')

  await navigate(page, 'Журнал', '#journal')
  await expect(
    page.getByRole('heading', { name: 'Журнал', exact: true }),
  ).toBeVisible()
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-03')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-07')
  const journalRows = bodyRows(page)
  await expect(journalRows).toHaveCount(5)
  const saleRow = journalRows
    .filter({ hasText: '05.12.2026' })
    .filter({ hasText: 'Ozon' })
  await expect(saleRow).toHaveCount(1)
  const journalTrigger = saleRow.getByRole('button', {
    name: 'Открыть продажу Товар А от 05.12.2026',
    exact: true,
  })
  const journalRowIndex = await saleRow.evaluate((element) =>
    Array.from(element.parentElement?.children ?? []).indexOf(element),
  )
  await journalTrigger.focus()
  await expect(journalTrigger).toBeFocused()
  await page.keyboard.press('Enter')

  const journalDialog = page.getByRole('dialog')
  await expect(journalDialog).toBeVisible()
  for (const text of salePanelTexts) {
    await expect(
      journalDialog.getByText(text, { exact: true }).first(),
    ).toBeVisible()
  }
  expect(await journalDialog.innerText()).toBe(reportPanelText)

  await page.keyboard.press('Escape')
  await expect(journalDialog).toHaveCount(0)
  await expect(journalTrigger).toBeFocused()
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-03')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-07')
  await expect(bodyRows(page)).toHaveCount(5)
  expect(
    await saleRow.evaluate((element) =>
      Array.from(element.parentElement?.children ?? []).indexOf(element),
    ),
  ).toBe(journalRowIndex)
})

test('stock indicator opens inventory with expandable batches and preserves the filter', async ({
  page,
}) => {
  await page.goto('/')
  const summary = page.getByRole('region', { name: 'Показатели за период' })
  await expect(summary.getByText('1 610 ₽', { exact: true })).toBeVisible()
  await setPeriod(page, '2026-12-01', '2026-12-03')
  await expect(
    page.getByText('В товаре на 03.12.2026', { exact: true }),
  ).toBeVisible()

  const stockButton = summary.getByRole('button', {
    name: /В товаре на 03\.12\.2026/,
  })
  await stockButton.focus()
  await expect(stockButton).toBeFocused()
  await page.keyboard.press('Enter')

  await expect(
    page.getByRole('heading', { name: 'Остатки', exact: true }),
  ).toBeVisible()
  await expect(page.getByText('на 03.12.2026', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-01')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-03')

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
  for (const text of [
    '01.12.2026',
    '03.12.2026',
    '1 шт.',
    '3 шт.',
    '800 ₽',
    '1 000 ₽',
    '3 000 ₽',
  ]) {
    await expect(batches).toContainText(text)
  }
  await expect(
    page.getByRole('button', {
      name: 'Партии товара Товар Б',
      exact: true,
    }),
  ).toHaveCount(0)

  await navigate(page, 'Обзор', '#overview')
  await expect(
    page.getByRole('heading', { name: 'Финансовый обзор', exact: true }),
  ).toBeVisible()
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-01')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-03')
  await expect(
    page.getByText('В товаре на 03.12.2026', { exact: true }),
  ).toBeVisible()
})

test('reset can be cancelled, keeps data on failure and restores baseline twice', async ({
  page,
  request,
}) => {
  const baselineOperations = await fetchJournal(request)
  expect(baselineOperations.filter((item) => item.kind === 'purchase')).toHaveLength(3)
  expect(baselineOperations.filter((item) => item.kind === 'sale')).toHaveLength(3)

  const extraPurchase = await request.post('/api/purchases', {
    data: {
      date: '2026-11-30',
      product_id: 1,
      quantity: 1,
      unit_cost: 50000,
    },
  })
  expect(extraPurchase.status()).toBe(201)

  const resetRequests: string[] = []
  page.on('request', (outgoing) => {
    if (new URL(outgoing.url()).pathname === '/api/demo/reset') {
      resetRequests.push(outgoing.method())
    }
  })

  await page.goto('/')
  const summary = page.locator('[aria-label="Показатели за период"]')
  await expect(summary.getByText('2 110 ₽', { exact: true })).toBeVisible()
  await setPeriod(page, '2026-12-02', '2026-12-06')
  await expect(
    page.getByText('В товаре на 06.12.2026', { exact: true }),
  ).toBeVisible()
  await expect(summary.getByText('1 350 ₽', { exact: true })).toBeVisible()

  let dialog = await openResetDialog(page)
  await expect(
    dialog.getByText(/добавленные операции будут удалены/),
  ).toBeVisible()
  await dialog.getByRole('button', { name: 'Отмена', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Демо', exact: true })).toBeFocused()
  expect(resetRequests).toHaveLength(0)
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-02')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-06')
  await expect(summary.getByText('1 350 ₽', { exact: true })).toBeVisible()
  expect(await fetchJournal(request)).toHaveLength(7)

  let failReset = true
  await page.route('**/api/demo/reset', async (route) => {
    if (failReset) {
      await route.abort('failed')
      return
    }
    await route.continue()
  })
  try {
    dialog = await openResetDialog(page)
    await dialog.getByRole('button', { name: 'Сбросить', exact: true }).click()
    await expect(dialog.getByRole('alert')).toBeVisible()
    await expect(
      dialog.getByText(
        'Не удалось сбросить демоданные. Проверьте подключение к API и попробуйте ещё раз.',
        { exact: true },
      ),
    ).toBeVisible()
    await expect(dialog).toBeVisible()
    await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-02')
    await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-06')
    await expect(summary.getByText('1 350 ₽', { exact: true })).toBeVisible()
    expect(await fetchJournal(request)).toHaveLength(7)

    failReset = false
    await dialog.getByRole('button', { name: 'Сбросить', exact: true }).click()
    await expect(dialog).toHaveCount(0)
  } finally {
    await page.unroute('**/api/demo/reset')
  }

  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-01')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-07')
  await expect(summary.getByText('1 610 ₽', { exact: true })).toBeVisible()
  await expect(summary.getByText('2 800 ₽', { exact: true })).toBeVisible()
  await expect(
    page.getByText('В товаре на 07.12.2026', { exact: true }),
  ).toBeVisible()
  const afterFirstReset = await fetchJournal(request)
  expect(afterFirstReset.filter((item) => item.kind === 'purchase')).toHaveLength(3)
  expect(afterFirstReset.filter((item) => item.kind === 'sale')).toHaveLength(3)
  expect(afterFirstReset.some((item) => item.date === '2026-11-30')).toBe(false)

  const secondPurchase = await request.post('/api/purchases', {
    data: {
      date: '2026-12-08',
      product_id: 2,
      quantity: 2,
      unit_cost: 70000,
    },
  })
  expect(secondPurchase.status()).toBe(201)
  await page.getByLabel('Конец периода').fill('2026-12-08')
  await expect(
    page.getByText('В товаре на 08.12.2026', { exact: true }),
  ).toBeVisible()
  await expect(summary.getByText('4 200 ₽', { exact: true })).toBeVisible()

  let releaseReset = () => {}
  const resetGate = new Promise<void>((resolve) => {
    releaseReset = resolve
  })
  await page.route('**/api/demo/reset', async (route) => {
    await resetGate
    await route.continue()
  })
  try {
    dialog = await openResetDialog(page)
    const confirm = dialog.getByRole('button', { name: 'Сбросить', exact: true })
    const cancel = dialog.getByRole('button', { name: 'Отмена', exact: true })
    const requestsBefore = resetRequests.length
    await confirm.click()
    await expect(confirm).toBeDisabled()
    await expect(cancel).toBeDisabled()
    await page.waitForTimeout(100)
    expect(resetRequests).toHaveLength(requestsBefore + 1)
    releaseReset()
    await expect(dialog).toHaveCount(0)
  } finally {
    await page.unroute('**/api/demo/reset')
  }

  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-01')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-07')
  await expect(summary.getByText('1 610 ₽', { exact: true })).toBeVisible()
  await expect(summary.getByText('2 800 ₽', { exact: true })).toBeVisible()
  await expect(
    page.getByText('В товаре на 07.12.2026', { exact: true }),
  ).toBeVisible()
  const afterSecondReset = await fetchJournal(request)
  expect(afterSecondReset.filter((item) => item.kind === 'purchase')).toHaveLength(3)
  expect(afterSecondReset.filter((item) => item.kind === 'sale')).toHaveLength(3)
  expect(afterSecondReset.some((item) => item.date === '2026-12-08')).toBe(false)
})

test(
  'drill-down links and demo reset isolated API scenarios pass',
  async ({ request }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'API-level check runs once')
    const health = await request.get('/api/health')
    expect(health.status()).toBe(200)
    const script = join(
      process.cwd(),
      'tests/acceptance/07_drilldown_reset_check.py',
    )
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
