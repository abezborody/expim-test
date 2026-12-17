import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, expect, it } from 'vitest'
import { App } from './App'
import { legacyHashTarget } from './lib/legacy-hash'
import {
  normalizeJournalSearch,
  normalizeOverviewSearch,
  parseAppSearch,
  resolvePeriod,
  stringifyAppSearch,
} from './lib/search'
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
]

const marketplaceGroups = [
  {
    key: 'ozon',
    name: 'Ozon',
    metrics: {
      sold_quantity: 4,
      revenue: 540000,
      cost: 300000,
      expenses: { commission: 54000, logistics: 22000, advertising: 23000 },
      expense_total: 99000,
      profit: 141000,
      margin_percent: '26.11',
    },
    sale_ids: [1],
  },
]

const purchases = [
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
]

const saleDetail = {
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
}

function useApi() {
  const calls = {
    summary: [] as string[],
    breakdown: [] as string[],
    operations: [] as string[],
  }
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/inventory', () => HttpResponse.json([])),
    http.get('/api/analytics/summary', ({ request }) => {
      calls.summary.push(new URL(request.url).search)
      return HttpResponse.json(summary)
    }),
    http.get('/api/analytics/breakdown', ({ request }) => {
      const url = new URL(request.url)
      calls.breakdown.push(url.search)
      return HttpResponse.json(
        url.searchParams.get('group_by') === 'marketplace'
          ? marketplaceGroups
          : productGroups,
      )
    }),
    http.get('/api/operations', ({ request }) => {
      calls.operations.push(new URL(request.url).search)
      return HttpResponse.json([...purchases, ...sales])
    }),
    http.get('/api/sales/:id', () => HttpResponse.json(saleDetail)),
  )
  return calls
}

function renderAt(url: string) {
  window.history.replaceState(null, '', url)
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  return render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  )
}

afterEach(() => {
  window.history.replaceState(null, '', '/')
})

it('validates period and filter search parameters with Zod', () => {
  expect(resolvePeriod({})).toEqual({
    from: '2026-12-01',
    to: '2026-12-07',
  })
  expect(resolvePeriod(normalizeOverviewSearch({ from: '2026-12-03' }))).toEqual({
    from: '2026-12-03',
    to: '',
  })
  expect(resolvePeriod(normalizeOverviewSearch({ to: '2026-12-05' }))).toEqual({
    from: '',
    to: '2026-12-05',
  })
  expect(normalizeOverviewSearch({ from: '', to: '' })).toEqual({
    from: '',
    to: '',
  })
  expect(
    normalizeOverviewSearch({ from: '2026-12-01', to: '2026-12-07' }),
  ).toEqual({})
  expect(
    normalizeOverviewSearch({ from: '2026-02-30', to: '2026-12-07' }),
  ).toEqual({})
  expect(
    normalizeOverviewSearch({ from: '2026-02-29', to: '2026-12-07' }),
  ).toEqual({})
  expect(
    normalizeOverviewSearch({ from: '0000-01-01', to: '2026-12-07' }),
  ).toEqual({})
  expect(
    normalizeOverviewSearch({ from: '2024-02-29', to: '2024-03-01' }),
  ).toEqual({ from: '2024-02-29', to: '2024-03-01' })
  expect(
    normalizeOverviewSearch({ from: '2026-12-10', to: '2026-12-07' }),
  ).toEqual({})

  expect(
    normalizeOverviewSearch({
      groupBy: 'marketplace',
      metric: 'profit',
    }),
  ).toEqual({ groupBy: 'marketplace', metric: 'profit' })
  expect(
    normalizeOverviewSearch({
      groupBy: 'invalid',
      metric: 'margin_percent',
    }),
  ).toEqual({ metric: 'margin_percent' })

  expect(
    normalizeJournalSearch({
      metric: 'profit',
      kind: 'sale',
      product: '1',
      marketplace: 'ozon',
      from: '2026-12-02',
      to: '2026-12-06',
    }),
  ).toEqual({
    from: '2026-12-02',
    to: '2026-12-06',
    metric: 'profit',
    kind: 'sale',
    product: 1,
    marketplace: 'ozon',
  })
  expect(
    normalizeJournalSearch({
      metric: 'bogus',
      kind: 'purchase',
      product: 'abc',
      marketplace: 'ozon',
    }),
  ).toEqual({ kind: 'purchase' })
  expect(
    normalizeJournalSearch({ product: '0', marketplace: 'ebay' }),
  ).toEqual({})

  expect(stringifyAppSearch(parseAppSearch('?to=&from=&metric=profit'))).toBe(
    '?from=&metric=profit&to=',
  )
})

