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
}

async function fetchJournal(
  request: APIRequestContext,
): Promise<JournalOperation[]> {
  const response = await request.get('/api/operations')
  expect(response.status()).toBe(200)
  return (await response.json()) as JournalOperation[]
}

function rows(page: Page): Locator {
  return page.getByRole('table').locator('tbody tr')
}

async function focusByKeyboard(page: Page, target: Locator): Promise<void> {
  for (let index = 0; index < 30; index += 1) {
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

function formatDateLabel(date: string): string {
  const [year, month, day] = date.split('-')
  return `${day}.${month}.${year}`
}

test('journal lists every operation, separates matching IDs and filters single days', async ({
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
  const sharedId = purchaseIds.find((id) => saleIds.includes(id))
  expect(sharedId).toBeDefined()
  const purchaseWithSharedId = operations.find(
    (operation) => operation.kind === 'purchase' && operation.id === sharedId,
  )
  const saleWithSharedId = operations.find(
    (operation) => operation.kind === 'sale' && operation.id === sharedId,
  )
  expect(purchaseWithSharedId).toBeDefined()
  expect(saleWithSharedId).toBeDefined()

  const operationQueries: string[] = []
  const keyErrors: string[] = []
  page.on('request', (outgoing) => {
    const url = new URL(outgoing.url())
    if (url.pathname === '/api/operations') operationQueries.push(url.search)
  })
  page.on('console', (message) => {
    if (message.type() === 'error' && /key/i.test(message.text())) {
      keyErrors.push(message.text())
    }
  })

  await page.goto('/#journal')
  await expect(page.getByRole('heading', { name: 'Журнал' })).toBeVisible()
  await expect(rows(page)).toHaveCount(6)
  expect(operationQueries[0]).toBe(
    '?date_from=2026-12-01&date_to=2026-12-07',
  )
  expect(keyErrors).toEqual([])

  const expectedRows = [
    ['01.12.2026', 'Поступление', 'Товар А', '1 шт.', '800 ₽', '—'],
    ['03.12.2026', 'Поступление', 'Товар А', '3 шт.', '1 000 ₽', '—'],
    ['04.12.2026', 'Поступление', 'Товар Б', '5 шт.', '600 ₽', '—'],
    ['05.12.2026', 'Продажа', 'Товар А', '2 шт.', '1 500 ₽', 'Ozon'],
    ['06.12.2026', 'Продажа', 'Товар А', '1 шт.', '1 500 ₽', 'WB'],
    ['07.12.2026', 'Продажа', 'Товар Б', '2 шт.', '1 200 ₽', 'Ozon'],
  ]
  for (const [index, expected] of expectedRows.entries()) {
    for (const text of expected) {
      await expect(rows(page).nth(index)).toContainText(text)
    }
  }

  const sharedPurchaseDate = formatDateLabel(purchaseWithSharedId!.date)
  const sharedSaleDate = formatDateLabel(saleWithSharedId!.date)
  await expect(
    rows(page)
      .filter({ hasText: sharedPurchaseDate })
      .filter({ hasText: 'Поступление' }),
  ).toHaveCount(1)
  await expect(
    rows(page)
      .filter({ hasText: sharedSaleDate })
      .filter({ hasText: 'Продажа' }),
  ).toHaveCount(1)

  const bodyOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > innerWidth,
  )
  expect(bodyOverflow).toBe(false)
  const tableOverflow = await page
    .locator('[data-slot="table-container"]')
    .evaluate((element) => getComputedStyle(element).overflowX)
  expect(tableOverflow).toBe('auto')

  await setPeriod(page, '2026-12-03', '2026-12-03')
  await expect(rows(page)).toHaveCount(1)
  const day03 = rows(page).first()
  await expect(day03).toContainText('03.12.2026')
  await expect(day03).toContainText('Поступление')
  await expect(day03).toContainText('Товар А')
  await expect(day03).toContainText('3 шт.')
  await expect(day03).toContainText('1 000 ₽')
  await expect(page.getByRole('table')).not.toContainText('Продажа')
  await expect(page.getByRole('table')).not.toContainText('Товар Б')
  await expect
    .poll(() => operationQueries.at(-1))
    .toBe('?date_from=2026-12-03&date_to=2026-12-03')

  await setPeriod(page, '2026-12-04', '2026-12-04')
  await expect(rows(page)).toHaveCount(1)
  const day04 = rows(page).first()
  await expect(day04).toContainText('04.12.2026')
  await expect(day04).toContainText('Поступление')
  await expect(day04).toContainText('Товар Б')
  await expect(day04).toContainText('5 шт.')
  await expect(day04).toContainText('600 ₽')
  await expect(page.getByRole('table')).not.toContainText('Продажа')
  await expect(page.getByRole('table')).not.toContainText('Товар А')
  await expect
    .poll(() => operationQueries.at(-1))
    .toBe('?date_from=2026-12-04&date_to=2026-12-04')
})

test('opens the Ozon sale panel from the keyboard and Escape restores focus, period and order', async ({
  page,
}) => {
  await page.goto('/#journal')
  await expect(rows(page)).toHaveCount(6)
  const initialDates = await rows(page)
    .locator('td:first-child')
    .allTextContents()
  const fromInput = page.getByLabel('Начало периода')
  const toInput = page.getByLabel('Конец периода')
  await expect(fromInput).toHaveValue('2026-12-01')
  await expect(toInput).toHaveValue('2026-12-07')

  const saleRow = rows(page)
    .filter({ hasText: '05.12.2026' })
    .filter({ hasText: 'Ozon' })
  await expect(saleRow).toHaveCount(1)
  const rowIndex = await saleRow.evaluate((element) =>
    Array.from(element.parentElement?.children ?? []).indexOf(element),
  )
  const trigger = saleRow.getByRole('button')
  await expect(trigger).toHaveAttribute(
    'aria-label',
    'Продажа · детали Товар А от 05.12.2026',
  )
  await expect(trigger).toHaveText('Продажа · детали')
  const layout = await trigger.evaluate((button) => {
    const cell = button.closest('td')!.getBoundingClientRect()
    const table = button.closest('[data-slot="table-container"]')!.getBoundingClientRect()
    const purchaseRow = button.closest('tbody')!.rows[0].getBoundingClientRect()
    const saleRow = button.closest('tr')!.getBoundingClientRect()
    const bounds = button.getBoundingClientRect()

    return {
      fitsCell: bounds.left >= cell.left && bounds.right <= cell.right,
      visibleWithoutHorizontalScroll: bounds.left >= table.left && bounds.right <= table.right,
      extraRowHeight: saleRow.height - purchaseRow.height,
    }
  })
  expect(layout.fitsCell).toBe(true)
  expect(layout.visibleWithoutHorizontalScroll).toBe(true)
  expect(layout.extraRowHeight).toBeLessThanOrEqual(4)
  await trigger.focus()
  await expect(trigger).toBeFocused()
  await page.keyboard.press('Enter')

  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  for (const text of [
    'Продажа · Ozon · 05.12.2026',
    'Товар А',
    '2 × 1 500 ₽',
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
  ]) {
    await expect(dialog.getByText(text, { exact: true })).toBeVisible()
  }

  expect(
    await page.evaluate(() =>
      Boolean(document.activeElement?.closest('[role="dialog"]')),
    ),
  ).toBe(true)
  const viewport = page.viewportSize()
  expect(viewport).not.toBeNull()
  await expect
    .poll(async () => {
      const current = await dialog.boundingBox()
      return current
        ? Math.abs(current.x + current.width - viewport!.width)
        : Number.POSITIVE_INFINITY
    })
    .toBeLessThanOrEqual(1)
  const box = await dialog.boundingBox()
  expect(box).not.toBeNull()
  if (viewport!.width < 640) {
    expect(Math.abs(box!.width - viewport!.width)).toBeLessThanOrEqual(1)
    expect(Math.abs(box!.height - viewport!.height)).toBeLessThanOrEqual(1)
  } else {
    expect(box!.width).toBeLessThanOrEqual(449)
    expect(box!.width).toBeLessThan(viewport!.width)
  }

  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await expect(fromInput).toHaveValue('2026-12-01')
  await expect(toInput).toHaveValue('2026-12-07')
  await expect(rows(page)).toHaveCount(6)
  expect(await rows(page).locator('td:first-child').allTextContents()).toEqual(
    initialDates,
  )
  expect(
    await saleRow.evaluate((element) =>
      Array.from(element.parentElement?.children ?? []).indexOf(element),
    ),
  ).toBe(rowIndex)
})

test('filters 06.12 to the WB sale and explains the later batch from 03.12', async ({
  page,
}) => {
  await page.goto('/#journal')
  await expect(rows(page)).toHaveCount(6)
  await setPeriod(page, '2026-12-06', '2026-12-06')
  await expect(rows(page)).toHaveCount(1)
  const row = rows(page).first()
  await expect(row).toContainText('06.12.2026')
  await expect(row).toContainText('Продажа')
  await expect(row).toContainText('Товар А')
  await expect(row).toContainText('1 шт.')
  await expect(row).toContainText('1 500 ₽')
  await expect(row).toContainText('WB')
  await expect(page.getByRole('table')).not.toContainText('Поступление')

  const trigger = row.getByRole('button')
  await row.getByText('Товар А', { exact: true }).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  for (const text of [
    'Продажа · WB · 06.12.2026',
    '1 × 1 500 ₽',
    '1 500 ₽',
    'Себестоимость FIFO',
    '−1 000 ₽',
    '03.12.2026',
    '1 × 1 000 ₽',
    '1 000 ₽',
    'Комиссия',
    '−150 ₽',
    'Логистика',
    '−50 ₽',
    'Реклама',
    '−100 ₽',
    'Прибыль',
    '200 ₽',
    'Маржа',
    '13,33%',
  ]) {
    await expect(dialog.getByText(text, { exact: true })).toBeVisible()
  }

  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-06')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-06')
  await expect(rows(page)).toHaveCount(1)
})

test('shows journal loading and an empty period state', async ({ page }) => {
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const fallback = setTimeout(() => release(), 3000)
  await page.route('**/api/operations*', async (route) => {
    await gate
    await route.continue()
  })
  await page.goto('/#journal', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('status')).toContainText('Загрузка журнала')
  release()
  clearTimeout(fallback)
  await expect(rows(page)).toHaveCount(6)
  await page.unroute('**/api/operations*')

  await setPeriod(page, '2026-11-01', '2026-11-30')
  await expect(
    page.getByText('За этот период операций нет', { exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('table')).toHaveCount(0)
})

test('retries interrupted journal and sale detail reads from the keyboard', async ({
  page,
}) => {
  let failOperations = true
  await page.route('**/api/operations*', (route) =>
    failOperations ? route.abort() : route.continue(),
  )
  await page.goto('/#journal')
  await expect(page.getByText('Не удалось загрузить журнал')).toBeVisible()
  await expect(page.getByRole('alert')).toBeVisible()

  const retryJournal = page.getByRole('button', {
    name: 'Повторить',
    exact: true,
  })
  await focusByKeyboard(page, retryJournal)
  failOperations = false
  await page.keyboard.press('Enter')
  await expect(rows(page)).toHaveCount(6)
  await page.unroute('**/api/operations*')

  let saleAttempts = 0
  await page.route('**/api/sales/*', async (route) => {
    saleAttempts += 1
    if (saleAttempts === 1) {
      await new Promise((resolve) => setTimeout(resolve, 300))
      await route.abort()
      return
    }
    await route.continue()
  })
  const trigger = rows(page)
    .filter({ hasText: '05.12.2026' })
    .getByRole('button')
  await trigger.focus()
  await page.keyboard.press('Enter')

  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('status')).toContainText(
    'Загрузка расчёта продажи',
  )
  await expect(
    dialog.getByText('Не удалось загрузить расчёт продажи'),
  ).toBeVisible()
  await expect(dialog.getByRole('alert')).toBeVisible()

  const retrySale = dialog.getByRole('button', {
    name: 'Повторить',
    exact: true,
  })
  await retrySale.focus()
  await expect(retrySale).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog.getByText('650 ₽', { exact: true })).toBeVisible()
  await page.unroute('**/api/sales/*')
})

test(
  'journal and sale detail isolated API scenarios pass',
  async ({ request }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'API-level check runs once')
    const health = await request.get('/api/health')
    expect(health.status()).toBe(200)
    const script = join(process.cwd(), 'tests/acceptance/04_journal_check.py')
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

test('journal combines filters, sorts numeric values and resets the view', async ({ page }) => {
  await page.goto('/#journal')
  await expect(rows(page)).toHaveCount(6)
  const price = page.getByRole('button', { name: 'Сортировать по цене' })
  await price.press('Enter')
  await expect(rows(page).first()).toContainText('05.12.2026')
  await price.press('Space')
  await expect(rows(page).first()).toContainText('04.12.2026')
  await expect(rows(page).nth(1)).toContainText('01.12.2026')

  const select = async (label: string, option: string) => {
    await page.getByRole('combobox', { name: label }).click()
    await page.getByRole('option', { name: option, exact: true }).click()
  }
  await select('Тип операции', 'Продажи')
  await select('Товар', 'Товар Б')
  await select('Площадка', 'WB')
  await expect(page.getByText('Нет операций по выбранным фильтрам')).toBeVisible()
  await select('Товар', 'Товар А')
  await expect(rows(page)).toHaveCount(1)
  await expect(rows(page)).toContainText('06.12.2026')
  await select('Тип операции', 'Поступления')
  await expect(page.getByRole('combobox', { name: 'Площадка' })).toBeDisabled()
  await expect(rows(page)).toHaveCount(2)
  await page.getByRole('button', { name: 'Сбросить', exact: true }).press('Enter')
  await expect(rows(page)).toHaveCount(6)
  await expect(rows(page).first()).toContainText('01.12.2026')
  await expect(page.getByRole('columnheader', { name: 'Сортировать по цене' }))
    .toHaveAttribute('aria-sort', 'none')
  await page.getByRole('button', { name: 'Сортировать по количеству' }).click()
  await expect(rows(page).first()).toContainText('5 шт.')
  const marketplace = page.getByRole('button', { name: 'Сортировать по площадке' })
  await marketplace.click()
  await expect(rows(page).first()).toContainText('Ozon')
  await marketplace.click()
  await expect(rows(page).first()).toContainText('WB')
  await expect(rows(page).last()).toContainText('Поступление')
  await page.getByRole('button', { name: 'Сортировать по дате' }).click()
  await page.getByRole('button', { name: 'Сортировать по дате' }).press('Enter')
  await expect(rows(page).first()).toContainText('07.12.2026')
})
