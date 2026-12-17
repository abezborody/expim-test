import {
  QueryClient,
  QueryClientProvider,
  onlineManager,
} from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { expect, it } from 'vitest'
import { App } from './App'
import { server } from './test/setup'

const products = [
  { id: 1, sku: 'PRODUCT-A', name: 'Товар А', marketplaces: ['ozon', 'wb'] },
  { id: 2, sku: 'PRODUCT-B', name: 'Товар Б', marketplaces: ['ozon', 'wb'] },
]

const summary = {
  sold_quantity: 5,
  revenue: 690000,
  cost: 400000,
  expense_total: 129000,
  expenses: { commission: 69000, logistics: 27000, advertising: 33000 },
  profit: 161000,
  margin_percent: '23.33',
  expense_percent: '18.70',
  stock_quantity: 4,
  stock_value: 280000,
}

function renderApp(hash = '/', staleTime = 0) {
  server.use(http.get('/api/analytics/breakdown', () => HttpResponse.json([])))
  window.history.replaceState(null, '', hash)
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime } },
  })

  render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  )
}

async function fillPurchase(dialog: HTMLElement) {
  const user = userEvent.setup()
  fireEvent.change(within(dialog).getByLabelText('Дата'), {
    target: { value: '2026-12-02' },
  })
  await user.click(within(dialog).getByLabelText('Товар'))
  await user.click(await screen.findByRole('option', { name: 'Товар А' }))
  await user.type(within(dialog).getByLabelText('Количество'), '1')
  return user
}

it('adds a purchase parsing 12,05 rubles into 1205 kopecks and refreshes the overview', async () => {
  let purchaseBody: unknown = null
  let summaryCalls = 0
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/analytics/summary', () => {
      summaryCalls += 1
      return HttpResponse.json(
        summaryCalls === 1 ? summary : { ...summary, profit: 211000 },
      )
    }),
    http.post('/api/purchases', async ({ request }) => {
      purchaseBody = await request.json()
      return HttpResponse.json(
        { id: 4, kind: 'purchase', ...(purchaseBody as object) },
        { status: 201 },
      )
    }),
  )

  renderApp()
  expect(await within(await screen.findByRole('region', { name: 'Показатели за период' })).findByText('1 610 ₽')).toBeTruthy()

  await userEvent.setup().click(screen.getByRole('button', { name: 'Добавить операцию' }))
  const dialog = await screen.findByRole('dialog')
  const user = await fillPurchase(dialog)
  await user.type(within(dialog).getByLabelText('Цена за единицу'), '12,05')
  await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }))

  await waitFor(() =>
    expect(purchaseBody).toEqual({
      date: '2026-12-02',
      product_id: 1,
      quantity: 1,
      unit_cost: 1205,
    }),
  )
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(await within(await screen.findByRole('region', { name: 'Показатели за период' })).findByText('2 110 ₽')).toBeTruthy()
  expect(summaryCalls).toBe(2)
})

it('sends zero quantity, preserves input and highlights 422 field errors', async () => {
  let purchaseBody: unknown = null
  let postCalls = 0
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/analytics/summary', () => HttpResponse.json(summary)),
    http.post('/api/purchases', async ({ request }) => {
      postCalls += 1
      purchaseBody = await request.json()
      return HttpResponse.json(
        {
          detail: [
            {
              loc: ['body', 'quantity'],
              msg: 'Input should be greater than or equal to 1',
              type: 'greater_than_equal',
            },
          ],
        },
        { status: 422 },
      )
    }),
  )

  renderApp()
  await within(await screen.findByRole('region', { name: 'Показатели за период' })).findByText('1 610 ₽')

  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Добавить операцию' }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText('Дата'), {
    target: { value: '2026-12-02' },
  })
  await user.click(within(dialog).getByLabelText('Товар'))
  await user.click(await screen.findByRole('option', { name: 'Товар А' }))
  await user.type(within(dialog).getByLabelText('Количество'), '0')
  await user.type(within(dialog).getByLabelText('Цена за единицу'), '12,05')
  await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }))

  await waitFor(() =>
    expect(purchaseBody).toEqual({
      date: '2026-12-02',
      product_id: 1,
      quantity: 0,
      unit_cost: 1205,
    }),
  )
  const quantity = within(dialog).getByLabelText('Количество') as HTMLInputElement
  await waitFor(() => expect(quantity.getAttribute('aria-invalid')).toBe('true'))
  expect(screen.getByRole('dialog')).toBeTruthy()
  expect(quantity.value).toBe('0')
  expect((within(dialog).getByLabelText('Дата') as HTMLInputElement).value).toBe(
    '2026-12-02',
  )
  expect(within(dialog).getByLabelText('Товар').textContent).toContain('Товар А')
  expect(
    (within(dialog).getByLabelText('Цена за единицу') as HTMLInputElement).value,
  ).toBe('12,05')
  expect(
    within(dialog).getByText('Количество должно быть положительным целым числом'),
  ).toBeTruthy()
  expect(within(dialog).getByRole('alert')).toBeTruthy()
  expect(postCalls).toBe(1)
})

