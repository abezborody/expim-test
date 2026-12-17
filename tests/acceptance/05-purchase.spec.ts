import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import {
  expect,
  test,
  type Locator,
  type Page,
  type Route,
} from 'playwright/test'

interface IsolatedApi {
  origin: string
  databasePath: string
  stop: () => Promise<void>
}

interface Operation {
  id: number
  kind: 'purchase' | 'sale'
  date: string
  product_id: number
  quantity: number
  unit_cost?: number
  unit_price?: number
  marketplace?: string
}

async function getFreePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address === null || typeof address === 'string') {
        server.close()
        reject(new Error('failed to allocate a free port'))
        return
      }
      const port = address.port
      server.close((error) => {
        if (error) reject(error)
        else resolvePort(port)
      })
    })
  })
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds))
}

async function waitForHealth(
  origin: string,
  child: ChildProcess,
  readLogs: () => string,
): Promise<void> {
  const deadline = Date.now() + 15000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`isolated API exited early:\n${readLogs()}`)
    }
    try {
      const response = await fetch(`${origin}/api/health`, {
        signal: AbortSignal.timeout(1000),
      })
      if (response.ok) {
        const body = (await response.json()) as { status?: string }
        if (body.status === 'ok') return
      }
    } catch {
      // The isolated server is still starting.
    }
    await delay(50)
  }
  throw new Error(`isolated API did not become healthy:\n${readLogs()}`)
}

async function stopProcess(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return
  const exited = new Promise<void>((resolveExit) => {
    child.once('exit', () => resolveExit())
  })
  const pid = child.pid
  if (pid === undefined) return
  try {
    process.kill(-pid, 'SIGTERM')
  } catch {
    child.kill('SIGTERM')
  }
  const timeout = setTimeout(() => {
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      child.kill('SIGKILL')
    }
  }, 3000)
  await exited
  clearTimeout(timeout)
}

async function startIsolatedApi(name: string): Promise<IsolatedApi> {
  const root = resolve(process.cwd())
  const directory = resolve(mkdtempSync(join(tmpdir(), `expim-qa-05-${name}-`)))
  expect(directory).not.toBe(root)
  expect(directory.startsWith(`${root}${sep}`)).toBe(false)
  const databasePath = join(directory, 'purchase.sqlite3')
  expect(existsSync(databasePath)).toBe(false)
  // Isolation is confirmed before the API process opens the database.
  console.log(`[${name}] isolated database: ${databasePath}`)

  const port = await getFreePort()
  const origin = `http://127.0.0.1:${port}`
  let logs = ''
  const child = spawn(
    'uv',
    [
      'run',
      '--directory',
      'apps/api',
      'python',
      '-m',
      'uvicorn',
      'app.main:app',
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        EXPIM_DATABASE_URL: `sqlite:///${databasePath}`,
      },
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  child.stdout?.on('data', (chunk) => {
    logs += String(chunk)
  })
  child.stderr?.on('data', (chunk) => {
    logs += String(chunk)
  })

  try {
    await waitForHealth(origin, child, () => logs)
  } catch (error) {
    await stopProcess(child)
    rmSync(directory, { recursive: true, force: true })
    throw error
  }

  return {
    origin,
    databasePath,
    stop: async () => {
      await stopProcess(child)
      rmSync(directory, { recursive: true, force: true })
    },
  }
}

async function proxyApiTo(
  page: Page,
  origin: string,
  intercept?: (route: Route, url: URL) => Promise<boolean> | boolean,
): Promise<void> {
  await page.route('**/api/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (intercept && (await intercept(route, url))) return
    const response = await route.fetch({
      url: `${origin}${url.pathname}${url.search}`,
    })
    await route.fulfill({ response })
  })
}

async function openOperationDialog(page: Page) {
  const trigger = page.getByRole('button', { name: 'Добавить операцию', exact: true })
  await trigger.focus()
  await expect(trigger).toBeFocused()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(
    dialog.getByRole('heading', { name: 'Операция', exact: true }),
  ).toBeVisible()
  return { trigger, dialog }
}

