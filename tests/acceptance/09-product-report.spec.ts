import {
  expect,
  test,
  type Locator,
  type Page,
} from 'playwright/test'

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

async function focusByKeyboard(page: Page, target: Locator): Promise<void> {
  for (let index = 0; index < 80; index += 1) {
    await page.keyboard.press('Tab')
    if (await target.evaluate((element) => element === document.activeElement)) {
      return
    }
  }
  throw new Error('target was not reachable with Tab')
}

async function expectNoBodyOverflow(page: Page): Promise<void> {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
  ).toBe(false)
}

async function expectTableScrollsInContainer(page: Page): Promise<void> {
  const overflow = await page
    .locator('[data-slot="table-container"]')
    .first()
    .evaluate((element) => getComputedStyle(element).overflowX)
  expect(overflow).toBe('auto')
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

async function openReport(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByRole('link', { name: 'Отчёт по товарам', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Отчёт по товарам', exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Рейтинг товаров по расходам', exact: true }),
  ).toBeVisible()
}

function reportRows(page: Page): Locator {
  return page
    .locator('tbody tr')
    .filter({ has: page.locator('button[data-metric]') })
}

test('ranks products by expenses, drills into expenses and profit, and returns from the shared sale panel', async ({
  page,
}) => {
  const operationsRequests: string[] = []
  const saleRequests: number[] = []
  page.on('request', (outgoing) => {
    const url = new URL(outgoing.url())
    if (url.pathname === '/api/operations') {
      operationsRequests.push(url.search)
    }
    if (url.pathname.startsWith('/api/sales/')) {
      saleRequests.push(Number(url.pathname.split('/').at(-1)))
    }
  })

  await openReport(page)
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-01')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-07')

  const rows = reportRows(page)
  await expect(rows).toHaveCount(2)
  const firstRow = rows.nth(0)
  await expect(firstRow).toContainText('Товар А')
  await expect(firstRow).toContainText('Максимум расходов')
  await expect(firstRow).toHaveAttribute('data-max-expenses', 'true')
  for (const text of [
    '3 шт.',
    '4 500 ₽',
    '2 800 ₽',
    '850 ₽',
    '450 ₽',
    '150 ₽',
    '250 ₽',
    '18,89%',
  ]) {
    await expect(firstRow).toContainText(text)
  }
  const secondRow = rows.nth(1)
  await expect(secondRow).toContainText('Товар Б')
  await expect(secondRow).toContainText('440 ₽')
  await expect(secondRow).not.toContainText('Максимум расходов')

  const footer = page.locator('tfoot tr')
  await expect(footer).toHaveCount(1)
  for (const text of [
    'Итого',
    '5 шт.',
    '6 900 ₽',
    '4 000 ₽',
    '1 290 ₽',
    '690 ₽',
    '270 ₽',
    '330 ₽',
    '1 610 ₽',
    '23,33%',
  ]) {
    await expect(footer).toContainText(text)
  }
  expect(operationsRequests).toEqual([])
  expect(saleRequests).toEqual([])

  const expensesButton = page.getByRole('button', {
    name: 'Расходы: Товар А, 850 ₽',
    exact: true,
  })
  await focusByKeyboard(page, expensesButton)
  await expect(expensesButton).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(expensesButton).toHaveAttribute('aria-expanded', 'true')

  const expensesDetail = page
    .getByRole('heading', { name: 'Товар А · Расходы', exact: true })
    .locator('xpath=ancestor::td')
  await expect(expensesDetail).toContainText('850 ₽')
  await expect(expensesDetail).toContainText('05.12.2026')
  await expect(expensesDetail).toContainText('06.12.2026')
  await expect(expensesDetail).toContainText('Ozon')
  await expect(expensesDetail).toContainText('WB')
  await expect(expensesDetail).toContainText('550 ₽')
  await expect(expensesDetail).toContainText('300 ₽')
  await expect(expensesDetail).not.toContainText('01.12.2026')
  await expect(expensesDetail).not.toContainText('03.12.2026')
  await expect(expensesDetail).not.toContainText('04.12.2026')
  await expect(expensesDetail).not.toContainText('Поступление')
  expect(operationsRequests).toEqual(['?date_from=2026-12-01&date_to=2026-12-07'])
  expect([...saleRequests].sort()).toEqual([1, 2])

  const profitButton = page.getByRole('button', {
    name: 'Прибыль: Товар А, 850 ₽',
    exact: true,
  })
  await profitButton.click()
  const profitDetail = page
    .getByRole('heading', { name: 'Товар А · Прибыль', exact: true })
    .locator('xpath=ancestor::td')
  await expect(profitDetail).toContainText(
    'Выручка 4 500 ₽ − FIFO 2 800 ₽ − Комиссия 450 ₽ − Логистика 150 ₽ − Реклама 250 ₽ = Прибыль 850 ₽',
  )
  await expect(profitDetail).toContainText('05.12.2026')
  await expect(profitDetail).toContainText('Ozon')
  await expect(profitDetail).toContainText('650 ₽')
  await expect(profitDetail).toContainText('06.12.2026')
  await expect(profitDetail).toContainText('WB')
  await expect(profitDetail).toContainText('200 ₽')
  expect(operationsRequests).toEqual(['?date_from=2026-12-01&date_to=2026-12-07'])
  expect([...saleRequests].sort()).toEqual([1, 2])

  const profitSort = page.getByRole('button', {
    name: 'Сортировать по прибыли',
    exact: true,
  })
  await profitSort.focus()
  await page.keyboard.press('Enter')
  await expect(profitSort.locator('xpath=ancestor::th')).toHaveAttribute(
    'aria-sort',
    'descending',
  )
  await page.keyboard.press('Enter')
  await expect(profitSort.locator('xpath=ancestor::th')).toHaveAttribute(
    'aria-sort',
    'ascending',
  )
  await expect(reportRows(page).first()).toContainText('Товар Б')
  const orderBefore = await reportRows(page).allTextContents()

  const saleTrigger = profitDetail.getByRole('button', {
    name: 'Детали продажи Товар А от 05.12.2026',
    exact: true,
  })
  await expect(saleTrigger).toHaveText('Детали')
  await saleTrigger.focus()
  await expect(saleTrigger).toBeFocused()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  for (const text of [
    'Продажа · Ozon · 05.12.2026',
    'Товар А',
    '2 × 1 500 ₽',
    'Себестоимость FIFO',
    '01.12.2026',
    '1 × 800 ₽',
    '03.12.2026',
    '1 × 1 000 ₽',
    'Прибыль',
    '650 ₽',
    '21,67%',
  ]) {
    await expect(dialog.getByText(text, { exact: true }).first()).toBeVisible()
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(saleTrigger).toBeFocused()
  await expect(profitDetail).toBeVisible()
  await expect(profitDetail.getByText('650 ₽', { exact: true }).first()).toBeVisible()
  await expect(profitSort.locator('xpath=ancestor::th')).toHaveAttribute(
    'aria-sort',
    'ascending',
  )
  expect(await reportRows(page).allTextContents()).toEqual(orderBefore)
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-01')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-07')
  await expectNoBodyOverflow(page)
  await expectTableScrollsInContainer(page)
})