it('blocks duplicate submissions while the purchase request is pending', async () => {
  let postCalls = 0
  let purchaseBody: unknown = null
  let release = () => {}
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/analytics/summary', () => HttpResponse.json(summary)),
    http.post('/api/purchases', async ({ request }) => {
      postCalls += 1
      purchaseBody = await request.json()
      await pending
      return HttpResponse.json(
        { id: 4, kind: 'purchase', ...(purchaseBody as object) },
        { status: 201 },
      )
    }),
  )

  renderApp()
  await within(await screen.findByRole('region', { name: 'Показатели за период' })).findByText('1 610 ₽')

  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Добавить операцию' }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText('Дата'), {
    target: { value: '2026-12-02' },
  })
  await user.click(within(dialog).getByLabelText('Товар'))
  await user.click(await screen.findByRole('option', { name: 'Товар А' }))
  await user.type(within(dialog).getByLabelText('Количество'), '1')
  await user.type(within(dialog).getByLabelText('Цена за единицу'), '500')

  const submit = within(dialog).getByRole('button', { name: 'Сохранить' })
  fireEvent.click(submit)
  await waitFor(() => expect(submit.hasAttribute('disabled')).toBe(true))
  await user.keyboard('{Escape}')
  expect(screen.getByRole('dialog')).toBeTruthy()
  fireEvent.submit(dialog.querySelector('form')!)
  expect(postCalls).toBe(1)
  expect(purchaseBody).toEqual({
    date: '2026-12-02',
    product_id: 1,
    quantity: 1,
    unit_cost: 50000,
  })

  release()
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(postCalls).toBe(1)
})

it('keeps entered values after a network failure and retries successfully', async () => {
  let postCalls = 0
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/analytics/summary', () => HttpResponse.json(summary)),
    http.post('/api/purchases', async ({ request }) => {
      postCalls += 1
      const body = await request.json()
      if (postCalls === 1) return HttpResponse.error()
      return HttpResponse.json(
        { id: 4, kind: 'purchase', ...(body as object) },
        { status: 201 },
      )
    }),
  )

  renderApp()
  await within(await screen.findByRole('region', { name: 'Показатели за период' })).findByText('1 610 ₽')

  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Добавить операцию' }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText('Дата'), {
    target: { value: '2026-12-02' },
  })
  await user.click(within(dialog).getByLabelText('Товар'))
  await user.click(await screen.findByRole('option', { name: 'Товар А' }))
  await user.type(within(dialog).getByLabelText('Количество'), '2')
  await user.type(within(dialog).getByLabelText('Цена за единицу'), '500,50')
  await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }))

  expect(
    await within(dialog).findByText(
      'Не удалось сохранить операцию. Проверьте подключение к API и попробуйте ещё раз.',
    ),
  ).toBeTruthy()
  expect(screen.getByRole('dialog')).toBeTruthy()
  expect((within(dialog).getByLabelText('Количество') as HTMLInputElement).value).toBe(
    '2',
  )
  expect(
    (within(dialog).getByLabelText('Цена за единицу') as HTMLInputElement).value,
  ).toBe('500,50')
  expect(within(dialog).getByLabelText('Товар').textContent).toContain('Товар А')

  const submit = within(dialog).getByRole('button', { name: 'Сохранить' })
  await waitFor(() => expect(submit.hasAttribute('disabled')).toBe(false))
  await user.click(submit)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(postCalls).toBe(2)
})

