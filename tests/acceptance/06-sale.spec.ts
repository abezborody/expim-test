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
}

async function getJson(
  request: APIRequestContext,
  path: string,
): Promise<unknown> {
  const response = await request.get(path)
  expect(response.status()).toBe(200)
  return response.json()
}

async function captureApiState(request: APIRequestContext) {
  const operations = (await getJson(
    request,
    '/api/operations',
  )) as JournalOperation[]
  const details: Record<string, unknown> = {}
  for (const operation of operations) {
    if (operation.kind === 'sale') {
      details[String(operation.id)] = await getJson(
        request,
        `/api/sales/${operation.id}`,
      )
    }
  }
  return {
    summary: await getJson(request, '/api/analytics/summary'),
    operations,
    details,
    inventory: await getJson(request, '/api/inventory?date_to=2026-12-07'),
    breakdown: await getJson(
      request,
      '/api/analytics/breakdown?group_by=product',
    ),
  }
}

async function openOperationDialog(page: Page): Promise<Locator> {
  const trigger = page.getByRole('button', { name: 'Операция', exact: true })
  await trigger.focus()
  await expect(trigger).toBeFocused()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  return dialog
}

async function chooseByKeyboard(
  page: Page,
  trigger: Locator,
  optionName: string,
) {
  await trigger.focus()
  await expect(trigger).toBeFocused()
  await page.keyboard.press('Enter')
  const option = page.getByRole('option', { name: optionName, exact: true })
  await expect(option).toBeVisible()
  const highlightedText = async () => {
    const highlighted = page.locator('[role="option"][data-highlighted]')
    if ((await highlighted.count()) === 0) return null
    return (await highlighted.first().textContent())?.trim() ?? null
  }
  await expect.poll(highlightedText).not.toBeNull()
  for (let index = 0; index < 12; index += 1) {
    const current = await highlightedText()
    if (current === optionName) break
    await page.keyboard.press('ArrowDown')
    await expect.poll(highlightedText).not.toBe(current)
  }
  expect(await highlightedText()).toBe(optionName)
  await page.keyboard.press('Enter')
  await expect(option).toHaveCount(0)
}

async function fillSaleForm(
  page: Page,
  dialog: Locator,
  fields: {
    date: string
    product: string
    marketplace: string
    quantity: string
    price: string
    commission?: string
    logistics?: string
    advertising?: string
  },
) {
  await chooseByKeyboard(
    page,
    dialog.getByLabel('Тип операции'),
    'Продажа',
  )
  await dialog.getByLabel('Дата').fill(fields.date)
  await chooseByKeyboard(page, dialog.getByLabel('Товар'), fields.product)
  await chooseByKeyboard(
    page,
    dialog.getByLabel('Площадка'),
    fields.marketplace,
  )
  await dialog.getByLabel('Количество').fill(fields.quantity)
  await dialog.getByLabel('Цена за единицу').fill(fields.price)
  if (fields.commission !== undefined) {
    await dialog.getByLabel('Комиссия').fill(fields.commission)
  }
  if (fields.logistics !== undefined) {
    await dialog.getByLabel('Логистика').fill(fields.logistics)
  }
  if (fields.advertising !== undefined) {
    await dialog.getByLabel('Реклама').fill(fields.advertising)
  }
}

async function submitByKeyboard(page: Page, dialog: Locator) {
  const submit = dialog.getByRole('button', {
    name: 'Сохранить',
    exact: true,
  })
  await submit.focus()
  await expect(submit).toBeFocused()
  await page.keyboard.press('Enter')
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflowing = await page.evaluate(
    () => document.documentElement.scrollWidth > innerWidth,
  )
  expect(overflowing).toBe(false)
}

function inventoryRow(page: Page, name: string) {
  return page.getByRole('row').filter({
    has: page.getByRole('button', {
      name: `Партии товара ${name}`,
      exact: true,
    }),
  })
}

async function navigateByKeyboard(page: Page, name: string) {
  const width = page.viewportSize()?.width ?? 1280
  if (width < 768) {
    const menu = page.getByRole('button', {
      name: 'Открыть меню',
      exact: true,
    })
    await menu.focus()
    await expect(menu).toBeFocused()
    await page.keyboard.press('Enter')
    const sheet = page.locator('[data-sidebar="sidebar"][data-mobile="true"]')
    await expect(sheet).toBeVisible()
    const link = sheet.getByRole('link', { name, exact: true })
    await link.focus()
    await expect(link).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(sheet).toHaveCount(0)
  } else {
    const link = page.getByRole('link', { name, exact: true })
    await link.focus()
    await expect(link).toBeFocused()
    await page.keyboard.press('Enter')
  }
}