test('filters the report and drilldown to 06.12, shows only WB, and handles an empty period', async ({
  page,
}) => {
  await openReport(page)
  await setPeriod(page, '2026-12-06', '2026-12-06')

  const rows = reportRows(page)
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('Товар А')
  await expect(rows.first()).toContainText('1 шт.')
  await expect(rows.first()).toContainText('1 500 ₽')
  await expect(rows.first()).toContainText('1 000 ₽')
  await expect(rows.first()).toContainText('300 ₽')
  await expect(rows.first()).toContainText('200 ₽')
  await expect(rows.first()).toContainText('13,33%')

  await page
    .getByRole('button', { name: 'Расходы: Товар А, 300 ₽', exact: true })
    .click()
  const detail = page
    .getByRole('heading', { name: 'Товар А · Расходы', exact: true })
    .locator('xpath=ancestor::td')
  await expect(detail).toContainText('06.12.2026')
  await expect(detail).toContainText('WB')
  await expect(detail).toContainText('300 ₽')
  await expect(detail).not.toContainText('05.12.2026')
  await expect(detail).not.toContainText('Ozon')
  await expectNoBodyOverflow(page)

  await setPeriod(page, '2026-12-03', '2026-12-03')
  await expect(
    page.getByText('За этот период продаж нет', { exact: true }),
  ).toBeVisible()
  await expect(reportRows(page)).toHaveCount(0)
  await expect(page.locator('tfoot tr')).toContainText('—')
  await expectNoBodyOverflow(page)
  await expectTableScrollsInContainer(page)
})

test('shows loading and recovers from a report read failure with keyboard retry', async ({
  page,
}) => {
  let fail = true
  let release = () => {}
  const blocked = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/analytics/breakdown*', async (route) => {
    if (route.request().method() !== 'GET') {
      await route.continue()
      return
    }
    if (fail) {
      await blocked
      await route.abort('failed')
      return
    }
    await route.continue()
  })

  try {
    await page.goto('/#report')
    await expect(
      page.getByRole('status').filter({ hasText: 'Загрузка отчёта по товарам' }),
    ).toBeAttached()
  } finally {
    release()
  }

  await expect(
    page.getByText('Не удалось загрузить отчёт по товарам', { exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('alert')).toBeVisible()

  fail = false
  const retry = page.getByRole('button', { name: 'Повторить', exact: true })
  await focusByKeyboard(page, retry)
  await expect(retry).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(
    page.getByRole('heading', { name: 'Рейтинг товаров по расходам', exact: true }),
  ).toBeVisible()
  await expect(reportRows(page)).toHaveCount(2)
  await page.unroute('**/api/analytics/breakdown*')
  await expectNoBodyOverflow(page)
})
