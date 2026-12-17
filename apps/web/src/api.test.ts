import { http, HttpResponse } from 'msw'
import { expect, it } from 'vitest'
import { ApiError, createPurchase, fetchSummary, resetDemo } from './lib/api'
import { server } from './test/setup'

it('keeps the 422 error body on write failures', async () => {
  const detail = [
    {
      loc: ['body', 'unit_cost'],
      msg: 'Cumulative purchase cost exceeds safe integer limit',
      type: 'safe_integer_limit',
    },
  ]
  server.use(
    http.post('/api/purchases', () =>
      HttpResponse.json({ detail }, { status: 422 }),
    ),
  )

  let caught: unknown
  try {
    await createPurchase({
      date: '2026-12-08',
      product_id: 1,
      quantity: 1,
      unit_cost: 100,
    })
  } catch (error) {
    caught = error
  }

  expect(caught).toBeInstanceOf(ApiError)
  expect(caught).toMatchObject({ status: 422, body: { detail } })
})

it('handles a 204 demo reset response without JSON parsing', async () => {
  server.use(
    http.post('/api/demo/reset', () => new HttpResponse(null, { status: 204 })),
  )

  await expect(resetDemo()).resolves.toBeUndefined()
})

it('builds summary queries from the shared period and query helper', async () => {
  const queries: string[] = []
  server.use(
    http.get('/api/analytics/summary', ({ request }) => {
      queries.push(new URL(request.url).search)
      return HttpResponse.json({
        sold_quantity: 0,
        revenue: 0,
        cost: 0,
        expense_total: 0,
        expenses: { commission: 0, logistics: 0, advertising: 0 },
        profit: 0,
        margin_percent: null,
        expense_percent: null,
        stock_quantity: 0,
        stock_value: 0,
      })
    }),
  )

  await fetchSummary(
    { from: '', to: '2026-12-07' },
    { signal: new AbortController().signal },
  )

  expect(queries).toEqual(['?date_to=2026-12-07'])
})