async function fillPurchaseForm(
  page: Page,
  dialog: Locator,
  values: {
    date: string
    product: string
    quantity: string
    price: string
  },
): Promise<void> {
  const dateInput = dialog.getByLabel('Дата')
  await dateInput.focus()
  await dateInput.fill(values.date)

  const productTrigger = dialog.getByLabel('Товар')
  await expect(productTrigger).toBeEnabled()
  await productTrigger.focus()
  await page.keyboard.press('Enter')
  const options = page.getByRole('option')
  const targetOption = page.getByRole('option', {
    name: values.product,
    exact: true,
  })
  await expect(targetOption).toBeVisible()
  const optionTexts = (await options.allTextContents()).map((text) =>
    text.trim(),
  )
  const targetIndex = optionTexts.indexOf(values.product)
  expect(targetIndex).toBeGreaterThanOrEqual(0)
  for (let step = 0; step < targetIndex; step += 1) {
    await page.keyboard.press('ArrowDown')
    await delay(50)
  }
  await expect(targetOption).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(productTrigger).toContainText(values.product)

  const quantityInput = dialog.getByLabel('Количество')
  await quantityInput.focus()
  await quantityInput.fill(values.quantity)

  const priceInput = dialog.getByLabel('Цена за единицу')
  await priceInput.focus()
  await priceInput.fill(values.price)
}

async function navigateTo(
  page: Page,
  path: '/' | '/journal' | '/inventory',
  linkName: string,
  heading: string,
): Promise<void> {
  await page.getByRole('link', { name: linkName, exact: true }).click()
  await expect.poll(() => new URL(page.url()).pathname).toBe(path)
  await expect(
    page.getByRole('heading', { name: heading, level: 1 }),
  ).toBeVisible()
}

function productRow(page: Page, name: string) {
  return page.getByRole('row').filter({
    has: page.getByRole('button', {
      name: `Партии товара ${name}`,
      exact: true,
    }),
  })
}

async function openSalePanel(page: Page, date: string) {
  const rows = page.getByRole('table').locator('tbody tr')
  const saleRow = rows
    .filter({ hasText: date })
    .filter({ hasText: 'Ozon' })
  await expect(saleRow).toHaveCount(1)
  const trigger = saleRow.getByRole('button')
  await trigger.focus()
  await expect(trigger).toBeFocused()
  await page.keyboard.press('Enter')
  const panel = page.getByRole('dialog')
  await expect(panel).toBeVisible()
  return { trigger, panel }
}

async function expectNoBodyOverflow(page: Page): Promise<void> {
  const overflowing = await page.evaluate(
    () => document.documentElement.scrollWidth > innerWidth,
  )
  expect(overflowing).toBe(false)
}