it('keeps the filter for an out-of-period purchase and opens its journal entry from the notice', async () => {
  let created = false
  const operationQueries: string[] = []
  const baseOperation = {
    id: 2,
    kind: 'purchase',
    date: '2026-12-03',
    product_id: 1,
    quantity: 3,
    unit_cost: 100000,
  }
  const newOperation = {
    id: 4,
    kind: 'purchase',
    date: '2026-11-30',
    product_id: 1,
    quantity: 1,
    unit_cost: 50000,
  }
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/operations', ({ request }) => {
      const url = new URL(request.url)
      operationQueries.push(url.search)
      const from = url.searchParams.get('date_from')
      const to = url.searchParams.get('date_to')
      let items = [baseOperation, ...(created ? [newOperation] : [])]
      if (from) items = items.filter((item) => item.date >= from)
      if (to) items = items.filter((item) => item.date <= to)
      return HttpResponse.json(items)
    }),
    http.post('/api/purchases', async ({ request }) => {
      const body = await request.json()
      created = true
      return HttpResponse.json(
        { id: 4, kind: 'purchase', ...(body as object) },
        { status: 201 },
      )
    }),
  )

  renderApp('/#journal')
  expect(await screen.findByRole('heading', { name: 'Журнал' })).toBeTruthy()
  expect(await screen.findByText('03.12.2026')).toBeTruthy()

  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Добавить операцию' }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText('Дата'), {
    target: { value: '2026-11-30' },
  })
  await user.click(within(dialog).getByLabelText('Товар'))
  await user.click(await screen.findByRole('option', { name: 'Товар А' }))
  await user.type(within(dialog).getByLabelText('Количество'), '1')
  await user.type(within(dialog).getByLabelText('Цена за единицу'), '500')
  await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }))

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect((screen.getByLabelText('Начало периода') as HTMLInputElement).value).toBe(
    '2026-12-01',
  )
  expect((screen.getByLabelText('Конец периода') as HTMLInputElement).value).toBe(
    '2026-12-07',
  )
  const table = await screen.findByRole('table')
  expect(within(table).queryByText('30.11.2026')).toBeNull()
  const notice = screen.getByText(/30\.11\.2026/).closest('[role="status"]')
  expect(notice).toBeTruthy()
  expect(within(notice as HTMLElement).getByText(/30\.11\.2026/)).toBeTruthy()

  await user.click(screen.getByRole('button', { name: 'Показать в журнале' }))

  await waitFor(() =>
    expect((screen.getByLabelText('Начало периода') as HTMLInputElement).value).toBe(
      '2026-11-30',
    ),
  )
  expect((screen.getByLabelText('Конец периода') as HTMLInputElement).value).toBe(
    '2026-12-07',
  )
  await waitFor(() =>
    expect(operationQueries).toContain('?date_from=2026-11-30&date_to=2026-12-07'),
  )
  const updatedTable = await screen.findByRole('table')
  await waitFor(() =>
    expect(within(updatedTable).getByText('30.11.2026')).toBeTruthy(),
  )
  const newRow = within(updatedTable).getByText('30.11.2026').closest('tr')
  expect(newRow?.textContent).toContain('Товар А')
  expect(newRow?.textContent).toContain('1 шт.')
  expect(newRow?.textContent).toContain('500 ₽')
})

