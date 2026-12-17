import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { beforeEach, expect, it } from 'vitest'
import { App } from './App'
import { server } from './test/setup'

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

const breakdown = [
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

function findSummaryRegion() {
  return screen.findByRole('region', { name: 'Показатели за период' })
}

function renderApp() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })

  render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  server.use(
    http.get('/api/analytics/breakdown', () => HttpResponse.json(breakdown)),
  )
})

it('opens the overview for the default period and renders server metrics and expense categories', async () => {
  const summaryQueries: string[] = []
  server.use(
    http.get('/api/analytics/summary', ({ request }) => {
      summaryQueries.push(new URL(request.url).search)
      return HttpResponse.json(summary)
    }),
  )

  renderApp()

  expect(await screen.findByRole('heading', { name: 'Финансовый обзор' })).toBeTruthy()
  const summaryPanel = await findSummaryRegion()
  expect(await within(summaryPanel).findByText('1 610 ₽')).toBeTruthy()
  expect(within(summaryPanel).getByText('Маржа 23,33%')).toBeTruthy()
  expect(within(summaryPanel).getByText('Себестоимость 4 000 ₽')).toBeTruthy()
  expect(within(summaryPanel).getByText('6 900 ₽')).toBeTruthy()
  expect(within(summaryPanel).getByText('Продано 5 шт.')).toBeTruthy()
  expect(within(summaryPanel).getByText('1 290 ₽')).toBeTruthy()
  expect(within(summaryPanel).getByText('18,70% выручки')).toBeTruthy()
  expect(within(summaryPanel).getByText('В товаре на 07.12.2026')).toBeTruthy()
  expect(within(summaryPanel).getByText('2 800 ₽')).toBeTruthy()
  expect(within(summaryPanel).getByText('4 шт.')).toBeTruthy()
  expect(screen.getAllByText('Комиссия').length).toBeGreaterThan(0)
  expect(screen.getAllByText('690 ₽').length).toBeGreaterThan(0)
  expect(screen.getAllByText('Логистика').length).toBeGreaterThan(0)
  expect(screen.getAllByText('270 ₽').length).toBeGreaterThan(0)
  expect(screen.getAllByText('Реклама').length).toBeGreaterThan(0)
  expect(screen.getAllByText('330 ₽').length).toBeGreaterThan(0)
  expect(summaryQueries).toEqual(['?date_from=2026-12-01&date_to=2026-12-07'])
})

it('syncs the shared period across overview and inventory and sends only date_to to inventory', async () => {
  const user = userEvent.setup()
  const summaryQueries: string[] = []
  const inventoryQueries: string[] = []
  server.use(
    http.get('/api/analytics/summary', ({ request }) => {
      summaryQueries.push(new URL(request.url).search)
      return HttpResponse.json(summary)
    }),
    http.get('/api/products', () =>
      HttpResponse.json([
        { id: 1, sku: 'PRODUCT-A', name: 'Товар А', marketplaces: ['ozon', 'wb'] },
      ]),
    ),
    http.get('/api/inventory', ({ request }) => {
      inventoryQueries.push(new URL(request.url).search)
      return HttpResponse.json([])
    }),
  )

  renderApp()
  expect(await within(await findSummaryRegion()).findByText('1 610 ₽')).toBeTruthy()

  fireEvent.change(screen.getByLabelText('Начало периода'), {
    target: { value: '2026-12-03' },
  })
  fireEvent.change(screen.getByLabelText('Конец периода'), {
    target: { value: '2026-12-06' },
  })

  await waitFor(() =>
    expect(summaryQueries).toEqual([
      '?date_from=2026-12-01&date_to=2026-12-07',
      '?date_from=2026-12-03&date_to=2026-12-07',
      '?date_from=2026-12-03&date_to=2026-12-06',
    ]),
  )
  expect(await screen.findByText('В товаре на 06.12.2026')).toBeTruthy()

  await user.click(screen.getByRole('link', { name: 'Остатки' }))

  expect(await screen.findByRole('heading', { name: 'Остатки' })).toBeTruthy()
  await waitFor(() => expect(inventoryQueries).toEqual(['?date_to=2026-12-06']))
  expect((screen.getByLabelText('Начало периода') as HTMLInputElement).value).toBe(
    '2026-12-03',
  )
})

it('omits empty date bounds for summary and inventory requests', async () => {
  const summaryQueries: string[] = []
  const inventoryQueries: string[] = []
  server.use(
    http.get('/api/analytics/summary', ({ request }) => {
      summaryQueries.push(new URL(request.url).search)
      return HttpResponse.json(summary)
    }),
    http.get('/api/products', () => HttpResponse.json([])),
    http.get('/api/inventory', ({ request }) => {
      inventoryQueries.push(new URL(request.url).search)
      return HttpResponse.json([])
    }),
  )

  renderApp()
  expect(await within(await findSummaryRegion()).findByText('1 610 ₽')).toBeTruthy()

  fireEvent.change(screen.getByLabelText('Начало периода'), {
    target: { value: '' },
  })
  await waitFor(() => expect(summaryQueries).toContain('?date_to=2026-12-07'))

  fireEvent.change(screen.getByLabelText('Конец периода'), {
    target: { value: '' },
  })
  await waitFor(() => expect(summaryQueries).toContain(''))

  fireEvent.click(screen.getByRole('link', { name: 'Остатки' }))
  expect(await screen.findByRole('heading', { name: 'Остатки' })).toBeTruthy()
  await waitFor(() => expect(inventoryQueries).toEqual(['']))
})

