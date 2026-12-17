import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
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

test('retries failed overview reads and shows data changed while offline', async ({
  page,
  request,
}) => {
  let failReads = true
  const summaryCalls: string[] = []
  const breakdownCalls: string[] = []
  page.on('request', (outgoing) => {
    const url = new URL(outgoing.url())
    if (url.pathname === '/api/analytics/summary') {
      summaryCalls.push(url.search)
    }
    if (url.pathname === '/api/analytics/breakdown') {
      breakdownCalls.push(url.search)
    }
  })
  await page.route('**/api/analytics/**', async (route) => {
    if (failReads && route.request().method() === 'GET') {
      await route.abort('failed')
      return
    }
    await route.continue()
  })

  try {
    await page.goto('/')
    await expect(
      page.getByText('Не удалось загрузить обзор', { exact: true }),
    ).toBeVisible()
    await expect(page.getByRole('alert')).toBeVisible()
    expect(summaryCalls.length).toBeGreaterThan(0)
    expect(breakdownCalls.length).toBeGreaterThan(0)

    const purchase = await request.post('/api/purchases', {
      data: {
        date: '2026-11-30',
        product_id: 1,
        quantity: 1,
        unit_cost: 50000,
      },
    })
    expect(purchase.status()).toBe(201)

    failReads = false
    const callsBeforeRetry = summaryCalls.length
    const breakdownBeforeRetry = breakdownCalls.length
    const retry = page.getByRole('button', { name: 'Повторить', exact: true })
    await focusByKeyboard(page, retry)
    await expect(retry).toBeFocused()
    await page.keyboard.press('Enter')

    const summary = page.getByRole('region', { name: 'Показатели за период' })
    await expect(summary.getByText('2 110 ₽', { exact: true })).toBeVisible()
    await expect(
      summary.getByText('Себестоимость 3 500 ₽', { exact: true }),
    ).toBeVisible()
    await expect(
      page.getByText('В товаре на 07.12.2026', { exact: true }),
    ).toBeVisible()
    await expect(summary.getByText('3 800 ₽', { exact: true })).toBeVisible()
    await expect(summary.getByText('5 шт.', { exact: true })).toBeVisible()
    expect(summaryCalls.length).toBeGreaterThan(callsBeforeRetry)
    expect(breakdownCalls.length).toBeGreaterThan(breakdownBeforeRetry)

    const productRow = page.getByRole('row').filter({
      has: page.getByRole('button', {
        name: 'Продажи группы Товар А',
        exact: true,
      }),
    })
    await expect(productRow).toContainText('2 300 ₽')
    await expect(productRow).toContainText('1 350 ₽')
    await expect(productRow).toContainText('30,00%')
    await expectNoBodyOverflow(page)
    await expectTableScrollsInContainer(page)
  } finally {
    await page.unroute('**/api/analytics/**')
  }
})

test('keyboard path from the profit indicator reaches FIFO batches and restores focus', async ({
  page,
}) => {
  await page.goto('/')
  const summary = page.getByRole('region', { name: 'Показатели за период' })
  await expect(summary.getByText('1 610 ₽', { exact: true })).toBeVisible()

  const profitButton = summary.getByRole('button', { name: /Прибыль/ })
  await focusByKeyboard(page, profitButton)
  await expect(profitButton).toBeFocused()
  await page.keyboard.press('Enter')

  await expect(
    page.getByRole('heading', { name: 'Журнал продаж', exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Продажи · Прибыль', exact: true }),
  ).toBeVisible()
  const saleRow = page
    .getByRole('table')
    .locator('tbody tr')
    .filter({ hasText: '05.12.2026' })
    .filter({ hasText: 'Ozon' })
  await expect(saleRow).toHaveCount(1)
  const trigger = saleRow.getByRole('button', {
    name: 'Открыть продажу Товар А от 05.12.2026',
    exact: true,
  })
  await focusByKeyboard(page, trigger)
  await expect(trigger).toBeFocused()
  await page.keyboard.press('Enter')

  const panel = page.getByRole('dialog')
  await expect(panel).toBeVisible()
  for (const text of [
    'Продажа · Ozon · 05.12.2026',
    'Товар А',
    '2 × 1 500 ₽',
    'Себестоимость FIFO',
    '−1 800 ₽',
    '01.12.2026',
    '1 × 800 ₽',
    '800 ₽',
    '03.12.2026',
    '1 × 1 000 ₽',
    '1 000 ₽',
    'Прибыль',
    '650 ₽',
    'Маржа',
    '21,67%',
  ]) {
    await expect(panel.getByText(text, { exact: true }).first()).toBeVisible()
  }
  expect(
    await page.evaluate(() =>
      Boolean(document.activeElement?.closest('[role="dialog"]')),
    ),
  ).toBe(true)
  await expectNoBodyOverflow(page)
  await expectTableScrollsInContainer(page)

  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-01')
  await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-07')
  await expect(
    page.getByRole('table').locator('tbody tr'),
  ).toHaveCount(3)
})

test(
  'section 08 API and SQL acceptance scenarios pass on isolated databases',
  async ({ request }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'API-level check runs once')
    const health = await request.get('/api/health')
    expect(health.status()).toBe(200)
    const script = join(
      process.cwd(),
      'tests/acceptance/08_acceptance_check.py',
    )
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