test('backdated purchase refreshes cached sale, overview, inventory and journal on isolated FastAPI', async ({
  page,
  request,
}) => {
  test.setTimeout(60000)
  const api = await startIsolatedApi('recalculation')
  try {
    await proxyApiTo(page, api.origin)

    await page.goto('/')
    const metrics = page.getByRole('region', {
      name: 'Показатели за период',
    })
    await expect(metrics.getByText('1 610 ₽', { exact: true })).toBeVisible()
    await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-01')
    await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-07')

    let overviewTable = page.getByRole('table')
    const baselineProductA = overviewTable
      .getByRole('row')
      .filter({ hasText: 'Товар А' })
    await expect(baselineProductA).toContainText('2 800 ₽')
    await expect(baselineProductA).toContainText('18,89%')

    await page.getByRole('radio', { name: 'Маркетплейсы' }).click()
    overviewTable = page.getByRole('table')
    const baselineOzon = overviewTable
      .getByRole('row')
      .filter({ hasText: 'Ozon' })
    await expect(baselineOzon).toContainText('1 410 ₽')
    await expect(baselineOzon).toContainText('26,11%')
    await page.getByRole('radio', { name: 'Товары' }).click()
    await expect(
      page
        .getByRole('table')
        .getByRole('row')
        .filter({ hasText: 'Товар А' }),
    ).toContainText('850 ₽')

    await navigateTo(page, '/journal', 'Операции', 'Журнал')
    await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(6)
    const initialSale = await openSalePanel(page, '05.12.2026')
    for (const text of [
      'Продажа · Ozon · 05.12.2026',
      '2 × 1 500 ₽',
      '−1 800 ₽',
      '01.12.2026',
      '1 × 800 ₽',
      '03.12.2026',
      '1 × 1 000 ₽',
      '650 ₽',
      '21,67%',
    ]) {
      await expect(
        initialSale.panel.getByText(text, { exact: true }),
      ).toBeVisible()
    }
    await page.keyboard.press('Escape')
    await expect(initialSale.panel).toHaveCount(0)
    await expect(initialSale.trigger).toBeFocused()
    await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-01')
    await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-07')

    await navigateTo(page, '/inventory', 'Остатки', 'Остатки')
    await expect(page.getByText('на 07.12.2026')).toBeVisible()
    await expect(productRow(page, 'Товар А')).toContainText('1 шт.')
    await expect(productRow(page, 'Товар А')).toContainText('1 000 ₽')
    await expect(productRow(page, 'Товар Б')).toContainText('3 шт.')
    await expect(productRow(page, 'Товар Б')).toContainText('1 800 ₽')

    let { trigger: operationTrigger, dialog } =
      await openOperationDialog(page)
    expect(
      await page.evaluate(() =>
        Boolean(document.activeElement?.closest('[role="dialog"]')),
      ),
    ).toBe(true)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(operationTrigger).toBeFocused()

    ;({ trigger: operationTrigger, dialog } = await openOperationDialog(page))
    await fillPurchaseForm(page, dialog, {
      date: '2026-11-30',
      product: 'Товар А',
      quantity: '1',
      price: '500',
    })
    const submit = dialog.getByRole('button', {
      name: 'Сохранить',
      exact: true,
    })
    await submit.focus()
    await page.keyboard.press('Enter')
    await expect(dialog).toHaveCount(0)

    const notice = page.getByRole('status').filter({ hasText: '30.11.2026' })
    await expect(notice).toBeVisible()
    await expect(notice).toContainText(
      /Поступление от 30\.11\.2026 вне выбранного периода\./,
    )
    await expect(
      notice.getByRole('button', { name: 'Показать в журнале' }),
    ).toBeVisible()
    await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-01')
    await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-07')

    await expect(productRow(page, 'Товар А')).toContainText('2 шт.')
    await expect(productRow(page, 'Товар А')).toContainText('2 000 ₽')
    await expect(productRow(page, 'Товар А')).toContainText('1 000 ₽')
    await expect(productRow(page, 'Товар Б')).toContainText('3 шт.')
    await expect(productRow(page, 'Товар Б')).toContainText('1 800 ₽')
    const batchToggle = page.getByRole('button', {
      name: 'Партии товара Товар А',
      exact: true,
    })
    await batchToggle.focus()
    await page.keyboard.press('Enter')
    await expect(batchToggle).toHaveAttribute('aria-expanded', 'true')
    const batchesId = await batchToggle.getAttribute('aria-controls')
    expect(batchesId).toBeTruthy()
    const batches = page.locator(`#${batchesId}`)
    await expect(batches).toContainText('03.12.2026')
    await expect(batches).toContainText('2 шт.')
    await expect(batches).toContainText('1 000 ₽')
    await expect(batches).toContainText('2 000 ₽')
    await expect(batches).not.toContainText('01.12.2026')
    await expect(batches).not.toContainText('30.11.2026')

    await navigateTo(page, '/', 'Обзор', 'Финансовый обзор')
    await expect(metrics.getByText('2 110 ₽', { exact: true })).toBeVisible()
    await expect(page.getByRole('group', { name: 'Маржинальность' }).getByText('30,58%', { exact: true })).toBeVisible()
    await expect(
      page.getByText('В товарах', { exact: true }),
    ).toBeVisible()
    await expect(metrics.getByText('3 800 ₽', { exact: true })).toBeVisible()

    overviewTable = page.getByRole('table')
    const updatedProductA = overviewTable
      .getByRole('row')
      .filter({ hasText: 'Товар А' })
    await expect(updatedProductA).toContainText('4 500 ₽')
    await expect(updatedProductA).toContainText('2 300 ₽')
    await expect(updatedProductA).toContainText('850 ₽')
    await expect(updatedProductA).toContainText('1 350 ₽')
    await expect(updatedProductA).toContainText('30,00%')
    const totalRow = overviewTable
      .getByRole('row')
      .filter({ hasText: 'Итого' })
    await expect(totalRow).toContainText('3 500 ₽')
    await expect(totalRow).toContainText('2 110 ₽')
    await expect(totalRow).toContainText('30,58%')

    await page.getByRole('radio', { name: 'Маркетплейсы' }).click()
    overviewTable = page.getByRole('table')
    const updatedOzon = overviewTable
      .getByRole('row')
      .filter({ hasText: 'Ozon' })
    await expect(updatedOzon).toContainText('5 400 ₽')
    await expect(updatedOzon).toContainText('2 500 ₽')
    await expect(updatedOzon).toContainText('990 ₽')
    await expect(updatedOzon).toContainText('1 910 ₽')
    await expect(updatedOzon).toContainText('35,37%')
    const updatedWb = overviewTable
      .getByRole('row')
      .filter({ hasText: '1 500 ₽' })
      .filter({ hasNotText: 'Ozon' })
    await expect(updatedWb).toContainText('1 000 ₽')
    await expect(updatedWb).toContainText('300 ₽')
    await expect(updatedWb).toContainText('200 ₽')
    await expect(updatedWb).toContainText('13,33%')

    await navigateTo(page, '/journal', 'Операции', 'Журнал')
    await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-01')
    await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-07')
    await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(6)
    await expect(page.getByRole('table')).not.toContainText('30.11.2026')

    const reopenedSale = await openSalePanel(page, '05.12.2026')
    for (const text of [
      'Продажа · Ozon · 05.12.2026',
      'Товар А',
      '2 × 1 500 ₽',
      '−1 300 ₽',
      '30.11.2026',
      '1 × 500 ₽',
      '500 ₽',
      '01.12.2026',
      '1 × 800 ₽',
      '800 ₽',
      'Прибыль',
      '1 150 ₽',
      'Маржа',
      '38,33%',
    ]) {
      await expect(
        reopenedSale.panel.getByText(text, { exact: true }),
      ).toBeVisible()
    }
    await expect(
      reopenedSale.panel.getByText('03.12.2026', { exact: true }),
    ).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(reopenedSale.panel).toHaveCount(0)
    await expect(reopenedSale.trigger).toBeFocused()

    const showInJournal = page.getByRole('button', {
      name: 'Показать в журнале',
      exact: true,
    })
    await showInJournal.focus()
    await expect(showInJournal).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByLabel('Начало периода')).toHaveValue('2026-11-30')
    await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-07')
    await expect(
      page.getByRole('heading', { name: 'Журнал', level: 1 }),
    ).toBeVisible()
    await expect.poll(() => new URL(page.url()).pathname).toBe('/journal')
    const showInJournalUrl = new URL(page.url())
    expect(showInJournalUrl.searchParams.get('from')).toBe('2026-11-30')
    expect(showInJournalUrl.searchParams.get('to')).toBe('2026-12-07')
    const journalRows = page.getByRole('table').locator('tbody tr')
    await expect(journalRows).toHaveCount(7)
    const newRows = journalRows.filter({ hasText: '30.11.2026' })
    await expect(newRows).toHaveCount(1)
    await expect(newRows).toContainText('Поступление')
    await expect(newRows).toContainText('Товар А')
    await expect(newRows).toContainText('1 шт.')
    await expect(newRows).toContainText('500 ₽')
    await expect(page.getByText(/вне выбранного периода/)).toHaveCount(0)

    const apiJournalResponse = await request.get(
      `${api.origin}/api/operations?date_from=2026-11-30&date_to=2026-12-07`,
    )
    expect(apiJournalResponse.status()).toBe(200)
    const apiJournal = (await apiJournalResponse.json()) as Operation[]
    expect(apiJournal).toHaveLength(7)
    expect(
      apiJournal.filter(
        (operation) =>
          operation.kind === 'purchase' &&
          operation.date === '2026-11-30' &&
          operation.product_id === 1,
      ),
    ).toEqual([
      expect.objectContaining({
        kind: 'purchase',
        date: '2026-11-30',
        product_id: 1,
        quantity: 1,
        unit_cost: 50000,
      }),
    ])

    await expectNoBodyOverflow(page)
    const tableOverflow = await page
      .locator('[data-slot="table-container"]')
      .evaluate((element) => getComputedStyle(element).overflowX)
    expect(tableOverflow).toBe('auto')
  } finally {
    await api.stop()
  }
})

