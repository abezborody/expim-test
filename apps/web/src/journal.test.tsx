import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { expect, it } from 'vitest'
import { App } from './App'
import { server } from './test/setup'

const products = [
  { id: 1, sku: 'PRODUCT-A', name: 'Товар А', marketplaces: ['ozon', 'wb'] },
  { id: 2, sku: 'PRODUCT-B', name: 'Товар Б', marketplaces: ['ozon', 'wb'] },
]

const purchases = [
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

function renderApp() {
  window.history.replaceState(null, '', '/inventory')
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })

  render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  )
}

function useApi(overrides?: {
  operations?: (request: Request) => Response | Promise<Response>
  sale?: (id: string) => Response | Promise<Response>
}) {
  const operationQueries: string[] = []
  const saleIds: string[] = []
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/inventory', () => HttpResponse.json([])),
    http.get('/api/operations', ({ request }) => {
      operationQueries.push(new URL(request.url).search)
      return overrides?.operations?.(request) ?? HttpResponse.json([...purchases, ...sales])
    }),
    http.get('/api/sales/:id', ({ params }) => {
      const id = String(params.id)
      saleIds.push(id)
      return overrides?.sale?.(id) ?? HttpResponse.json(saleDetail)
    }),
  )
  return { operationQueries, saleIds }
}

async function openJournal() {
  const user = userEvent.setup()
  renderApp()
  await user.click(await screen.findByRole('link', { name: 'Операции' }))
  return user
}

it('loads the journal for the shared period and shows purchases and sales with distinct keys', async () => {
  const { operationQueries } = useApi()
  await openJournal()

  expect(await screen.findByRole('heading', { name: 'Журнал' })).toBeTruthy()
  await waitFor(() =>
    expect(operationQueries).toEqual(['?date_from=2026-12-01&date_to=2026-12-07']),
  )

  const table = await screen.findByRole('table')
  const rows = within(table).getAllByRole('row')
  expect(rows).toHaveLength(5)
  expect(rows[1].textContent).toContain('03.12.2026')
  expect(rows[1].textContent).toContain('Поступление')
  expect(rows[1].textContent).toContain('Товар А')
  expect(rows[1].textContent).toContain('3 шт.')
  expect(rows[1].textContent).toContain('1 000 ₽')
  expect(rows[2].textContent).toContain('04.12.2026')
  expect(rows[2].textContent).toContain('Товар Б')
  expect(rows[3].textContent).toContain('05.12.2026')
  expect(rows[3].textContent).toContain('Продажа')
  expect(rows[3].textContent).toContain('Товар А')
  expect(rows[3].textContent).toContain('2 шт.')
  expect(rows[3].textContent).toContain('1 500 ₽')
  expect(rows[3].textContent).toContain('Ozon')
  expect(rows[4].textContent).toContain('WB')

  fireEvent.change(screen.getByLabelText('Начало периода'), {
    target: { value: '2026-12-03' },
  })
  await waitFor(() => expect(operationQueries).toHaveLength(2))
  expect(operationQueries[1]).toBe('?date_from=2026-12-03&date_to=2026-12-07')
})

it('shows journal loading, empty and retryable error states', async () => {
  let operationsCalls = 0
  useApi({
    operations: async () => {
      operationsCalls += 1
      if (operationsCalls === 1) return HttpResponse.error()
      if (operationsCalls === 2) return HttpResponse.json([])
      return HttpResponse.json([...purchases, ...sales])
    },
  })
  const user = userEvent.setup()
  renderApp()
  await user.click(await screen.findByRole('link', { name: 'Операции' }))

  expect(await screen.findByText('Не удалось загрузить журнал')).toBeTruthy()
  expect(screen.getByRole('alert')).toBeTruthy()
  const retry = screen.getByRole('button', { name: 'Повторить' })
  retry.focus()
  await user.keyboard('{Enter}')

  expect(await screen.findByText('За этот период операций нет')).toBeTruthy()
  expect(screen.queryByRole('table')).toBeNull()
})

it('shows a loading status for the journal', async () => {
  useApi({
    operations: async () => {
      await delay(20)
      return HttpResponse.json([])
    },
  })
  const user = userEvent.setup()
  renderApp()
  await user.click(await screen.findByRole('link', { name: 'Операции' }))

  expect(screen.getByRole('status').textContent).toContain('Загрузка журнала')
  expect(await screen.findByText('За этот период операций нет')).toBeTruthy()
})

