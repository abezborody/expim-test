import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { beforeEach, expect, it } from 'vitest'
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
  expenses: { commission: 69000, logistics: 27000, advertising: 33000 },
  expense_total: 129000,
  profit: 161000,
  margin_percent: '23.33',
  expense_percent: '18.70',
  stock_quantity: 4,
  stock_value: 280000,
}

const productGroups = [
  {
    key: 1,
    name: 'Товар А',
    metrics: {
      sold_quantity: 3,
      revenue: 450000,
      cost: 280000,
      expenses: { commission: 45000, logistics: 15000, advertising: 25000 },
      expense_total: 85000,
      profit: 85000,
      margin_percent: '18.89',
    },
    sale_ids: [1, 2],
  },
  {
    key: 2,
    name: 'Товар Б',
    metrics: {
      sold_quantity: 2,
      revenue: 240000,
      cost: 120000,
      expenses: { commission: 24000, logistics: 12000, advertising: 8000 },
      expense_total: 44000,
      profit: 76000,
      margin_percent: '31.67',
    },
    sale_ids: [3],
  },
]

const purchases = [
  { id: 1, kind: 'purchase', date: '2026-12-01', product_id: 1, quantity: 1, unit_cost: 80000 },
  { id: 2, kind: 'purchase', date: '2026-12-03', product_id: 1, quantity: 3, unit_cost: 100000 },
  { id: 3, kind: 'purchase', date: '2026-12-04', product_id: 2, quantity: 5, unit_cost: 60000 },
]

const sales = [
  {
    id: 1,
    kind: 'sale',
    date: '2026-12-05',
    product_id: 1,
    marketplace: 'ozon',
    quantity: 2,
    unit_price: 150000,
    expenses: { commission: 30000, logistics: 10000, advertising: 15000 },
  },
  {
    id: 2,
    kind: 'sale',
    date: '2026-12-06',
    product_id: 1,
    marketplace: 'wb',
    quantity: 1,
    unit_price: 150000,
    expenses: { commission: 15000, logistics: 5000, advertising: 10000 },
  },
  {
    id: 3,
    kind: 'sale',
    date: '2026-12-07',
    product_id: 2,
    marketplace: 'ozon',
    quantity: 2,
    unit_price: 120000,
    expenses: { commission: 24000, logistics: 12000, advertising: 8000 },
  },
]

const saleDetails = [
  {
    ...sales[0],
    metrics: {
      sold_quantity: 2,
      revenue: 300000,
      cost: 180000,
      expenses: sales[0].expenses,
      expense_total: 55000,
      profit: 65000,
      margin_percent: '21.67',
    },
    allocations: [
      { batch_id: 1, date: '2026-12-01', quantity: 1, unit_cost: 80000, value: 80000 },
      { batch_id: 2, date: '2026-12-03', quantity: 1, unit_cost: 100000, value: 100000 },
    ],
  },
  {
    ...sales[1],
    metrics: {
      sold_quantity: 1,
      revenue: 150000,
      cost: 100000,
      expenses: sales[1].expenses,
      expense_total: 30000,
      profit: 20000,
      margin_percent: '13.33',
    },
    allocations: [
      { batch_id: 2, date: '2026-12-03', quantity: 1, unit_cost: 100000, value: 100000 },
    ],
  },
  {
    ...sales[2],
    metrics: {
      sold_quantity: 2,
      revenue: 240000,
      cost: 120000,
      expenses: sales[2].expenses,
      expense_total: 44000,
      profit: 76000,
      margin_percent: '31.67',
    },
    allocations: [
      { batch_id: 3, date: '2026-12-04', quantity: 2, unit_cost: 60000, value: 120000 },
    ],
  },
]

