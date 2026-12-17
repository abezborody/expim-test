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

const baselineSummary = {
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

const modifiedSummary = { ...baselineSummary, profit: 211000 }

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
]

function renderApp(hash = '/') {
  window.history.replaceState(null, '', hash)
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  )
}

async function openResetDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Сбросить демо' }))
  return screen.findByRole('dialog')
}

it('warns about deleting added operations and cancel or Escape sends no reset request', async () => {
  let resetCalls = 0
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/analytics/summary', () => HttpResponse.json(modifiedSummary)),
    http.get('/api/analytics/breakdown', () => HttpResponse.json(breakdown)),
    http.post('/api/demo/reset', () => {
      resetCalls += 1
      return new HttpResponse(null, { status: 204 })
    }),
  )
  const user = userEvent.setup()
  renderApp()
  await screen.findByRole('region', { name: 'Показатели за период' })
  fireEvent.change(screen.getByLabelText('Конец периода'), {
    target: { value: '2026-12-05' },
  })
  const updated = await screen.findByRole('region', { name: 'Показатели за период' })
  await within(updated).findByText('2 110 ₽')

  let dialog = await openResetDialog(user)
  expect(within(dialog).getByText('Сбросить демоданные?')).toBeTruthy()
  expect(
    within(dialog).getByText(/добавленные операции будут удалены/),
  ).toBeTruthy()

  await user.click(within(dialog).getByRole('button', { name: 'Отмена' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(resetCalls).toBe(0)
  expect(screen.getByLabelText('Конец периода')).toHaveProperty('value', '2026-12-05')

  dialog = await openResetDialog(user)
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(resetCalls).toBe(0)
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Сбросить демо' }))
  expect(screen.getByLabelText('Конец периода')).toHaveProperty('value', '2026-12-05')
})

it('clears stale data and restores the default period only after a successful 204', async () => {
  let reset = false
  let resetCalls = 0
  const summaryQueries: string[] = []
  let releaseReset = () => {}
  const resetGate = new Promise<void>((resolve) => {
    releaseReset = resolve
  })
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/analytics/summary', async ({ request }) => {
      summaryQueries.push(new URL(request.url).search)
      if (reset) {
        await resetGate
        return HttpResponse.json(baselineSummary)
      }
      return HttpResponse.json(modifiedSummary)
    }),
    http.get('/api/analytics/breakdown', () => HttpResponse.json(breakdown)),
    http.post('/api/demo/reset', () => {
      resetCalls += 1
      reset = true
      return new HttpResponse(null, { status: 204 })
    }),
  )
  const user = userEvent.setup()
  renderApp()
  const summaryRegion = await screen.findByRole('region', { name: 'Показатели за период' })
  await within(summaryRegion).findByText('2 110 ₽')

  fireEvent.change(screen.getByLabelText('Начало периода'), {
    target: { value: '2026-12-03' },
  })
  await waitFor(() =>
    expect(summaryQueries.at(-1)).toBe(
      '?date_from=2026-12-03&date_to=2026-12-07',
    ),
  )
  fireEvent.change(screen.getByLabelText('Конец периода'), {
    target: { value: '2026-12-06' },
  })
  await waitFor(() =>
    expect(summaryQueries.at(-1)).toBe(
      '?date_from=2026-12-03&date_to=2026-12-06',
    ),
  )
  const updated = await screen.findByRole('region', { name: 'Показатели за период' })
  await within(updated).findByText('2 110 ₽')
  const countBeforeReset = summaryQueries.length

  const dialog = await openResetDialog(user)
  await user.click(within(dialog).getByRole('button', { name: 'Сбросить' }))

  await waitFor(() => expect(resetCalls).toBe(1))
  expect(await screen.findByRole('status')).toBeTruthy()
  expect(screen.getByRole('status').textContent).toContain('Загрузка обзора')
  expect(screen.queryByText('2 110 ₽')).toBeNull()
  expect(screen.getByLabelText('Начало периода')).toHaveProperty('value', '2026-12-01')
  expect(screen.getByLabelText('Конец периода')).toHaveProperty('value', '2026-12-07')

  releaseReset()
  const resetRegion = await screen.findByRole('region', { name: 'Показатели за период' })
  expect(await within(resetRegion).findByText('1 610 ₽')).toBeTruthy()
  expect(screen.queryByText('2 110 ₽')).toBeNull()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(summaryQueries.slice(countBeforeReset)).toEqual([
    '?date_from=2026-12-01&date_to=2026-12-07',
  ])
})

