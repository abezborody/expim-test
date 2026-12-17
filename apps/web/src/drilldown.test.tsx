import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { beforeEach, expect, it } from 'vitest'
import { App } from './App'
import { server } from './test/setup'

const products = [
  { id: 1, sku: 'PRODUCT-A', name: 'Товар А', marketplaces: ['ozon', 'wb'] },
  { id: 2, sku: 'PRODUCT-B', name: 'Товар Б', marketplaces: ['ozon', 'wb'] },
]

const inventory = [
  {
    product_id: 1,
    quantity: 1,
    value: 100000,
    average_unit_cost: 100000,
    batches: [
      { batch_id: 2, date: '2026-12-03', quantity: 1, unit_cost: 100000, value: 100000 },
    ],
  },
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
  {
    id: 1,
    kind: 'purchase',
    date: '2026-12-01',
    product_id: 1,
    quantity: 1,
    unit_cost: 80000,
  },
  {
    id: 2,
    kind: 'purchase',
    date: '2026-12-03',
    product_id: 1,
    quantity: 3,
    unit_cost: 100000,
  },
  {
    id: 3,
    kind: 'purchase',
    date: '2026-12-04',
    product_id: 2,
    quantity: 5,
    unit_cost: 60000,
  },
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

const saleDetail = {
  ...sales[0],
  metrics: {
    sold_quantity: 2,
    revenue: 300000,
    cost: 180000,
    expenses: { commission: 30000, logistics: 10000, advertising: 15000 },
    expense_total: 55000,
    profit: 65000,
    margin_percent: '21.67',
  },
  allocations: [
    { batch_id: 1, date: '2026-12-01', quantity: 1, unit_cost: 80000, value: 80000 },
    { batch_id: 2, date: '2026-12-03', quantity: 1, unit_cost: 100000, value: 100000 },
  ],
}

function renderApp(hash = '/', staleTime = 0) {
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

function useApi(overrides?: { operations?: (request: Request) => Response | Promise<Response> }) {
  const operationQueries: string[] = []
  const saleIds: string[] = []
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/inventory', () => HttpResponse.json(inventory)),
    http.get('/api/analytics/summary', () => HttpResponse.json(summary)),
    http.get('/api/analytics/breakdown', () => HttpResponse.json(productGroups)),
    http.get('/api/operations', ({ request }) => {
      operationQueries.push(new URL(request.url).search)
      return overrides?.operations?.(request) ?? HttpResponse.json([...purchases, ...sales])
    }),
    http.get('/api/sales/:id', ({ params }) => {
      saleIds.push(String(params.id))
      return HttpResponse.json(saleDetail)
    }),
  )
  return { operationQueries, saleIds }
}

beforeEach(() => {
  window.history.replaceState(null, '', '/')
})

it('keeps revenue, expenses and profit static while the journal stays standalone and shares the period', async () => {
  const { operationQueries } = useApi()
  const user = userEvent.setup()
  renderApp()

  const summaryRegion = await screen.findByRole('region', { name: 'Показатели за период' })
  await within(summaryRegion).findByText('1 610 ₽')
  for (const name of ['Выручка', 'Расходы', 'Прибыль']) {
    const card = within(summaryRegion).getByRole('group', { name })
    expect(card.querySelector('button')).toBeNull()
    card.click()
  }
  expect(screen.getByRole('heading', { name: 'Финансовый обзор' })).toBeTruthy()
  expect(window.location.hash).toBe('')

  fireEvent.change(screen.getByLabelText('Начало периода'), {
    target: { value: '2026-12-03' },
  })
  const updatedSummary = await screen.findByRole('region', { name: 'Показатели за период' })
  await within(updatedSummary).findByText('1 610 ₽')

  await user.click(screen.getByRole('link', { name: 'Операции' }))

  expect(await screen.findByRole('heading', { name: 'Журнал' })).toBeTruthy()
  expect(screen.getByLabelText('Начало периода')).toHaveProperty('value', '2026-12-03')
  expect(screen.getByLabelText('Конец периода')).toHaveProperty('value', '2026-12-07')

  await waitFor(() =>
    expect(operationQueries.at(-1)).toBe('?date_from=2026-12-03&date_to=2026-12-07'),
  )
  const table = await screen.findByRole('table')
  expect(within(table).getAllByRole('row')).toHaveLength(7)
  expect(within(table).getAllByText('Поступление').length).toBeGreaterThan(0)
  expect(within(table).getByText('05.12.2026')).toBeTruthy()
  expect(within(table).getByText('06.12.2026')).toBeTruthy()
  expect(within(table).getByText('07.12.2026')).toBeTruthy()
})

it('expands only sales from group sale_ids, opens the shared sale panel and restores focus and sort', async () => {
  const { operationQueries, saleIds } = useApi()
  const user = userEvent.setup()
  renderApp()

  const table = await screen.findByRole('table')
  await user.click(screen.getByRole('button', { name: 'Сортировать по прибыли' }))
  expect(
    screen.getByRole('button', { name: 'Сортировать по прибыли' }).closest('th')?.getAttribute('aria-sort'),
  ).toBe('ascending')
  const rowsBefore = within(table).getAllByRole('row').slice(1, -1).map((row) => row.textContent)
  expect(rowsBefore[0]).toContain('Товар Б')
  expect(rowsBefore[1]).toContain('Товар А')

  const toggle = screen.getByRole('button', { name: 'Продажи группы Товар А' })
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  await user.click(toggle)
  expect(toggle.getAttribute('aria-expanded')).toBe('true')

  await waitFor(() =>
    expect(operationQueries.at(-1)).toBe('?date_from=2026-12-01&date_to=2026-12-07'),
  )
  const contentId = toggle.getAttribute('aria-controls')
  expect(contentId).toBeTruthy()
  const expanded = document.getElementById(contentId!)!
  expect(await within(expanded).findByText('05.12.2026')).toBeTruthy()
  expect(within(expanded).getByText('06.12.2026')).toBeTruthy()
  expect(within(expanded).getByText('Ozon')).toBeTruthy()
  expect(within(expanded).getByText('WB')).toBeTruthy()
  expect(within(expanded).queryByText('01.12.2026')).toBeNull()
  expect(within(expanded).queryByText('03.12.2026')).toBeNull()
  expect(within(expanded).queryByText('04.12.2026')).toBeNull()
  expect(within(expanded).queryByText('Поступление')).toBeNull()

  const trigger = within(expanded).getByRole('button', { name: /Детали продажи.*05\.12\.2026/ })
  trigger.focus()
  await user.keyboard('{Enter}')

  const panel = await screen.findByRole('dialog')
  expect(await within(panel).findByText('Продажа · Ozon · 05.12.2026')).toBeTruthy()
  expect(within(panel).getByText('Товар А')).toBeTruthy()
  expect(within(panel).getByText('650 ₽')).toBeTruthy()
  expect(within(panel).getByText('21,67%')).toBeTruthy()
  expect(saleIds).toEqual(['1'])

  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(document.activeElement).toBe(trigger)
  expect(
    screen.getByRole('button', { name: 'Сортировать по прибыли' }).closest('th')?.getAttribute('aria-sort'),
  ).toBe('ascending')
  const rowsAfter = within(screen.getByRole('table')).getAllByRole('row').slice(1, -1).map((row) => row.textContent)
  expect(rowsAfter[0]).toContain('Товар Б')
});

it('retries a failed sales load inside an expanded group', async () => {
  let calls = 0
  useApi({
    operations: () => {
      calls += 1
      return calls === 1 ? HttpResponse.error() : HttpResponse.json([...purchases, ...sales])
    },
  })
  const user = userEvent.setup()
  renderApp()

  const toggle = await screen.findByRole('button', { name: 'Продажи группы Товар А' })
  await user.click(toggle)
  expect(await screen.findByText('Не удалось загрузить продажи')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Повторить' }))
  const contentId = toggle.getAttribute('aria-controls')!
  const expanded = document.getElementById(contentId)!
  expect(await within(expanded).findByText('05.12.2026')).toBeTruthy()
  expect(calls).toBe(2)
})

it('opens inventory from the stock indicator with expandable batches and preserves the period', async () => {
  const inventoryQueries: string[] = []
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/inventory', ({ request }) => {
      inventoryQueries.push(new URL(request.url).search)
      return HttpResponse.json(inventory)
    }),
    http.get('/api/analytics/summary', () => HttpResponse.json(summary)),
    http.get('/api/analytics/breakdown', () => HttpResponse.json(productGroups)),
  )
  const user = userEvent.setup()
  renderApp()

  await screen.findByRole('region', { name: 'Показатели за период' })
  fireEvent.change(screen.getByLabelText('Начало периода'), {
    target: { value: '2026-12-03' },
  })
  await waitFor(() =>
    expect(screen.getByLabelText('Начало периода')).toHaveProperty('value', '2026-12-03'),
  )
  fireEvent.change(screen.getByLabelText('Конец периода'), {
    target: { value: '2026-12-06' },
  })
  await waitFor(() =>
    expect(screen.getByLabelText('Конец периода')).toHaveProperty('value', '2026-12-06'),
  )
  const updatedSummary = await screen.findByRole('region', { name: 'Показатели за период' })
  await within(updatedSummary).findByText('1 610 ₽')

  await user.click(within(updatedSummary).getByRole('button', { name: /В товарах/ }))

  expect(await screen.findByRole('heading', { name: 'Остатки' })).toBeTruthy()
  expect(screen.getByLabelText('Начало периода')).toHaveProperty('value', '2026-12-03')
  expect(screen.getByLabelText('Конец периода')).toHaveProperty('value', '2026-12-06')
  await waitFor(() => expect(inventoryQueries).toEqual(['?date_to=2026-12-06']))

  const toggle = await screen.findByRole('button', { name: 'Партии товара Товар А' })
  await user.click(toggle)
  const batchesId = toggle.getAttribute('aria-controls')!
  const batches = document.getElementById(batchesId)!
  expect(batches.textContent).toContain('03.12.2026')
  expect(batches.textContent).toContain('1 000 ₽')

  await user.click(screen.getByRole('link', { name: 'Обзор' }))
  expect(await screen.findByRole('heading', { name: 'Финансовый обзор' })).toBeTruthy()
  expect(screen.getByLabelText('Начало периода')).toHaveProperty('value', '2026-12-03')
  expect(screen.getByLabelText('Конец периода')).toHaveProperty('value', '2026-12-06')
})

it('keeps the standalone journal reachable from navigation after visiting the overview', async () => {
  useApi()
  const user = userEvent.setup()
  renderApp()

  const summaryRegion = await screen.findByRole('region', { name: 'Показатели за период' })
  expect(within(summaryRegion).getByRole('group', { name: 'Выручка' })).toBeTruthy()
  expect(within(summaryRegion).queryByRole('button', { name: /Выручка/ })).toBeNull()
  expect(within(summaryRegion).queryByRole('button', { name: /Расходы/ })).toBeNull()
  expect(within(summaryRegion).queryByRole('button', { name: /Прибыль/ })).toBeNull()

  await user.click(screen.getByRole('link', { name: 'Операции' }))
  expect(await screen.findByRole('heading', { name: 'Журнал' })).toBeTruthy()
  const table = await screen.findByRole('table')
  expect(within(table).getAllByText('Поступление').length).toBeGreaterThan(0)
  expect(within(table).getAllByRole('row')).toHaveLength(7)
})