it('refreshes journal, inventory and cached sale details after a purchase', async () => {
  let created = false
  let operationsCalls = 0
  let inventoryCalls = 0
  let saleCalls = 0

  const basePurchase = {
    id: 2,
    kind: 'purchase',
    date: '2026-12-03',
    product_id: 1,
    quantity: 3,
    unit_cost: 100000,
  }
  const newPurchase = {
    id: 4,
    kind: 'purchase',
    date: '2026-12-02',
    product_id: 1,
    quantity: 1,
    unit_cost: 50000,
  }
  const sale = {
    id: 1,
    kind: 'sale',
    date: '2026-12-05',
    product_id: 1,
    marketplace: 'ozon',
    quantity: 2,
    unit_price: 150000,
    expenses: { commission: 30000, logistics: 10000, advertising: 15000 },
  }
  const originalSale = {
    ...sale,
    metrics: {
      sold_quantity: 2,
      revenue: 300000,
      cost: 180000,
      expenses: sale.expenses,
      expense_total: 55000,
      profit: 65000,
      margin_percent: '21.67',
    },
    allocations: [
      { batch_id: 1, date: '2026-12-01', quantity: 1, unit_cost: 80000, value: 80000 },
      { batch_id: 2, date: '2026-12-03', quantity: 1, unit_cost: 100000, value: 100000 },
    ],
  }
  const updatedSale = {
    ...sale,
    metrics: {
      sold_quantity: 2,
      revenue: 300000,
      cost: 130000,
      expenses: sale.expenses,
      expense_total: 55000,
      profit: 115000,
      margin_percent: '38.33',
    },
    allocations: [
      { batch_id: 4, date: '2026-12-02', quantity: 1, unit_cost: 50000, value: 50000 },
      { batch_id: 1, date: '2026-12-01', quantity: 1, unit_cost: 80000, value: 80000 },
    ],
  }

  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/operations', () => {
      operationsCalls += 1
      return HttpResponse.json([
        basePurchase,
        ...(created ? [newPurchase] : []),
        sale,
      ])
    }),
    http.get('/api/sales/:id', () => {
      saleCalls += 1
      return HttpResponse.json(created ? updatedSale : originalSale)
    }),
    http.get('/api/inventory', () => {
      inventoryCalls += 1
      return HttpResponse.json([
        {
          product_id: 1,
          quantity: created ? 2 : 1,
          value: created ? 150000 : 100000,
          average_unit_cost: created ? 75000 : 100000,
          batches: [
            {
              batch_id: 2,
              date: '2026-12-03',
              quantity: 1,
              unit_cost: 100000,
              value: 100000,
            },
            ...(created
              ? [
                  {
                    batch_id: 4,
                    date: '2026-12-02',
                    quantity: 1,
                    unit_cost: 50000,
                    value: 50000,
                  },
                ]
              : []),
          ],
        },
      ])
    }),
    http.post('/api/purchases', async ({ request }) => {
      const body = await request.json()
      created = true
      return HttpResponse.json(
        { id: 4, kind: 'purchase', ...(body as object) },
        { status: 201 },
      )
    }),
  )

  renderApp('/#journal', Number.POSITIVE_INFINITY)
  const user = userEvent.setup()
  const journalTable = await screen.findByRole('table')
  const saleRow = within(journalTable).getByText('05.12.2026').closest('tr') as HTMLElement
  await user.click(within(saleRow).getByRole('button', { name: /Продажа · детали/ }))
  const initialPanel = await screen.findByRole('dialog')
  expect(await within(initialPanel).findByText('650 ₽')).toBeTruthy()
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

  await user.click(screen.getByRole('link', { name: 'Остатки' }))
  expect(await screen.findByText('1 шт.')).toBeTruthy()
  await user.click(screen.getByRole('link', { name: 'Операции' }))
  await screen.findByRole('table')
  const operationsBeforePurchase = operationsCalls
  const inventoryBeforePurchase = inventoryCalls

  await user.click(screen.getByRole('button', { name: 'Добавить операцию' }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText('Дата'), {
    target: { value: '2026-12-02' },
  })
  await user.click(within(dialog).getByLabelText('Товар'))
  await user.click(await screen.findByRole('option', { name: 'Товар А' }))
  await user.type(within(dialog).getByLabelText('Количество'), '1')
  await user.type(within(dialog).getByLabelText('Цена за единицу'), '500')
  await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

  await waitFor(() =>
    expect(operationsCalls).toBeGreaterThan(operationsBeforePurchase),
  )
  const updatedTable = await screen.findByRole('table')
  expect(await within(updatedTable).findByText('02.12.2026')).toBeTruthy()

  const updatedSaleRow = within(updatedTable).getByText('05.12.2026').closest('tr') as HTMLElement
  await user.click(within(updatedSaleRow).getByRole('button', { name: /Продажа · детали/ }))
  const updatedPanel = await screen.findByRole('dialog')
  await waitFor(() => expect(saleCalls).toBe(2))
  expect(await within(updatedPanel).findByText('1 150 ₽')).toBeTruthy()
  expect(within(updatedPanel).getByText('−1 300 ₽')).toBeTruthy()
  expect(within(updatedPanel).getByText('02.12.2026')).toBeTruthy()
  expect(within(updatedPanel).getByText('1 × 500 ₽')).toBeTruthy()
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

  await user.click(screen.getByRole('link', { name: 'Остатки' }))
  await waitFor(() =>
    expect(inventoryCalls).toBeGreaterThan(inventoryBeforePurchase),
  )
  const inventoryTable = await screen.findByRole('table')
  const inventoryRow = within(inventoryTable).getByText('Товар А').closest('tr') as HTMLElement
  expect(inventoryRow.textContent).toContain('2 шт.')
  expect(inventoryRow.textContent).toContain('1 500 ₽')
})

it('closes the operation dialog with Escape and restores focus to the trigger', async () => {
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/analytics/summary', () => HttpResponse.json(summary)),
  )
  renderApp()
  await within(await screen.findByRole('region', { name: 'Показатели за период' })).findByText('1 610 ₽')

  const user = userEvent.setup()
  const trigger = screen.getByRole('button', { name: 'Добавить операцию' })
  trigger.focus()
  expect(document.activeElement).toBe(trigger)
  await user.keyboard('{Enter}')
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByRole('heading', { name: 'Операция' })).toBeTruthy()

  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(document.activeElement).toBe(trigger)
})