it('keeps the current period and data after a failed reset and succeeds on retry', async () => {
  let resetCalls = 0
  let reset = false
  let summaryCalls = 0
  const summaryQueries: string[] = []
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/analytics/summary', ({ request }) => {
      summaryCalls += 1
      summaryQueries.push(new URL(request.url).search)
      return HttpResponse.json(reset ? baselineSummary : modifiedSummary)
    }),
    http.get('/api/analytics/breakdown', () => HttpResponse.json(breakdown)),
    http.post('/api/demo/reset', () => {
      resetCalls += 1
      if (resetCalls === 1) {
        return HttpResponse.json({ detail: 'boom' }, { status: 500 })
      }
      reset = true
      return new HttpResponse(null, { status: 204 })
    }),
  )
  const user = userEvent.setup()
  renderApp()
  const summaryRegion = await screen.findByRole('region', { name: 'Показатели за период' })
  await within(summaryRegion).findByText('2 110 ₽')

  fireEvent.change(screen.getByLabelText('Конец периода'), {
    target: { value: '2026-12-05' },
  })
  const updated = await screen.findByRole('region', { name: 'Показатели за период' })
  await within(updated).findByText('2 110 ₽')
  const callsBefore = summaryCalls

  const dialog = await openResetDialog(user)
  await user.click(within(dialog).getByRole('button', { name: 'Сбросить' }))

  expect(await within(dialog).findByRole('alert')).toBeTruthy()
  expect(screen.getByRole('dialog')).toBeTruthy()
  expect(screen.getByLabelText('Конец периода')).toHaveProperty('value', '2026-12-05')
  expect(within(updated).getByText('2 110 ₽')).toBeTruthy()
  expect(summaryCalls).toBe(callsBefore)
  expect(summaryQueries.at(-1)).toBe('?date_from=2026-12-01&date_to=2026-12-05')

  await user.click(within(dialog).getByRole('button', { name: 'Сбросить' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  const finalRegion = await screen.findByRole('region', { name: 'Показатели за период' })
  expect(await within(finalRegion).findByText('1 610 ₽')).toBeTruthy()
  expect(screen.getByLabelText('Конец периода')).toHaveProperty('value', '2026-12-07')
  expect(resetCalls).toBe(2)
})

it('fails reset immediately offline without automatic replay and retries manually', async () => {
  let resetCalls = 0
  let reset = false
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/analytics/summary', () =>
      HttpResponse.json(reset ? baselineSummary : modifiedSummary),
    ),
    http.get('/api/analytics/breakdown', () => HttpResponse.json(breakdown)),
    http.post('/api/demo/reset', () => {
      resetCalls += 1
      if (resetCalls === 1) return HttpResponse.error()
      reset = true
      return new HttpResponse(null, { status: 204 })
    }),
  )
  const user = userEvent.setup()
  renderApp()
  const summaryRegion = await screen.findByRole('region', { name: 'Показатели за период' })
  await within(summaryRegion).findByText('2 110 ₽')

  let dialog = await openResetDialog(user)
  onlineManager.setOnline(false)
  await user.click(within(dialog).getByRole('button', { name: 'Сбросить' }))

  expect(await within(dialog).findByRole('alert')).toBeTruthy()
  expect(resetCalls).toBe(1)
  expect(screen.getByRole('dialog')).toBeTruthy()
  expect(within(summaryRegion).getByText('2 110 ₽')).toBeTruthy()

  onlineManager.setOnline(true)
  expect(resetCalls).toBe(1)
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(resetCalls).toBe(1)

  dialog = await openResetDialog(user)
  await user.click(within(dialog).getByRole('button', { name: 'Сбросить' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  const finalRegion = await screen.findByRole('region', { name: 'Показатели за период' })
  expect(await within(finalRegion).findByText('1 610 ₽')).toBeTruthy()
  expect(resetCalls).toBe(2)
})