function renderApp(hash = '/report', staleTime = 0) {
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

function useApi(options?: {
  summary?: (request: Request) => Response | Promise<Response>
  breakdown?: (request: Request) => Response | Promise<Response>
  operations?: (request: Request) => Response | Promise<Response>
  sale?: (id: number) => Response | Promise<Response>
}) {
  const calls = {
    summary: 0,
    breakdown: [] as string[],
    operations: [] as string[],
    sales: [] as number[],
  }
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/analytics/summary', ({ request }) => {
      calls.summary += 1
      return options?.summary?.(request) ?? HttpResponse.json(summary)
    }),
    http.get('/api/analytics/breakdown', ({ request }) => {
      const url = new URL(request.url)
      calls.breakdown.push(url.search)
      return options?.breakdown?.(request) ?? HttpResponse.json(productGroups)
    }),
    http.get('/api/operations', ({ request }) => {
      calls.operations.push(new URL(request.url).search)
      return (
        options?.operations?.(request) ??
        HttpResponse.json([...purchases, ...sales])
      )
    }),
    http.get('/api/sales/:id', ({ params }) => {
      const id = Number(params.id)
      calls.sales.push(id)
      return (
        options?.sale?.(id) ??
        HttpResponse.json(saleDetails.find((item) => item.id === id))
      )
    }),
  )
  return calls
}

function rowByName(name: string) {
  const table = screen.getByRole('table')
  return within(table)
    .getAllByRole('row')
    .find((row) => row.textContent?.startsWith(name))!
}

function metricButton(group: string, metric: string) {
  const row = rowByName(group)
  return within(row).getByRole('button', { name: new RegExp(`^${metric}:`) })
}

beforeEach(() => {
  window.history.replaceState(null, '', '/')
})