it('opens the shared sale panel with FIFO batches, expenses, profit and margin', async () => {
  const { saleIds } = useApi()
  const user = await openJournal()

  const table = await screen.findByRole('table')
  const saleRow = within(table).getByText('05.12.2026').closest('tr') as HTMLElement
  await user.click(within(saleRow).getByRole('button', { name: /Продажа · детали/ }))

  const panel = await screen.findByRole('dialog')
  expect(within(panel).getByText('Продажа · Ozon · 05.12.2026')).toBeTruthy()
  expect(await within(panel).findByText('Товар А')).toBeTruthy()
  expect(within(panel).getByText('2 × 1 500 ₽')).toBeTruthy()
  expect(within(panel).getByText('Выручка')).toBeTruthy()
  expect(within(panel).getAllByText('3 000 ₽').length).toBeGreaterThanOrEqual(1)
  expect(within(panel).getByText('Себестоимость FIFO')).toBeTruthy()
  expect(within(panel).getByText('−1 800 ₽')).toBeTruthy()
  expect(within(panel).getByText('01.12.2026')).toBeTruthy()
  expect(within(panel).getByText('1 × 800 ₽')).toBeTruthy()
  expect(within(panel).getAllByText('800 ₽').length).toBeGreaterThanOrEqual(1)
  expect(within(panel).getByText('03.12.2026')).toBeTruthy()
  expect(within(panel).getByText('1 × 1 000 ₽')).toBeTruthy()
  expect(within(panel).getByText('Комиссия')).toBeTruthy()
  expect(within(panel).getByText('−300 ₽')).toBeTruthy()
  expect(within(panel).getByText('Логистика')).toBeTruthy()
  expect(within(panel).getByText('−100 ₽')).toBeTruthy()
  expect(within(panel).getByText('Реклама')).toBeTruthy()
  expect(within(panel).getByText('−150 ₽')).toBeTruthy()
  expect(within(panel).getByText('Прибыль')).toBeTruthy()
  expect(within(panel).getByText('650 ₽')).toBeTruthy()
  expect(within(panel).getByText('Маржа')).toBeTruthy()
  expect(within(panel).getByText('21,67%')).toBeTruthy()
  expect(saleIds).toEqual(['1'])
})

it('closes the sale panel on Escape and restores focus to the sale row control', async () => {
  useApi()
  const user = await openJournal()

  const table = await screen.findByRole('table')
  const saleRow = within(table).getByText('05.12.2026').closest('tr') as HTMLElement
  const trigger = within(saleRow).getByRole('button', { name: /Продажа · детали/ })
  trigger.focus()
  await user.keyboard('{Enter}')

  const panel = await screen.findByRole('dialog')
  await within(panel).findByText('Товар А')

  await user.keyboard('{Escape}')

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(document.activeElement).toBe(trigger)
  expect((screen.getByLabelText('Начало периода') as HTMLInputElement).value).toBe('2026-12-01')
  expect((screen.getByLabelText('Конец периода') as HTMLInputElement).value).toBe('2026-12-07')
  expect(within(table).getAllByRole('row')).toHaveLength(5)
})

it('retries a failed sale detail request', async () => {
  let calls = 0
  useApi({
    sale: () => {
      calls += 1
      return calls === 1 ? HttpResponse.error() : HttpResponse.json(saleDetail)
    },
  })
  const user = await openJournal()

  const table = await screen.findByRole('table')
  const saleRow = within(table).getByText('05.12.2026').closest('tr') as HTMLElement
  await user.click(within(saleRow).getByRole('button', { name: /Продажа · детали/ }))

  const panel = await screen.findByRole('dialog')
  expect(await within(panel).findByText('Не удалось загрузить расчёт продажи')).toBeTruthy()
  await user.click(within(panel).getByRole('button', { name: 'Повторить' }))
  expect(await within(panel).findByText('650 ₽')).toBeTruthy()
})

it('filters to a single day, opens a sale from its row and shows the batch from 03.12', async () => {
  useApi({
    operations: ({ url }) => {
      const parsed = new URL(url)
      if (
        parsed.searchParams.get('date_from') === '2026-12-06' &&
        parsed.searchParams.get('date_to') === '2026-12-06'
      ) {
        return HttpResponse.json([sales[1]])
      }
      return HttpResponse.json([...purchases, ...sales])
    },
    sale: () =>
      HttpResponse.json({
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
          {
            batch_id: 2,
            date: '2026-12-03',
            quantity: 1,
            unit_cost: 100000,
            value: 100000,
          },
        ],
      }),
  })
  const user = await openJournal()
  await screen.findByRole('table')

  fireEvent.change(screen.getByLabelText('Начало периода'), {
    target: { value: '2026-12-06' },
  })
  fireEvent.change(screen.getByLabelText('Конец периода'), {
    target: { value: '2026-12-06' },
  })

  await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(2))
  const table = screen.getByRole('table')
  const saleRow = within(table).getAllByRole('row')[1]
  expect(saleRow.textContent).toContain('06.12.2026')
  expect(saleRow.textContent).toContain('WB')
  expect(saleRow.textContent).toContain('1 шт.')
  expect(saleRow.textContent).toContain('1 500 ₽')

  await user.click(within(saleRow).getByText('Товар А'))

  const panel = await screen.findByRole('dialog')
  expect(panel.className).toContain('w-full')
  expect(panel.className).not.toContain('w-3/4')
  expect(await within(panel).findByText('Продажа · WB · 06.12.2026')).toBeTruthy()
  expect(within(panel).getByText('03.12.2026')).toBeTruthy()
  expect(within(panel).getByText('1 × 1 000 ₽')).toBeTruthy()
  expect(within(panel).getByText('200 ₽')).toBeTruthy()
  expect(within(panel).getByText('13,33%')).toBeTruthy()
})