it('maps every legacy hash target once with replace', async () => {
  expect(legacyHashTarget('#overview')).toBe('/')
  expect(legacyHashTarget('#inventory')).toBe('/inventory')
  expect(legacyHashTarget('#report')).toBe('/report')
  expect(legacyHashTarget('#journal')).toBe('/journal')
  expect(legacyHashTarget('#journal?metric=profit')).toBe(
    '/journal?metric=profit',
  )
  expect(legacyHashTarget('#journal?metric=bad')).toBe('/journal')

  useApi()
  const before = window.history.length
  renderAt('/#journal?metric=profit')
  expect(await screen.findByRole('heading', { name: 'Журнал продаж' })).toBeTruthy()
  expect(window.location.pathname).toBe('/journal')
  expect(window.location.search).toBe('?metric=profit')
  expect(window.location.hash).toBe('')
  expect(window.history.length).toBe(before)
  expect(await screen.findByRole('table')).toBeTruthy()
})

it('redirects unknown paths to the overview with replace', async () => {
  useApi()
  const before = window.history.length
  renderAt('/unknown/deep')
  expect(await screen.findByRole('heading', { name: 'Финансовый обзор' })).toBeTruthy()
  expect(window.location.pathname).toBe('/')
  expect(window.location.search).toBe('')
  expect(window.history.length).toBe(before)
})

it('replaces invalid calendar and reversed URL periods before requesting the API', async () => {
  const calls = useApi()
  renderAt('/?from=2026-02-30&to=2026-12-07&groupBy=marketplace')
  expect(await screen.findByRole('heading', { name: 'Финансовый обзор' })).toBeTruthy()
  await waitFor(() => expect(calls.summary.length).toBeGreaterThan(0))
  expect(window.location.pathname).toBe('/')
  expect(window.location.search).toBe('?groupBy=marketplace')
  expect(calls.summary).toEqual(['?date_from=2026-12-01&date_to=2026-12-07'])
  expect(calls.breakdown.at(-1)).toBe(
    '?date_from=2026-12-01&date_to=2026-12-07&group_by=marketplace',
  )
  expect(screen.getByLabelText('Начало периода')).toHaveProperty('value', '2026-12-01')
  expect(screen.getByLabelText('Конец периода')).toHaveProperty('value', '2026-12-07')
})

it('restores overview filters from the URL and transfers only the period between pages', async () => {
  const calls = useApi()
  const user = userEvent.setup()
  renderAt('/?from=2026-12-03&to=2026-12-06&groupBy=marketplace&metric=profit')

  expect(await screen.findByRole('heading', { name: 'Финансовый обзор' })).toBeTruthy()
  const marketplaceToggle = await screen.findByRole('radio', {
    name: 'Маркетплейсы',
  })
  expect(marketplaceToggle.getAttribute('aria-checked')).toBe('true')
  expect(
    screen.getByRole('radio', { name: 'Прибыль' }).getAttribute('aria-checked'),
  ).toBe('true')
  expect(calls.breakdown.at(-1)).toBe(
    '?date_from=2026-12-03&date_to=2026-12-06&group_by=marketplace',
  )

  const journalLink = screen.getByRole('link', { name: 'Операции' })
  expect(journalLink.getAttribute('aria-current')).toBeNull()
  await user.click(journalLink)
  expect(await screen.findByRole('heading', { name: 'Журнал' })).toBeTruthy()
  expect(window.location.pathname).toBe('/journal')
  expect(window.location.search).toBe('?from=2026-12-03&to=2026-12-06')
  expect(
    screen.getByRole('link', { name: 'Операции' }).getAttribute('aria-current'),
  ).toBe('page')

  await user.click(screen.getByRole('link', { name: 'Отчёт по товарам' }))
  expect(await screen.findByRole('heading', { name: 'Отчёт по товарам' })).toBeTruthy()
  expect(window.location.pathname).toBe('/report')
  expect(window.location.search).toBe('?from=2026-12-03&to=2026-12-06')
})

it('saves overview grouping and metric in the URL and keeps them when the period changes', async () => {
  const calls = useApi()
  const user = userEvent.setup()
  renderAt('/')

  const marketplace = await screen.findByRole('radio', { name: 'Маркетплейсы' })
  await user.click(marketplace)
  await user.click(screen.getByRole('radio', { name: 'Прибыль' }))

  await waitFor(() => {
    const params = new URLSearchParams(window.location.search)
    expect(params.get('groupBy')).toBe('marketplace')
    expect(params.get('metric')).toBe('profit')
  })

  fireEvent.change(screen.getByLabelText('Начало периода'), {
    target: { value: '2026-12-04' },
  })
  await waitFor(() => {
    const params = new URLSearchParams(window.location.search)
    expect(params.get('from')).toBe('2026-12-04')
    expect(params.get('to')).toBe('2026-12-07')
    expect(params.get('groupBy')).toBe('marketplace')
    expect(params.get('metric')).toBe('profit')
  })
  await waitFor(() =>
    expect(calls.breakdown.at(-1)).toBe(
      '?date_from=2026-12-04&date_to=2026-12-07&group_by=marketplace',
    ),
  )
})