it('shows loading placeholders while the overview is pending', async () => {
  server.use(
    http.get('/api/analytics/summary', async () => {
      await delay(20)
      return HttpResponse.json(summary)
    }),
  )

  renderApp()

  expect(screen.getByRole('heading', { name: 'Финансовый обзор' })).toBeTruthy()
  expect(screen.getByRole('status').textContent).toContain('Загрузка обзора')
  expect((await screen.findAllByText('1 610 ₽')).length).toBeGreaterThan(0)
})

it('shows zero sales with dashed percentages and keeps available stock', async () => {
  server.use(
    http.get('/api/analytics/summary', () =>
      HttpResponse.json({
        sold_quantity: 0,
        revenue: 0,
        cost: 0,
        expense_total: 0,
        expenses: { commission: 0, logistics: 0, advertising: 0 },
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
  expect(screen.getByText('Маржа —')).toBeTruthy()
  expect(screen.getByText('— выручки')).toBeTruthy()
  expect(screen.getByText('3 800 ₽')).toBeTruthy()
  expect(screen.getByText('4 шт.')).toBeTruthy()
  expect(screen.getAllByText('0 ₽').length).toBeGreaterThanOrEqual(3)
  expect(screen.getAllByText('Комиссия').length).toBeGreaterThan(0)
  expect(screen.getAllByText('Логистика').length).toBeGreaterThan(0)
  expect(screen.getAllByText('Реклама').length).toBeGreaterThan(0)
})

it('shows negative profit and keeps undefined percentages dashed when revenue is zero', async () => {
  server.use(
    http.get('/api/analytics/summary', () =>
      HttpResponse.json({
        sold_quantity: 1,
        revenue: 0,
        cost: 10000,
        expense_total: 0,
        expenses: { commission: 0, logistics: 0, advertising: 0 },
        profit: -10000,
        margin_percent: null,
        expense_percent: null,
        stock_quantity: 3,
        stock_value: 300000,
      }),
    ),
    http.get('/api/analytics/breakdown', () => HttpResponse.json([])),
  )

  renderApp()

  const summary = await findSummaryRegion()
  expect(within(summary).getByText('−100 ₽')).toBeTruthy()
  expect(within(summary).getByText('Маржа —')).toBeTruthy()
  expect(within(summary).getByText('— выручки')).toBeTruthy()
  expect(within(summary).getByText('Себестоимость 100 ₽')).toBeTruthy()
  expect(screen.queryByText('За этот период продаж нет')).toBeNull()
})

it('recovers from an overview read failure with keyboard retry', async () => {
  const user = userEvent.setup()
  let calls = 0
  server.use(
    http.get('/api/analytics/summary', () => {
      calls += 1
      return calls === 1 ? HttpResponse.error() : HttpResponse.json(summary)
    }),
  )

  renderApp()

  expect(await screen.findByText('Не удалось загрузить обзор')).toBeTruthy()
  expect(screen.getByRole('alert')).toBeTruthy()
  const retry = screen.getByRole('button', { name: 'Повторить' })
  retry.focus()
  await user.keyboard('{Enter}')

  expect((await screen.findAllByText('1 610 ₽')).length).toBeGreaterThan(0)
  expect(calls).toBe(2)
})

it('treats an invalid overview payload as an error that can be retried', async () => {
  const user = userEvent.setup()
  let calls = 0
  server.use(
    http.get('/api/analytics/summary', () => {
      calls += 1
      return calls === 1
        ? HttpResponse.json({ ...summary, margin_percent: '23.3' })
        : HttpResponse.json(summary)
    }),
  )

  renderApp()

  expect(await screen.findByText('Не удалось загрузить обзор')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Повторить' }))
  expect((await screen.findAllByText('1 610 ₽')).length).toBeGreaterThan(0)
})

it('shows an error state when the API rejects a reversed period', async () => {
  server.use(
    http.get('/api/analytics/summary', ({ request }) => {
      const url = new URL(request.url)
      const from = url.searchParams.get('date_from') ?? ''
      const to = url.searchParams.get('date_to') ?? ''
      if (from > to) {
        return HttpResponse.json(
          { detail: [{ loc: ['query', 'date_to'], msg: 'invalid period', type: 'value_error' }] },
          { status: 422 },
        )
      }
      return HttpResponse.json(summary)
    }),
  )

  renderApp()
  expect(await within(await findSummaryRegion()).findByText('1 610 ₽')).toBeTruthy()

  fireEvent.change(screen.getByLabelText('Начало периода'), {
    target: { value: '2026-12-10' },
  })

  expect(await screen.findByText('Не удалось загрузить обзор')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Повторить' })).toBeTruthy()
})

it('retries both summary and breakdown after a combined read failure', async () => {
  const user = userEvent.setup()
  let summaryCalls = 0
  let breakdownCalls = 0
  server.use(
    http.get('/api/analytics/summary', () => {
      summaryCalls += 1
      return summaryCalls === 1 ? HttpResponse.error() : HttpResponse.json(summary)
    }),
    http.get('/api/analytics/breakdown', () => {
      breakdownCalls += 1
      return breakdownCalls === 1
        ? HttpResponse.error()
        : HttpResponse.json(breakdown)
    }),
  )

  renderApp()

  expect(await screen.findByText('Не удалось загрузить обзор')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Повторить' }))

  expect((await screen.findAllByText('1 610 ₽')).length).toBeGreaterThan(0)
  await waitFor(() => expect(screen.queryByText('Не удалось загрузить обзор')).toBeNull())
  expect(summaryCalls).toBe(2)
  expect(breakdownCalls).toBe(2)
})