test('sends 12,05 rubles as 1205 kopecks to isolated FastAPI', async ({
  page,
  request,
}) => {
  test.setTimeout(60000)
  const api = await startIsolatedApi('kopecks')
  try {
    await proxyApiTo(page, api.origin)
    let payload: unknown = null
    page.on('request', (outgoing) => {
      const url = new URL(outgoing.url())
      if (
        outgoing.method() === 'POST' &&
        url.pathname === '/api/purchases'
      ) {
        payload = outgoing.postDataJSON()
      }
    })

    await page.goto('/')
    await expect(
      page
        .getByRole('region', { name: 'Показатели за период' })
        .getByText('1 610 ₽', { exact: true }),
    ).toBeVisible()

    const { dialog } = await openOperationDialog(page)
    await fillPurchaseForm(page, dialog, {
      date: '2026-12-08',
      product: 'Товар Б',
      quantity: '2',
      price: '12,05',
    })
    const responsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/purchases' &&
        response.request().method() === 'POST',
    )
    const submit = dialog.getByRole('button', {
      name: 'Сохранить',
      exact: true,
    })
    await submit.focus()
    await page.keyboard.press('Enter')
    const response = await responsePromise
    expect(response.status()).toBe(201)
    const created = (await response.json()) as Record<string, unknown>
    expect(created).toMatchObject({
      kind: 'purchase',
      date: '2026-12-08',
      product_id: 2,
      quantity: 2,
      unit_cost: 1205,
    })
    expect(payload).toEqual({
      date: '2026-12-08',
      product_id: 2,
      quantity: 2,
      unit_cost: 1205,
    })
    await expect(dialog).toHaveCount(0)

    const notice = page.getByRole('status').filter({ hasText: '08.12.2026' })
    await expect(notice).toBeVisible()

    const inventoryResponse = await request.get(
      `${api.origin}/api/inventory?date_to=2026-12-08`,
    )
    expect(inventoryResponse.status()).toBe(200)
    const inventory = (await inventoryResponse.json()) as Array<{
      product_id: number
      quantity: number
      value: number
      average_unit_cost: number
      batches: Array<{
        date: string
        quantity: number
        unit_cost: number
        value: number
      }>
    }>
    const productB = inventory.find((item) => item.product_id === 2)
    expect(productB).toMatchObject({
      quantity: 5,
      value: 182410,
      average_unit_cost: 36482,
    })
    expect(productB?.batches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          date: '2026-12-08',
          quantity: 2,
          unit_cost: 1205,
          value: 2410,
        }),
      ]),
    )

    await page.getByRole('button', { name: 'Показать в журнале' }).click()
    await expect(page.getByLabel('Начало периода')).toHaveValue('2026-12-01')
    await expect(page.getByLabel('Конец периода')).toHaveValue('2026-12-08')
    const newRow = page
      .getByRole('table')
      .locator('tbody tr')
      .filter({ hasText: '08.12.2026' })
    await expect(newRow).toHaveCount(1)
    await expect(newRow).toContainText('Товар Б')
    await expect(newRow).toContainText('2 шт.')
    await expect(newRow).toContainText('12,05 ₽')
  } finally {
    await api.stop()
  }
})