it('rejects a ruble price with more than two fractional digits and preserves it', async () => {
  let postCalls = 0
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/analytics/summary', () => HttpResponse.json(summary)),
    http.post('/api/purchases', () => {
      postCalls += 1
      return HttpResponse.json({}, { status: 201 })
    }),
  )
  renderApp()
  await within(await screen.findByRole('region', { name: 'Показатели за период' })).findByText('1 610 ₽')

  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Добавить операцию' }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText('Дата'), {
    target: { value: '2026-12-02' },
  })
  await user.click(within(dialog).getByLabelText('Товар'))
  await user.click(await screen.findByRole('option', { name: 'Товар А' }))
  await user.type(within(dialog).getByLabelText('Количество'), '1')
  const price = within(dialog).getByLabelText('Цена за единицу') as HTMLInputElement
  await user.type(price, '12,055')
  await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }))

  await waitFor(() => expect(price.getAttribute('aria-invalid')).toBe('true'))
  expect(price.value).toBe('12,055')
  expect(
    within(dialog).getByText('Введите цену в рублях, например 12,05'),
  ).toBeTruthy()
  expect(postCalls).toBe(0)
})

it('shows a retryable catalog error inside the operation dialog', async () => {
  let productsCalls = 0
  server.use(
    http.get('/api/products', () => {
      productsCalls += 1
      return productsCalls === 1
        ? HttpResponse.error()
        : HttpResponse.json(products)
    }),
    http.get('/api/analytics/summary', () => HttpResponse.json(summary)),
  )
  renderApp()
  await within(await screen.findByRole('region', { name: 'Показатели за период' })).findByText('1 610 ₽')

  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Добавить операцию' }))
  const dialog = await screen.findByRole('dialog')
  expect(await within(dialog).findByText('Не удалось загрузить товары')).toBeTruthy()
  await user.click(within(dialog).getByRole('button', { name: 'Повторить' }))

  await waitFor(() => expect(productsCalls).toBe(2))
  await user.click(within(dialog).getByLabelText('Товар'))
  expect(await screen.findByRole('option', { name: 'Товар А' })).toBeTruthy()
})

const saleDetailResponse = {
  id: 4,
  kind: 'sale',
  date: '2026-12-05',
  product_id: 1,
  marketplace: 'ozon',
  quantity: 2,
  unit_price: 150000,
  expenses: { commission: 30050, logistics: 10000, advertising: 0 },
  metrics: {
    sold_quantity: 2,
    revenue: 300000,
    cost: 180000,
    expenses: { commission: 30050, logistics: 10000, advertising: 0 },
    expense_total: 40050,
    profit: 79950,
    margin_percent: '26.65',
  },
  allocations: [
    { batch_id: 1, date: '2026-12-01', quantity: 1, unit_cost: 80000, value: 80000 },
    { batch_id: 2, date: '2026-12-03', quantity: 1, unit_cost: 100000, value: 100000 },
  ],
}

async function selectSale(dialog: HTMLElement) {
  const user = userEvent.setup()
  await user.click(within(dialog).getByLabelText('Тип операции'))
  await user.click(await screen.findByRole('option', { name: 'Продажа' }))
  return user
}

it('creates a sale with marketplace and three expenses, treating blank expenses as zero and refreshing the overview', async () => {
  let saleBody: unknown = null
  let summaryCalls = 0
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/analytics/summary', () => {
      summaryCalls += 1
      return HttpResponse.json(summary)
    }),
    http.post('/api/sales', async ({ request }) => {
      saleBody = await request.json()
      return HttpResponse.json(saleDetailResponse, { status: 201 })
    }),
  )

  renderApp()
  await within(await screen.findByRole('region', { name: 'Показатели за период' })).findByText('1 610 ₽')

  await userEvent.setup().click(screen.getByRole('button', { name: 'Добавить операцию' }))
  const dialog = await screen.findByRole('dialog')
  const user = await selectSale(dialog)
  fireEvent.change(within(dialog).getByLabelText('Дата'), {
    target: { value: '2026-12-05' },
  })
  await user.click(within(dialog).getByLabelText('Товар'))
  await user.click(await screen.findByRole('option', { name: 'Товар А' }))
  await user.click(within(dialog).getByLabelText('Площадка'))
  await user.click(await screen.findByRole('option', { name: 'Ozon' }))
  await user.type(within(dialog).getByLabelText('Количество'), '2')
  await user.type(within(dialog).getByLabelText('Цена за единицу'), '1 500')
  await user.type(within(dialog).getByLabelText('Комиссия'), '300,50')
  await user.type(within(dialog).getByLabelText('Логистика'), '100')
  await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }))

  await waitFor(() =>
    expect(saleBody).toEqual({
      date: '2026-12-05',
      product_id: 1,
      marketplace: 'ozon',
      quantity: 2,
      unit_price: 150000,
      expenses: { commission: 30050, logistics: 10000, advertising: 0 },
    }),
  )
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await waitFor(() => expect(summaryCalls).toBe(2))
})