test('shows both real API shortage conflicts, preserves fields after a network failure and leaves data unchanged', async ({
  page,
  request,
}) => {
  const before = await captureApiState(request)
  let postAttempts = 0
  await page.route('**/api/sales', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue()
      return
    }
    postAttempts += 1
    if (postAttempts === 1) {
      await route.abort()
      return
    }
    await route.continue()
  })

  await page.goto('/')
  await expect(
    page
      .getByRole('region', { name: 'Показатели за период' })
      .getByText('1 610 ₽', { exact: true }),
  ).toBeVisible()

  const dialog = await openOperationDialog(page)
  await fillSaleForm(page, dialog, {
    date: '2026-12-07',
    product: 'Товар А',
    marketplace: 'WB',
    quantity: '3',
    price: '1 500',
    commission: '300',
    advertising: '100',
  })
  await submitByKeyboard(page, dialog)

  const alert = dialog.getByRole('alert')
  await expect(alert).toHaveText(
    'Не удалось сохранить операцию. Проверьте подключение к API и попробуйте ещё раз.',
  )
  expect(postAttempts).toBe(1)
  await expect(dialog.getByLabel('Дата')).toHaveValue('2026-12-07')
  await expect(dialog.getByLabel('Товар')).toContainText('Товар А')
  await expect(dialog.getByLabel('Площадка')).toContainText('WB')
  await expect(dialog.getByLabel('Количество')).toHaveValue('3')
  await expect(dialog.getByLabel('Цена за единицу')).toHaveValue('1 500')
  await expect(dialog.getByLabel('Комиссия')).toHaveValue('300')
  await expect(dialog.getByLabel('Реклама')).toHaveValue('100')

  const submit = dialog.getByRole('button', {
    name: 'Сохранить',
    exact: true,
  })
  await expect(submit).toBeEnabled()
  await submitByKeyboard(page, dialog)
  await expect(alert).toContainText(
    'Недостаточно товара Товар А на 07.12.2026. Доступно 1 шт., запрошено 3 шт.',
  )
  expect(postAttempts).toBe(2)
  await expect(dialog.getByLabel('Дата')).toHaveValue('2026-12-07')
  await expect(dialog.getByLabel('Количество')).toHaveValue('3')
  await expect(dialog.getByLabel('Цена за единицу')).toHaveValue('1 500')
  await expect(dialog.getByLabel('Комиссия')).toHaveValue('300')

  await dialog.getByLabel('Дата').fill('2026-12-04')
  await dialog.getByLabel('Количество').fill('2')
  await submitByKeyboard(page, dialog)
  await expect(alert).toContainText(
    'Недостаточно товара Товар А на 06.12.2026. Доступно 0 шт., запрошено 1 шт.',
  )
  expect(postAttempts).toBe(3)
  await expect(dialog.getByLabel('Дата')).toHaveValue('2026-12-04')
  await expect(dialog.getByLabel('Товар')).toContainText('Товар А')
  await expect(dialog.getByLabel('Площадка')).toContainText('WB')
  await expect(dialog.getByLabel('Количество')).toHaveValue('2')
  await expect(dialog.getByLabel('Цена за единицу')).toHaveValue('1 500')
  await expect(dialog.getByLabel('Комиссия')).toHaveValue('300')
  await expect(dialog.getByLabel('Реклама')).toHaveValue('100')

  await page.unroute('**/api/sales')
  expect(await captureApiState(request)).toEqual(before)
  await expectNoHorizontalOverflow(page)

  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Операция', exact: true }),
  ).toBeFocused()
})