test('blocks duplicate purchase submission while the request is pending', async ({
  page,
  request,
}) => {
  test.setTimeout(60000)
  const api = await startIsolatedApi('duplicate')
  let release = () => {}
  const gate = new Promise<void>((resolveGate) => {
    release = resolveGate
  })
  try {
    let purchasePosts = 0
    await proxyApiTo(page, api.origin, async (route, url) => {
      if (
        url.pathname === '/api/purchases' &&
        route.request().method() === 'POST'
      ) {
        purchasePosts += 1
        await gate
      }
      return false
    })

    await page.goto('/')
    await expect(
      page
        .getByRole('region', { name: 'Показатели за период' })
        .getByText('1 610 ₽', { exact: true }),
    ).toBeVisible()
    const { dialog } = await openOperationDialog(page)
    await fillPurchaseForm(page, dialog, {
      date: '2026-12-02',
      product: 'Товар А',
      quantity: '1',
      price: '500',
    })
    const submit = dialog.getByRole('button', {
      name: 'Сохранить',
      exact: true,
    })
    await submit.focus()
    await page.keyboard.press('Enter')
    await expect(submit).toBeDisabled()
    await expect.poll(() => purchasePosts).toBe(1)

    await page.evaluate(() => {
      const form = document.querySelector(
        '[role="dialog"] form',
      ) as HTMLFormElement | null
      form?.requestSubmit()
    })
    await delay(100)
    expect(purchasePosts).toBe(1)
    await expect(
      dialog.getByRole('button', { name: 'Отмена', exact: true }),
    ).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeVisible()

    release()
    await expect(dialog).toHaveCount(0)
    expect(purchasePosts).toBe(1)

    const journalResponse = await request.get(
      `${api.origin}/api/operations?date_from=2026-12-02&date_to=2026-12-02`,
    )
    expect(journalResponse.status()).toBe(200)
    const journal = (await journalResponse.json()) as Operation[]
    expect(journal).toHaveLength(1)
    expect(journal[0]).toMatchObject({
      kind: 'purchase',
      date: '2026-12-02',
      product_id: 1,
      quantity: 1,
      unit_cost: 50000,
    })
  } finally {
    release()
    await api.stop()
  }
})