it('opens from main navigation with shared period, ranks products by expenses, highlights the max and keeps the total fixed', async () => {
  const user = userEvent.setup()
  const calls = useApi()
  renderApp('/')

  const link = await screen.findByRole('link', { name: 'Отчёт по товарам' })
  await user.click(link)

  expect(await screen.findByRole('heading', { name: 'Отчёт по товарам' })).toBeTruthy()
  expect(await screen.findByRole('heading', { name: 'Рейтинг товаров по расходам' })).toBeTruthy()
  const table = screen.getByRole('table')
  const rows = within(table).getAllByRole('row').slice(1, -1)
  expect(rows).toHaveLength(2)
  expect(rows[0].textContent).toContain('Товар А')
  expect(rows[0].textContent).toContain('3 шт.')
  expect(rows[0].textContent).toContain('4 500 ₽')
  expect(rows[0].textContent).toContain('2 800 ₽')
  expect(rows[0].textContent).toContain('850 ₽')
  expect(rows[0].textContent).toContain('450 ₽')
  expect(rows[0].textContent).toContain('150 ₽')
  expect(rows[0].textContent).toContain('250 ₽')
  expect(rows[0].textContent).toContain('18,89%')
  expect(rows[0].getAttribute('data-max-expenses')).toBe('true')
  expect(rows[0].textContent).toContain('Максимум расходов')
  expect(rows[1].textContent).toContain('Товар Б')
  expect(rows[1].textContent).toContain('440 ₽')
  expect(rows[1].getAttribute('data-max-expenses')).toBeNull()

  const allRows = within(table).getAllByRole('row')
  const footer = allRows[allRows.length - 1]
  expect(footer.textContent).toContain('Итого')
  for (const value of [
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
    expect(footer.textContent).toContain(value)
  }
  expect(screen.getByText('Сортировка: расходы, по убыванию')).toBeTruthy()
  expect(
    screen.getByRole('button', { name: 'Сортировать по расходам' }).closest('th')?.getAttribute('aria-sort'),
  ).toBe('descending')
  expect(calls.breakdown.length).toBeGreaterThan(0)
  expect(calls.breakdown.at(-1)).toBe(
    '?date_from=2026-12-01&date_to=2026-12-07&group_by=product',
  )
  expect(calls.operations).toEqual([])
  expect(calls.sales).toEqual([])
})

it('sorts every numeric column in both directions and keeps null margin last', async () => {
  const user = userEvent.setup()
  const edgeGroups = [
    {
      ...productGroups[0],
      key: 1,
      name: 'Товар А',
      metrics: { ...productGroups[0].metrics, margin_percent: '9.00' },
    },
    {
      ...productGroups[1],
      key: 2,
      name: 'Товар Б',
      metrics: { ...productGroups[1].metrics, margin_percent: '31.67' },
    },
    {
      ...productGroups[1],
      key: 3,
      name: 'Товар В',
      metrics: {
        sold_quantity: 1,
        revenue: 0,
        cost: 10000,
        expenses: { commission: 0, logistics: 0, advertising: 5000 },
        expense_total: 5000,
        profit: -10000,
        margin_percent: null,
      },
      sale_ids: [4],
    },
  ]
  useApi({ breakdown: () => HttpResponse.json(edgeGroups) })
  renderApp()

  await screen.findByRole('heading', { name: 'Рейтинг товаров по расходам' })
  const names = () =>
    within(screen.getByRole('table'))
      .getAllByRole('row')
      .slice(1, -1)
      .map((row) => row.textContent?.split('Максимум')[0].slice(0, 7))

  expect(names()).toEqual(['Товар А', 'Товар Б', 'Товар В'])
  expect(rowByName('Товар В').textContent).toContain('—')

  const expenses = screen.getByRole('button', { name: 'Сортировать по расходам' })
  await user.click(expenses)
  expect(expenses.closest('th')?.getAttribute('aria-sort')).toBe('ascending')
  expect(names()).toEqual(['Товар В', 'Товар Б', 'Товар А'])

  const margin = screen.getByRole('button', { name: 'Сортировать по марже' })
  await user.click(margin)
  expect(names()).toEqual(['Товар Б', 'Товар А', 'Товар В'])
  await user.click(margin)
  expect(names()).toEqual(['Товар А', 'Товар Б', 'Товар В'])

  const quantity = screen.getByRole('button', { name: 'Сортировать по количеству' })
  await user.click(quantity)
  expect(names()).toEqual(['Товар А', 'Товар Б', 'Товар В'])
  await user.click(quantity)
  expect(names()).toEqual(['Товар В', 'Товар Б', 'Товар А'])

  const revenue = screen.getByRole('button', { name: 'Сортировать по выручке' })
  await user.click(revenue)
  expect(names()).toEqual(['Товар А', 'Товар Б', 'Товар В'])
  await user.click(revenue)
  expect(names()).toEqual(['Товар В', 'Товар Б', 'Товар А'])

  const cost = screen.getByRole('button', { name: 'Сортировать по FIFO' })
  await user.click(cost)
  expect(names()).toEqual(['Товар А', 'Товар Б', 'Товар В'])
  await user.click(cost)
  expect(names()).toEqual(['Товар В', 'Товар Б', 'Товар А'])

  const profit = screen.getByRole('button', { name: 'Сортировать по прибыли' })
  await user.click(profit)
  expect(names()).toEqual(['Товар А', 'Товар Б', 'Товар В'])
  await user.click(profit)
  expect(names()).toEqual(['Товар В', 'Товар Б', 'Товар А'])
  expect(
    within(screen.getByRole('table')).getAllByRole('row').at(-1)?.textContent,
  ).toContain('1 610 ₽')
})

it('loads drilldown details on demand and explains expenses and profit per sale only from sales', async () => {
  const user = userEvent.setup()
  const calls = useApi()
  renderApp()

  await screen.findByRole('heading', { name: 'Рейтинг товаров по расходам' })
  expect(calls.operations).toEqual([])
  expect(calls.sales).toEqual([])

  const expensesButton = metricButton('Товар А', 'Расходы')
  expensesButton.focus()
  await user.keyboard('{Enter}')
  expect(expensesButton.getAttribute('aria-expanded')).toBe('true')

  const detailId = expensesButton.getAttribute('aria-controls')!
  const detail = document.getElementById(detailId)!
  expect(await within(detail).findByText('Товар А · Расходы')).toBeTruthy()
  expect(within(detail).getByText('850 ₽')).toBeTruthy()
  expect(within(detail).getByText('05.12.2026')).toBeTruthy()
  expect(within(detail).getByText('06.12.2026')).toBeTruthy()
  expect(within(detail).getByText('Ozon')).toBeTruthy()
  expect(within(detail).getByText('WB')).toBeTruthy()
  expect(within(detail).getByText('550 ₽')).toBeTruthy()
  expect(within(detail).getByText('300 ₽')).toBeTruthy()
  expect(within(detail).queryByText('01.12.2026')).toBeNull()
  expect(within(detail).queryByText('03.12.2026')).toBeNull()
  expect(within(detail).queryByText('04.12.2026')).toBeNull()
  expect(within(detail).queryByText('Поступление')).toBeNull()
  expect(calls.operations).toEqual([
    '?date_from=2026-12-01&date_to=2026-12-07',
  ])
  expect(calls.sales).toEqual([1, 2])

  await user.click(metricButton('Товар А', 'Прибыль'))
  const profitDetail = document.getElementById(
    'product-report-detail-1-profit',
  )!
  expect(await within(profitDetail).findByText('Товар А · Прибыль')).toBeTruthy()
  expect(within(profitDetail).getByText(/Выручка 4 500 ₽ − FIFO 2 800 ₽/)).toBeTruthy()
  expect(within(profitDetail).getByText(/= Прибыль 850 ₽/)).toBeTruthy()
  expect(within(profitDetail).getByText('650 ₽')).toBeTruthy()
  expect(within(profitDetail).getByText('200 ₽')).toBeTruthy()

  await user.click(metricButton('Товар А', 'Маржа'))
  const marginDetail = document.getElementById(
    'product-report-detail-1-margin_percent',
  )!
  expect(
    await within(marginDetail).findByText(
      'Прибыль 850 ₽ / Выручка 4 500 ₽ = 18,89%',
    ),
  ).toBeTruthy()
})

it('shows only WB on 06.12 and keeps the period filter for the drilldown', async () => {
  const user = userEvent.setup()
  const day06Group = [
    {
      key: 1,
      name: 'Товар А',
      metrics: {
        sold_quantity: 1,
        revenue: 150000,
        cost: 100000,
        expenses: { commission: 15000, logistics: 5000, advertising: 10000 },
        expense_total: 30000,
        profit: 20000,
        margin_percent: '13.33',
      },
      sale_ids: [2],
    },
  ]
  const day06Summary = {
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
  const calls = useApi({
    summary: () => HttpResponse.json(day06Summary),
    breakdown: () => HttpResponse.json(day06Group),
    operations: (request) => {
      const url = new URL(request.url)
      return HttpResponse.json(
        sales.filter(
          (sale) =>
            (!url.searchParams.get('date_from') ||
              sale.date >= url.searchParams.get('date_from')!) &&
            (!url.searchParams.get('date_to') ||
              sale.date <= url.searchParams.get('date_to')!),
        ),
      )
    },
  })
  renderApp()

  await screen.findByRole('heading', { name: 'Рейтинг товаров по расходам' })
  fireEvent.change(screen.getByLabelText('Начало периода'), {
    target: { value: '2026-12-06' },
  })
  fireEvent.change(screen.getByLabelText('Конец периода'), {
    target: { value: '2026-12-06' },
  })
  await waitFor(() =>
    expect(calls.breakdown.at(-1)).toBe(
      '?date_from=2026-12-06&date_to=2026-12-06&group_by=product',
    ),
  )

  await user.click(metricButton('Товар А', 'Расходы'))
  const detail = document.getElementById('product-report-detail-1-expense_total')!
  expect(await within(detail).findByText('06.12.2026')).toBeTruthy()
  expect(within(detail).getByText('WB')).toBeTruthy()
  expect(within(detail).getAllByText('300 ₽').length).toBeGreaterThan(0)
  expect(within(detail).queryByText('05.12.2026')).toBeNull()
  expect(within(detail).queryByText('Ozon')).toBeNull()
  expect(calls.operations.at(-1)).toBe(
    '?date_from=2026-12-06&date_to=2026-12-06',
  )
})

it('opens the shared sale panel with FIFO batches and restores focus, expansion and sort after Escape', async () => {
  const user = userEvent.setup()
  const calls = useApi()
  renderApp()

  await screen.findByRole('heading', { name: 'Рейтинг товаров по расходам' })
  const profitSort = screen.getByRole('button', { name: 'Сортировать по прибыли' })
  await user.click(profitSort)
  await user.click(profitSort)
  expect(profitSort.closest('th')?.getAttribute('aria-sort')).toBe('ascending')
  const rowOrder = () =>
    within(screen.getByRole('table'))
      .getAllByRole('row')
      .slice(1, -1)
      .filter((row) => !row.querySelector('h3'))
      .map((row) => row.textContent)
  const before = rowOrder()

  await user.click(metricButton('Товар А', 'Прибыль'))
  const detail = document.getElementById('product-report-detail-1-profit')!
  const trigger = await within(detail).findByRole('button', {
    name: 'Детали продажи Товар А от 05.12.2026',
  })
  trigger.focus()
  await user.keyboard('{Enter}')

  const panel = await screen.findByRole('dialog')
  expect(await within(panel).findByText('Продажа · Ozon · 05.12.2026')).toBeTruthy()
  expect(within(panel).getByText('Себестоимость FIFO')).toBeTruthy()
  expect(within(panel).getByText('01.12.2026')).toBeTruthy()
  expect(within(panel).getByText('1 × 800 ₽')).toBeTruthy()
  expect(within(panel).getByText('03.12.2026')).toBeTruthy()
  expect(within(panel).getByText('1 × 1 000 ₽')).toBeTruthy()
  expect(within(panel).getByText('650 ₽')).toBeTruthy()

  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(document.activeElement).toBe(trigger)
  expect(profitSort.closest('th')?.getAttribute('aria-sort')).toBe('ascending')
  expect(rowOrder()).toEqual(before)
  expect(
    document.getElementById('product-report-detail-1-profit'),
  ).toBeTruthy()
  expect(screen.getByLabelText('Начало периода')).toHaveProperty('value', '2026-12-01')
  expect(screen.getByLabelText('Конец периода')).toHaveProperty('value', '2026-12-07')
  expect(calls.sales.filter((id) => id === 1).length).toBeGreaterThanOrEqual(1)
})

it('drops stale drilldown data when the period changes', async () => {
  const user = userEvent.setup()
  const calls = useApi({
    breakdown: async (request) => {
      const url = new URL(request.url)
      if (url.searchParams.get('date_from') === '2026-12-06') {
        await delay(20)
        return HttpResponse.json([
          {
            ...productGroups[0],
            name: 'Товар А',
            metrics: {
              ...productGroups[0].metrics,
              sold_quantity: 1,
              revenue: 150000,
              cost: 100000,
              expenses: { commission: 15000, logistics: 5000, advertising: 10000 },
              expense_total: 30000,
              profit: 20000,
              margin_percent: '13.33',
            },
            sale_ids: [2],
          },
        ])
      }
      return HttpResponse.json(productGroups)
    },
  })
  renderApp()

  await screen.findByRole('heading', { name: 'Рейтинг товаров по расходам' })
  await user.click(metricButton('Товар А', 'Расходы'))
  const detail = document.getElementById('product-report-detail-1-expense_total')!
  expect(await within(detail).findByText('550 ₽')).toBeTruthy()

  fireEvent.change(screen.getByLabelText('Начало периода'), {
    target: { value: '2026-12-06' },
  })
  fireEvent.change(screen.getByLabelText('Конец периода'), {
    target: { value: '2026-12-06' },
  })

  await waitFor(() =>
    expect(document.getElementById('product-report-detail-1-expense_total')).toBeNull(),
  )
  expect(await screen.findByRole('heading', { name: 'Рейтинг товаров по расходам' })).toBeTruthy()
  const table = await screen.findByRole('table')
  await waitFor(() => expect(table.textContent).toContain('300 ₽'))
  expect(table.textContent).not.toContain('550 ₽')
  expect(calls.breakdown.at(-1)).toBe(
    '?date_from=2026-12-06&date_to=2026-12-06&group_by=product',
  )
})

it('refreshes the open drilldown after a write instead of keeping stale figures', async () => {
  const user = userEvent.setup()
  let created = false
  const updatedSummary = {
    ...summary,
    cost: 350000,
    profit: 211000,
    margin_percent: '30.58',
  }
  const updatedGroups = [
    {
      ...productGroups[0],
      metrics: {
        ...productGroups[0].metrics,
        sold_quantity: 3,
        cost: 230000,
        profit: 135000,
        margin_percent: '30.00',
      },
    },
    productGroups[1],
  ]
  const calls = useApi({
    summary: () => HttpResponse.json(created ? updatedSummary : summary),
    breakdown: () => HttpResponse.json(created ? updatedGroups : productGroups),
    sale: (id) =>
      HttpResponse.json(
        created && id === 1
          ? {
              ...saleDetails[0],
              metrics: {
                ...saleDetails[0].metrics,
                cost: 130000,
                profit: 115000,
                margin_percent: '38.33',
              },
              allocations: [
                { batch_id: 4, date: '2026-11-30', quantity: 1, unit_cost: 50000, value: 50000 },
                { batch_id: 1, date: '2026-12-01', quantity: 1, unit_cost: 80000, value: 80000 },
              ],
            }
          : saleDetails.find((item) => item.id === id),
      ),
  })
  server.use(
    http.post('/api/purchases', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      created = true
      return HttpResponse.json(
        { id: 4, kind: 'purchase', ...body },
        { status: 201 },
      )
    }),
  )
  renderApp()

  await screen.findByRole('heading', { name: 'Рейтинг товаров по расходам' })
  await user.click(metricButton('Товар А', 'Прибыль'))
  const detail = document.getElementById('product-report-detail-1-profit')!
  expect(await within(detail).findByText('650 ₽')).toBeTruthy()
  expect(calls.sales.length).toBeGreaterThan(0)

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

  const updatedDetail = await waitFor(() => {
    const element = document.getElementById('product-report-detail-1-profit')
    expect(element).toBeTruthy()
    return element!
  })
  expect(await within(updatedDetail).findByText('1 150 ₽')).toBeTruthy()
  expect(within(updatedDetail).getByText('1 350 ₽')).toBeTruthy()
  expect(within(updatedDetail).queryByText('650 ₽')).toBeNull()
  expect(screen.getByRole('table').textContent).toContain('2 110 ₽')
})

it('clears the drilldown selection and refreshes data after demo reset', async () => {
  const user = userEvent.setup()
  let reset = false
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/analytics/summary', () =>
      HttpResponse.json(
        reset ? summary : { ...summary, profit: 211000 },
      ),
    ),
    http.get('/api/analytics/breakdown', () =>
      HttpResponse.json(reset ? productGroups : productGroups),
    ),
    http.get('/api/operations', () => HttpResponse.json([...purchases, ...sales])),
    http.get('/api/sales/:id', ({ params }) =>
      HttpResponse.json(
        saleDetails.find((item) => item.id === Number(params.id)),
      ),
    ),
    http.post('/api/demo/reset', () => {
      reset = true
      return new HttpResponse(null, { status: 204 })
    }),
  )
  renderApp()

  await screen.findByRole('heading', { name: 'Рейтинг товаров по расходам' })
  await user.click(metricButton('Товар А', 'Расходы'))
  const detail = document.getElementById('product-report-detail-1-expense_total')!
  expect(await within(detail).findByText('550 ₽')).toBeTruthy()

  await user.click(screen.getByRole('button', { name: 'Сбросить демо' }))
  const dialog = await screen.findByRole('dialog')
  await user.click(within(dialog).getByRole('button', { name: 'Сбросить' }))

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(document.getElementById('product-report-detail-1-expense_total')).toBeNull()
  expect(
    await screen.findByRole('heading', { name: 'Рейтинг товаров по расходам' }),
  ).toBeTruthy()
  expect(await screen.findByText('1 610 ₽')).toBeTruthy()
})