it('persists journal filters in the URL, ignores invalid ones and keeps them across period changes', async () => {
  const calls = useApi()
  const user = userEvent.setup()
  renderAt(
    '/journal?from=2026-12-03&to=2026-12-06&metric=bogus&kind=bogus&product=abc&marketplace=ebay',
  )

  expect(await screen.findByRole('heading', { name: 'Журнал' })).toBeTruthy()
  expect(window.location.search).toBe('?from=2026-12-03&to=2026-12-06')
  await screen.findByRole('table')

  await user.click(screen.getByLabelText('Тип операции'))
  await user.click(await screen.findByRole('option', { name: 'Продажи' }))
  await user.click(screen.getByLabelText('Товар'))
  await user.click(await screen.findByRole('option', { name: 'Товар А' }))
  await user.click(screen.getByLabelText('Площадка'))
  await user.click(await screen.findByRole('option', { name: 'Ozon' }))

  await waitFor(() => {
    const params = new URLSearchParams(window.location.search)
    expect(params.get('from')).toBe('2026-12-03')
    expect(params.get('to')).toBe('2026-12-06')
    expect(params.get('kind')).toBe('sale')
    expect(params.get('product')).toBe('1')
    expect(params.get('marketplace')).toBe('ozon')
  })

  fireEvent.change(screen.getByLabelText('Начало периода'), {
    target: { value: '2026-12-04' },
  })
  await waitFor(() => {
    const params = new URLSearchParams(window.location.search)
    expect(params.get('from')).toBe('2026-12-04')
    expect(params.get('to')).toBe('2026-12-06')
    expect(params.get('kind')).toBe('sale')
    expect(params.get('product')).toBe('1')
    expect(params.get('marketplace')).toBe('ozon')
  })

  await waitFor(() =>
    expect(calls.operations.at(-1)).toBe(
      '?date_from=2026-12-04&date_to=2026-12-06',
    ),
  )
  const table = await screen.findByRole('table')
  expect(within(table).getAllByRole('row')).toHaveLength(2)
  expect(table.textContent).toContain('05.12.2026')
  expect(table.textContent).toContain('Ozon')
})

it('restores journal filters after reload and resets period and filters on the current page', async () => {
  useApi()
  server.use(
    http.post('/api/demo/reset', () => new HttpResponse(null, { status: 204 })),
  )
  const first = renderAt(
    '/journal?from=2026-12-03&to=2026-12-06&kind=sale&product=1&marketplace=ozon',
  )
  expect(await screen.findByRole('heading', { name: 'Журнал' })).toBeTruthy()
  await screen.findByRole('table')
  expect(screen.getByLabelText('Тип операции').textContent).toContain('Продажи')
  expect(screen.getByLabelText('Товар').textContent).toContain('Товар А')
  expect(screen.getByLabelText('Площадка').textContent).toContain('Ozon')
  first.unmount()

  renderAt(
    '/journal?from=2026-12-03&to=2026-12-06&kind=sale&product=1&marketplace=ozon',
  )
  expect(await screen.findByRole('heading', { name: 'Журнал' })).toBeTruthy()
  await screen.findByRole('table')
  expect(screen.getByLabelText('Тип операции').textContent).toContain('Продажи')
  expect(screen.getByLabelText('Товар').textContent).toContain('Товар А')
  expect(screen.getByLabelText('Площадка').textContent).toContain('Ozon')

  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Сбросить демо' }))
  const dialog = await screen.findByRole('dialog')
  await user.click(within(dialog).getByRole('button', { name: 'Сбросить' }))

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(await screen.findByRole('heading', { name: 'Журнал' })).toBeTruthy()
  expect(window.location.pathname).toBe('/journal')
  expect(window.location.search).toBe('')
  expect(screen.getByLabelText('Начало периода')).toHaveProperty('value', '2026-12-01')
  expect(screen.getByLabelText('Конец периода')).toHaveProperty('value', '2026-12-07')
  await screen.findByRole('table')
  expect(screen.getByLabelText('Тип операции').textContent).toContain('Все операции')
  expect(screen.getByLabelText('Товар').textContent).toContain('Все товары')
  expect(screen.getByLabelText('Площадка').textContent).toContain('Все площадки')
})

it('isolates router state between mounts', async () => {
  useApi()
  const first = renderAt('/journal?metric=profit')
  expect(await screen.findByRole('heading', { name: 'Журнал продаж' })).toBeTruthy()
  expect(await screen.findByText(/Только продажи/)).toBeTruthy()
  first.unmount()

  renderAt('/')
  expect(await screen.findByRole('heading', { name: 'Финансовый обзор' })).toBeTruthy()
  expect(screen.queryByText(/Только продажи/)).toBeNull()
  expect(screen.getByRole('link', { name: 'Обзор' }).getAttribute('aria-current')).toBe('page')
})