it('offers only the marketplaces available for the selected product', async () => {
  server.use(
    http.get('/api/products', () =>
      HttpResponse.json([
        { id: 1, sku: 'PRODUCT-A', name: 'Товар А', marketplaces: ['wb'] },
      ]),
    ),
    http.get('/api/analytics/summary', () => HttpResponse.json(summary)),
  )

  renderApp()
  await within(await screen.findByRole('region', { name: 'Показатели за период' })).findByText('1 610 ₽')

  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Добавить операцию' }))
  const dialog = await screen.findByRole('dialog')
  await selectSale(dialog)
  await user.click(within(dialog).getByLabelText('Товар'))
  await user.click(await screen.findByRole('option', { name: 'Товар А' }))
  await user.click(within(dialog).getByLabelText('Площадка'))

  expect(await screen.findByRole('option', { name: 'WB' })).toBeTruthy()
  expect(screen.queryByRole('option', { name: 'Ozon' })).toBeNull()
})

it('shows the 409 shortage product, first problem sale date, requested and available stock while preserving the sale form', async () => {
  let postCalls = 0
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/analytics/summary', () => HttpResponse.json(summary)),
    http.post('/api/sales', () => {
      postCalls += 1
      return HttpResponse.json(
        {
          detail: 'Недостаточно товара Товар А на 07.12. Доступно 1 шт., запрошено 3 шт.',
          product_id: 1,
          date: '2026-12-07',
          available: 1,
          requested: 3,
        },
        { status: 409 },
      )
    }),
  )

  renderApp()
  await within(await screen.findByRole('region', { name: 'Показатели за период' })).findByText('1 610 ₽')

  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Добавить операцию' }))
  const dialog = await screen.findByRole('dialog')
  await selectSale(dialog)
  fireEvent.change(within(dialog).getByLabelText('Дата'), {
    target: { value: '2026-12-07' },
  })
  await user.click(within(dialog).getByLabelText('Товар'))
  await user.click(await screen.findByRole('option', { name: 'Товар А' }))
  await user.click(within(dialog).getByLabelText('Площадка'))
  await user.click(await screen.findByRole('option', { name: 'WB' }))
  await user.type(within(dialog).getByLabelText('Количество'), '3')
  await user.type(within(dialog).getByLabelText('Цена за единицу'), '1 500')
  await user.type(within(dialog).getByLabelText('Комиссия'), '300')
  await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }))

  const alert = await within(dialog).findByRole('alert')
  expect(alert.textContent).toBe(
    'Недостаточно товара Товар А на 07.12.2026. Доступно 1 шт., запрошено 3 шт.',
  )
  expect(alert.textContent).not.toContain('..')
  expect(screen.getByRole('dialog')).toBeTruthy()
  expect((within(dialog).getByLabelText('Дата') as HTMLInputElement).value).toBe('2026-12-07')
  expect(within(dialog).getByLabelText('Товар').textContent).toContain('Товар А')
  expect(within(dialog).getByLabelText('Площадка').textContent).toContain('WB')
  expect((within(dialog).getByLabelText('Количество') as HTMLInputElement).value).toBe('3')
  expect((within(dialog).getByLabelText('Цена за единицу') as HTMLInputElement).value).toBe('1 500')
  expect((within(dialog).getByLabelText('Комиссия') as HTMLInputElement).value).toBe('300')
  expect(postCalls).toBe(1)
})