test('keeps entered values after a network failure and retries against FastAPI', async ({
  page,
  request,
}) => {
  test.setTimeout(60000)
  const api = await startIsolatedApi('network')
  try {
    let failNextPost = true
    let purchasePosts = 0
    await proxyApiTo(page, api.origin, async (route, url) => {
      if (
        url.pathname === '/api/purchases' &&
        route.request().method() === 'POST'
      ) {
        purchasePosts += 1
        if (failNextPost) {
          failNextPost = false
          await route.abort()
          return true
        }
      }
      return false
    })

    await page.goto('/')
    await expect(
      page
        .getByRole('region', { name: 'Показатели за период' })
        .getByText('1 610 ₽', { exact: true }),
    ).toBeVisible()
    const { dialog } = await openOperationDialog(page)
    await fillPurchaseForm(page, dialog, {
      date: '2026-12-02',
      product: 'Товар А',
      quantity: '2',
      price: '500,50',
    })
    const submit = dialog.getByRole('button', {
      name: 'Сохранить',
      exact: true,
    })
    await submit.focus()
    await page.keyboard.press('Enter')

    await expect(
      dialog.getByText(
        'Не удалось сохранить операцию. Проверьте подключение к API и попробуйте ещё раз.',
        { exact: true },
      ),
    ).toBeVisible()
    await expect(dialog).toBeVisible()
    await expect(dialog.getByLabel('Дата')).toHaveValue('2026-12-02')
    await expect(dialog.getByLabel('Товар')).toContainText('Товар А')
    await expect(dialog.getByLabel('Количество')).toHaveValue('2')
    await expect(dialog.getByLabel('Цена за единицу')).toHaveValue('500,50')
    await expect(submit).toBeEnabled()
    expect(purchasePosts).toBe(1)

    const beforeResponse = await request.get(
      `${api.origin}/api/operations?date_from=2026-12-02&date_to=2026-12-02`,
    )
    expect(await beforeResponse.json()).toEqual([])

    await submit.focus()
    await page.keyboard.press('Enter')
    await expect(dialog).toHaveCount(0)
    expect(purchasePosts).toBe(2)

    const afterResponse = await request.get(
      `${api.origin}/api/operations?date_from=2026-12-02&date_to=2026-12-02`,
    )
    const operations = (await afterResponse.json()) as Operation[]
    expect(operations).toHaveLength(1)
    expect(operations[0]).toMatchObject({
      kind: 'purchase',
      date: '2026-12-02',
      product_id: 1,
      quantity: 2,
      unit_cost: 50050,
    })
  } finally {
    await api.stop()
  }
})