test('creates a zero-revenue sale and updates overview, stock, journal and sale details', async ({
  page,
  request,
}) => {
  try {
    await page.goto('/')
    await expect(
      page
        .getByRole('region', { name: 'Показатели за период' })
        .getByText('1 610 ₽', { exact: true }),
    ).toBeVisible()

    const operationDialog = await openOperationDialog(page)
    await fillSaleForm(page, operationDialog, {
      date: '2026-12-08',
      product: 'Товар Б',
      marketplace: 'WB',
      quantity: '1',
      price: '0',
    })
    await submitByKeyboard(page, operationDialog)
    await expect(operationDialog).toHaveCount(0)
    await expect(
      page.getByText(
        'Продажа от 08.12.2026 вне выбранного периода.',
        { exact: true },
      ),
    ).toBeVisible()

    const from = page.getByLabel('Начало периода')
    const to = page.getByLabel('Конец периода')
    await to.fill('2026-12-08')
    await from.fill('2026-12-08')
    await expect(
      page.getByText('В товаре на 08.12.2026', { exact: true }),
    ).toBeVisible()

    const summary = page.getByRole('region', {
      name: 'Показатели за период',
    })
    await expect(
      summary.getByText('−600 ₽', { exact: true }),
    ).toBeVisible()
    await expect(
      summary.getByText('Маржа —', { exact: true }),
    ).toBeVisible()
    await expect(
      summary.getByText('Себестоимость 600 ₽', { exact: true }),
    ).toBeVisible()
    await expect(
      summary.getByText('Продано 1 шт.', { exact: true }),
    ).toBeVisible()
    await expect(
      summary.getByText('— выручки', { exact: true }),
    ).toBeVisible()
    await expect(
      summary.getByText('2 200 ₽', { exact: true }),
    ).toBeVisible()
    await expect(summary.getByText('3 шт.', { exact: true })).toBeVisible()

    const productRow = page.getByRole('row').filter({
      has: page.getByRole('button', {
        name: 'Продажи группы Товар Б',
        exact: true,
      }),
    })
    await expect(productRow).toContainText('−600 ₽')
    await expect(productRow).toContainText('—')

    await navigateByKeyboard(page, 'Остатки')
    await expect(
      page.getByRole('heading', { name: 'Остатки', exact: true }),
    ).toBeVisible()
    await expect(
      page.getByText('на 08.12.2026', { exact: true }),
    ).toBeVisible()
    const rowA = inventoryRow(page, 'Товар А')
    await expect(rowA).toContainText('1 шт.')
    await expect(rowA).toContainText('1 000 ₽')
    const rowB = inventoryRow(page, 'Товар Б')
    await expect(rowB).toContainText('2 шт.')
    await expect(rowB).toContainText('1 200 ₽')

    await navigateByKeyboard(page, 'Журнал')
    await expect(
      page.getByRole('heading', { name: 'Журнал', exact: true }),
    ).toBeVisible()
    const rows = page.getByRole('table').locator('tbody tr')
    await expect(rows).toHaveCount(1)
    const journalRow = rows.first()
    await expect(journalRow).toContainText('08.12.2026')
    await expect(journalRow).toContainText('Продажа')
    await expect(journalRow).toContainText('Товар Б')
    await expect(journalRow).toContainText('1 шт.')
    await expect(journalRow).toContainText('0 ₽')
    await expect(journalRow).toContainText('WB')

    const trigger = journalRow.getByRole('button')
    await trigger.focus()
    await expect(trigger).toBeFocused()
    await page.keyboard.press('Enter')
    const saleDialog = page.getByRole('dialog')
    await expect(saleDialog).toBeVisible()
    for (const text of [
      'Продажа · WB · 08.12.2026',
      'Товар Б',
      '1 × 0 ₽',
      'Выручка',
      'Себестоимость FIFO',
      '−600 ₽',
      '04.12.2026',
      '1 × 600 ₽',
      'Комиссия',
      'Логистика',
      'Реклама',
      'Прибыль',
      'Маржа',
      '—',
    ]) {
      await expect(
        saleDialog.getByText(text, { exact: true }).first(),
      ).toBeVisible()
    }
    await page.keyboard.press('Escape')
    await expect(saleDialog).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await expectNoHorizontalOverflow(page)
  } finally {
    const reset = await request.post('/api/demo/reset')
    expect(reset.status()).toBe(204)
  }
})

test(
  'sale isolated API scenarios pass',
  async ({ request }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'API-level check runs once')
    const health = await request.get('/api/health')
    expect(health.status()).toBe(200)
    const script = join(process.cwd(), 'tests/acceptance/06_sale_check.py')
    const result = spawnSync(
      'uv',
      ['run', '--directory', 'apps/api', 'python', script],
      {
        cwd: process.cwd(),
        encoding: 'utf8',
        timeout: 180000,
      },
    )
    expect(
      result.status,
      `${String(result.error ?? '')}\n${result.stdout}\n${result.stderr}`,
    ).toBe(0)
  },
)