it('marks sale fields reported by a 422 response and preserves entered values', async () => {
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/analytics/summary', () => HttpResponse.json(summary)),
    http.post('/api/sales', () =>
      HttpResponse.json(
        {
          detail: [
            { loc: ['body', 'marketplace'], msg: 'invalid', type: 'value_error' },
            { loc: ['body', 'unit_price'], msg: 'invalid', type: 'value_error' },
            { loc: ['body', 'expenses', 'logistics'], msg: 'invalid', type: 'value_error' },
          ],
        },
        { status: 422 },
      ),
    ),
  )

  renderApp()
  await within(await screen.findByRole('region', { name: 'Показатели за период' })).findByText('1 610 ₽')

  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Добавить операцию' }))
  const dialog = await screen.findByRole('dialog')
  await selectSale(dialog)
  fireEvent.change(within(dialog).getByLabelText('Дата'), {
    target: { value: '2026-12-05' },
  })
  await user.click(within(dialog).getByLabelText('Товар'))
  await user.click(await screen.findByRole('option', { name: 'Товар А' }))
  await user.click(within(dialog).getByLabelText('Площадка'))
  await user.click(await screen.findByRole('option', { name: 'Ozon' }))
  await user.type(within(dialog).getByLabelText('Количество'), '2')
  await user.type(within(dialog).getByLabelText('Цена за единицу'), '1 500')
  await user.type(within(dialog).getByLabelText('Логистика'), '100')
  await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }))

  await waitFor(() =>
    expect(within(dialog).getByLabelText('Площадка').getAttribute('aria-invalid')).toBe('true'),
  )
  expect(within(dialog).getByLabelText('Цена за единицу').getAttribute('aria-invalid')).toBe('true')
  expect(within(dialog).getByLabelText('Логистика').getAttribute('aria-invalid')).toBe('true')
  expect(within(dialog).getByRole('alert')).toBeTruthy()
  expect(screen.getByRole('dialog')).toBeTruthy()
  expect(within(dialog).getByLabelText('Площадка').textContent).toContain('Ozon')
  expect((within(dialog).getByLabelText('Количество') as HTMLInputElement).value).toBe('2')
  expect((within(dialog).getByLabelText('Цена за единицу') as HTMLInputElement).value).toBe('1 500')
  expect((within(dialog).getByLabelText('Логистика') as HTMLInputElement).value).toBe('100')
})

it('blocks duplicate sale submissions and preserves sale fields after a network error', async () => {
  let postCalls = 0
  const saleBodies: unknown[] = []
  let release = () => {}
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/analytics/summary', () => HttpResponse.json(summary)),
    http.post('/api/sales', async ({ request }) => {
      postCalls += 1
      saleBodies.push(await request.json())
      if (postCalls === 1) {
        await pending
        return HttpResponse.error()
      }
      return HttpResponse.json(saleDetailResponse, { status: 201 })
    }),
  )

  renderApp()
  await within(await screen.findByRole('region', { name: 'Показатели за период' })).findByText('1 610 ₽')

  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Добавить операцию' }))
  const dialog = await screen.findByRole('dialog')
  await selectSale(dialog)
  fireEvent.change(within(dialog).getByLabelText('Дата'), {
    target: { value: '2026-12-05' },
  })
  await user.click(within(dialog).getByLabelText('Товар'))
  await user.click(await screen.findByRole('option', { name: 'Товар А' }))
  await user.click(within(dialog).getByLabelText('Площадка'))
  await user.click(await screen.findByRole('option', { name: 'Ozon' }))
  await user.type(within(dialog).getByLabelText('Количество'), '2')
  await user.type(within(dialog).getByLabelText('Цена за единицу'), '1 500')
  await user.type(within(dialog).getByLabelText('Реклама'), '50')

  const submit = within(dialog).getByRole('button', { name: 'Сохранить' })
  fireEvent.click(submit)
  await waitFor(() => expect(submit.hasAttribute('disabled')).toBe(true))
  fireEvent.submit(dialog.querySelector('form')!)
  expect(postCalls).toBe(1)

  release()
  expect(
    await within(dialog).findByText(
      'Не удалось сохранить операцию. Проверьте подключение к API и попробуйте ещё раз.',
    ),
  ).toBeTruthy()
  expect(screen.getByRole('dialog')).toBeTruthy()
  expect(within(dialog).getByLabelText('Площадка').textContent).toContain('Ozon')
  expect((within(dialog).getByLabelText('Количество') as HTMLInputElement).value).toBe('2')
  expect((within(dialog).getByLabelText('Реклама') as HTMLInputElement).value).toBe('50')
  expect(saleBodies[0]).toEqual({
    date: '2026-12-05',
    product_id: 1,
    marketplace: 'ozon',
    quantity: 2,
    unit_price: 150000,
    expenses: { commission: 0, logistics: 0, advertising: 5000 },
  })
})