test('rejects zero quantity with API 422 and preserves rejected form input', async ({
  page,
  request,
}) => {
  test.setTimeout(60000)
  const api = await startIsolatedApi('validation')
  try {
    await proxyApiTo(page, api.origin)
    await page.goto('/')
    await expect(
      page
        .getByRole('region', { name: 'Показатели за период' })
        .getByText('1 610 ₽', { exact: true }),
    ).toBeVisible()
    const { dialog } = await openOperationDialog(page)
    await fillPurchaseForm(page, dialog, {
      date: '2026-12-02',
      product: 'Товар А',
      quantity: '0',
      price: '12,05',
    })
    const responsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/purchases' &&
        response.request().method() === 'POST',
    )
    const submit = dialog.getByRole('button', {
      name: 'Сохранить',
      exact: true,
    })
    await submit.focus()
    await page.keyboard.press('Enter')
    const response = await responsePromise
    expect(response.status()).toBe(422)
    const body = (await response.json()) as {
      detail: Array<{ loc: Array<string | number>; msg: string; type: string }>
    }
    expect(body.detail[0].loc).toEqual(['body', 'quantity'])
    expect(body.detail[0].msg).toBeTruthy()
    expect(body.detail[0].type).toBeTruthy()

    await expect(dialog).toBeVisible()
    await expect(dialog.getByLabel('Количество')).toHaveAttribute(
      'aria-invalid',
      'true',
    )
    await expect(
      dialog.getByText(
        'Количество должно быть положительным целым числом',
        { exact: true },
      ),
    ).toBeVisible()
    await expect(dialog.getByRole('alert')).toContainText(
      'Проверьте отмеченные поля.',
    )
    await expect(dialog.getByLabel('Дата')).toHaveValue('2026-12-02')
    await expect(dialog.getByLabel('Товар')).toContainText('Товар А')
    await expect(dialog.getByLabel('Количество')).toHaveValue('0')
    await expect(dialog.getByLabel('Цена за единицу')).toHaveValue('12,05')
    await expect(submit).toBeEnabled()

    const journalResponse = await request.get(`${api.origin}/api/operations`)
    expect(journalResponse.status()).toBe(200)
    const journal = (await journalResponse.json()) as Operation[]
    expect(journal).toHaveLength(6)

    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  } finally {
    await api.stop()
  }
})

test('isolated API purchase scenarios pass', async ({ request }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'API-level check runs once')
  const health = await request.get('/api/health')
  expect(health.status()).toBe(200)
  const result = spawnSync(
    'uv',
    [
      'run',
      '--directory',
      'apps/api',
      'python',
      join(process.cwd(), 'tests/acceptance/05_purchase_check.py'),
    ],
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
})