it('shows loading, empty and retryable error states', async () => {
  const user = userEvent.setup()
  let breakdownCalls = 0
  server.use(
    http.get('/api/analytics/summary', async () => {
      await delay(20)
      return HttpResponse.json(summary)
    }),
    http.get('/api/analytics/breakdown', () => {
      breakdownCalls += 1
      return breakdownCalls === 1
        ? HttpResponse.error()
        : HttpResponse.json(productGroups)
    }),
  )
  renderApp()

  expect((await screen.findByRole('status')).textContent).toContain('Загрузка отчёта по товарам')
  expect(
    await screen.findByText('Не удалось загрузить отчёт по товарам'),
  ).toBeTruthy()
  expect(screen.getByRole('alert')).toBeTruthy()
  const retry = screen.getByRole('button', { name: 'Повторить' })
  retry.focus()
  await user.keyboard('{Enter}')
  expect(
    await screen.findByRole('heading', { name: 'Рейтинг товаров по расходам' }),
  ).toBeTruthy()
  expect(breakdownCalls).toBe(2)
})

it('shows an empty period with a dashed total margin', async () => {
  server.use(
    http.get('/api/analytics/summary', () =>
      HttpResponse.json({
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
      }),
    ),
    http.get('/api/analytics/breakdown', () => HttpResponse.json([])),
  )
  renderApp()

  expect(await screen.findByText('За этот период продаж нет')).toBeTruthy()
  const table = screen.getByRole('table')
  const rows = within(table).getAllByRole('row')
  expect(rows).toHaveLength(2)
  expect(rows[1].textContent).toContain('Итого')
  expect(rows[1].textContent).toContain('—')
})