it('marks a server safe-limit 422 field, shows a limit message and preserves entered values', async () => {
  let postCalls = 0
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/analytics/summary', () => HttpResponse.json(summary)),
    http.post('/api/purchases', () => {
      postCalls += 1
      return HttpResponse.json(
        {
          detail: [
            {
              loc: ['body', 'unit_cost'],
              msg: 'Cumulative purchase cost exceeds safe integer limit',
              type: 'safe_integer_limit',
            },
          ],
        },
        { status: 422 },
      )
    }),
  )

  renderApp()
  await within(await screen.findByRole('region', { name: 'Показатели за период' })).findByText('1 610 ₽')

  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Добавить операцию' }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText('Дата'), {
    target: { value: '2026-12-02' },
  })
  await user.click(within(dialog).getByLabelText('Товар'))
  await user.click(await screen.findByRole('option', { name: 'Товар А' }))
  fireEvent.change(within(dialog).getByLabelText('Количество'), {
    target: { value: '3000000001' },
  })
  fireEvent.change(within(dialog).getByLabelText('Цена за единицу'), {
    target: { value: '40000000,01' },
  })
  await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }))

  const price = within(dialog).getByLabelText('Цена за единицу') as HTMLInputElement
  await waitFor(() => expect(price.getAttribute('aria-invalid')).toBe('true'))
  expect(price.value).toBe('40000000,01')
  expect(
    (within(dialog).getByLabelText('Количество') as HTMLInputElement).value,
  ).toBe('3000000001')
  expect(within(dialog).getByText('Слишком большое значение')).toBeTruthy()
  expect(screen.getByRole('dialog')).toBeTruthy()
  expect(postCalls).toBe(1)
})

it('rejects a quantity above the safe integer limit locally and preserves fields', async () => {
  let postCalls = 0
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/analytics/summary', () => HttpResponse.json(summary)),
    http.post('/api/purchases', () => {
      postCalls += 1
      return HttpResponse.json({}, { status: 201 })
    }),
  )

  renderApp()
  await within(await screen.findByRole('region', { name: 'Показатели за период' })).findByText('1 610 ₽')

  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Добавить операцию' }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText('Дата'), {
    target: { value: '2026-12-02' },
  })
  await user.click(within(dialog).getByLabelText('Товар'))
  await user.click(await screen.findByRole('option', { name: 'Товар А' }))
  const quantity = within(dialog).getByLabelText('Количество') as HTMLInputElement
  fireEvent.change(quantity, { target: { value: '9007199254740992' } })
  fireEvent.change(within(dialog).getByLabelText('Цена за единицу'), {
    target: { value: '1' },
  })
  await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }))

  await waitFor(() => expect(quantity.getAttribute('aria-invalid')).toBe('true'))
  expect(quantity.value).toBe('9007199254740992')
  expect(within(dialog).getByText('Слишком большое значение')).toBeTruthy()
  expect(postCalls).toBe(0)
})

it('fails immediately offline, keeps fields, closes with Escape and retries manually', async () => {
  let postCalls = 0
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/analytics/summary', () => HttpResponse.json(summary)),
    http.post('/api/purchases', async ({ request }) => {
      postCalls += 1
      if (postCalls === 1) return HttpResponse.error()
      return HttpResponse.json(
        { id: 4, kind: 'purchase', ...((await request.json()) as object) },
        { status: 201 },
      )
    }),
  )

  renderApp()
  await within(await screen.findByRole('region', { name: 'Показатели за период' })).findByText('1 610 ₽')

  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Добавить операцию' }))
  let dialog = await screen.findByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText('Дата'), {
    target: { value: '2026-12-02' },
  })
  await user.click(within(dialog).getByLabelText('Товар'))
  await user.click(await screen.findByRole('option', { name: 'Товар А' }))
  await user.type(within(dialog).getByLabelText('Количество'), '2')
  await user.type(within(dialog).getByLabelText('Цена за единицу'), '500,50')

  onlineManager.setOnline(false)
  const submit = within(dialog).getByRole('button', { name: 'Сохранить' })
  fireEvent.click(submit)

  expect(
    await within(dialog).findByText(
      'Не удалось сохранить операцию. Проверьте подключение к API и попробуйте ещё раз.',
    ),
  ).toBeTruthy()
  expect(postCalls).toBe(1)
  expect((within(dialog).getByLabelText('Количество') as HTMLInputElement).value).toBe(
    '2',
  )
  expect(
    (within(dialog).getByLabelText('Цена за единицу') as HTMLInputElement).value,
  ).toBe('500,50')
  await waitFor(() => expect(submit.hasAttribute('disabled')).toBe(false))

  onlineManager.setOnline(true)
  expect(postCalls).toBe(1)
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(postCalls).toBe(1)

  await user.click(screen.getByRole('button', { name: 'Добавить операцию' }))
  dialog = await screen.findByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText('Дата'), {
    target: { value: '2026-12-02' },
  })
  await user.click(within(dialog).getByLabelText('Товар'))
  await user.click(await screen.findByRole('option', { name: 'Товар А' }))
  await user.type(within(dialog).getByLabelText('Количество'), '2')
  await user.type(within(dialog).getByLabelText('Цена за единицу'), '500,50')
  await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(postCalls).toBe(2)
})
