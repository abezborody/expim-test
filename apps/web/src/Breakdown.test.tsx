import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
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
    sale_ids: [1, 3],
  },
  {
    key: 'wb',
    name: 'WB',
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

const sortGroups = [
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
      margin_percent: '9.00',
    },
    sale_ids: [1],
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
    sale_ids: [2],
  },
  {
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
    sale_ids: [3],
  },
]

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

function bodyRowNames() {
  const table = screen.getByRole('table')
  return within(table)
    .getAllByRole('row')
    .slice(1, -1)
    .map((row) => row.textContent)
}

beforeEach(() => {
  window.history.replaceState(null, '', '/')
})

it('requests the product breakdown with period and grouping, and renders chart, rows, and summary total', async () => {
  const breakdownQueries: string[] = []
  server.use(
    http.get('/api/analytics/summary', () => HttpResponse.json(summary)),
    http.get('/api/analytics/breakdown', ({ request }) => {
      breakdownQueries.push(new URL(request.url).search)
      return HttpResponse.json(productGroups)
    }),
  )

  renderApp()

  const chart = await screen.findByRole('region', { name: 'Аналитика за период' })
  await waitFor(() =>
    expect(within(chart).getAllByText('850 ₽').length).toBeGreaterThan(0),
  )
  expect(within(chart).getByText('Товар А')).toBeTruthy()
  expect(within(chart).getAllByText('440 ₽').length).toBeGreaterThan(0)
  expect(within(chart).getByText('Товар Б')).toBeTruthy()
  expect(within(chart).getByRole('radio', { name: 'Расходы' }).getAttribute('aria-checked')).toBe('true')
  expect(within(chart).getByText(/Лидер по расходам:/).textContent).toContain('Товар А')
  expect(within(chart).getAllByRole('listitem')).toHaveLength(2)
  expect(within(chart).getAllByRole('listitem')[0].textContent).toContain('Товар А')
  expect(within(chart).getAllByRole('listitem')[0].textContent).toContain('850 ₽')
  expect(within(chart).getAllByRole('listitem')[1].textContent).toContain('Товар Б')
  expect(within(chart).getAllByRole('listitem')[1].textContent).toContain('440 ₽')
  expect(within(chart).getByText('1 290 ₽')).toBeTruthy()

  const categoryCard = screen.getByRole('region', { name: 'Расходы по категориям' })
  expect(within(categoryCard).getAllByRole('listitem')).toHaveLength(2)
  expect(within(categoryCard).getAllByRole('listitem')[0].textContent).toContain('Товар А')
  expect(within(categoryCard).getAllByRole('listitem')[0].textContent).toContain('850 ₽')
  expect(within(categoryCard).getAllByRole('listitem')[0].textContent).toContain('450 ₽')
  expect(within(categoryCard).getAllByRole('listitem')[0].textContent).toContain('150 ₽')
  expect(within(categoryCard).getAllByRole('listitem')[0].textContent).toContain('250 ₽')
  expect(within(categoryCard).getAllByRole('listitem')[1].textContent).toContain('Товар Б')
  expect(within(categoryCard).getAllByRole('listitem')[1].textContent).toContain('440 ₽')
  expect(within(categoryCard).getByText('690 ₽')).toBeTruthy()
  expect(within(categoryCard).getByText('270 ₽')).toBeTruthy()
  expect(within(categoryCard).getByText('330 ₽')).toBeTruthy()
  expect(within(categoryCard).getByText('1 290 ₽')).toBeTruthy()
  expect(within(categoryCard).getByText('Себестоимость FIFO')).toBeTruthy()
  expect(within(categoryCard).getByText('4 000 ₽')).toBeTruthy()

  const rows = bodyRowNames()
  expect(rows).toHaveLength(2)
  expect(rows[0]).toContain('Товар А')
  expect(rows[0]).toContain('4 500 ₽')
  expect(rows[0]).toContain('2 800 ₽')
  expect(rows[0]).toContain('850 ₽')
  expect(rows[0]).toContain('18,89%')
  expect(rows[1]).toContain('Товар Б')
  expect(rows[1]).toContain('31,67%')

  const table = screen.getByRole('table')
  const allRows = within(table).getAllByRole('row')
  const total = allRows[allRows.length - 1]
  expect(total.textContent).toContain('Итого')
  expect(total.textContent).toContain('6 900 ₽')
  expect(total.textContent).toContain('4 000 ₽')
  expect(total.textContent).toContain('1 290 ₽')
  expect(total.textContent).toContain('1 610 ₽')
  expect(total.textContent).toContain('23,33%')

  const profitHeader = screen
    .getByRole('button', { name: 'Сортировать по прибыли' })
    .closest('th')
  const expensesHeader = screen
    .getByRole('button', { name: 'Сортировать по расходам' })
    .closest('th')
  const marginHeader = screen
    .getByRole('button', { name: 'Сортировать по марже' })
    .closest('th')
  expect(profitHeader?.getAttribute('aria-sort')).toBe('descending')
  expect(expensesHeader?.getAttribute('aria-sort')).toBe('none')
  expect(marginHeader?.getAttribute('aria-sort')).toBe('none')
  expect(breakdownQueries).toEqual([
    '?date_from=2026-12-01&date_to=2026-12-07&group_by=product',
  ])
})

it('switches grouping for chart and table and includes period and grouping in request keys', async () => {
  const user = userEvent.setup()
  const breakdownQueries: string[] = []
  server.use(
    http.get('/api/analytics/summary', () => HttpResponse.json(summary)),
    http.get('/api/analytics/breakdown', ({ request }) => {
      const url = new URL(request.url)
      breakdownQueries.push(url.search)
      return HttpResponse.json(
        url.searchParams.get('group_by') === 'marketplace'
          ? marketplaceGroups
          : productGroups,
      )
    }),
  )

  renderApp()
  await screen.findAllByText('Товар А')

  expect(screen.getByRole('radio', { name: 'Товары' }).getAttribute('aria-checked')).toBe('true')
  const marketplaceToggle = screen.getByRole('radio', { name: 'Маркетплейсы' })
  await user.click(marketplaceToggle)

  expect(marketplaceToggle.getAttribute('aria-checked')).toBe('true')
  expect((await screen.findAllByText('Ozon')).length).toBeGreaterThan(0)
  const chart = await screen.findByRole('region', { name: 'Аналитика за период' })
  await waitFor(() =>
    expect(within(chart).getAllByText('990 ₽').length).toBeGreaterThan(0),
  )
  expect(within(chart).getAllByText('300 ₽').length).toBeGreaterThan(0)
  expect(within(chart).getAllByRole('listitem')[0].textContent).toContain('Ozon')
  expect(within(chart).getAllByRole('listitem')[0].textContent).toContain('990 ₽')
  expect(within(chart).getAllByRole('listitem')[1].textContent).toContain('WB')
  expect(within(chart).getAllByRole('listitem')[1].textContent).toContain('300 ₽')
  expect(within(chart).getByText(/Лидер по расходам:/).textContent).toContain('Ozon')

  const rows = bodyRowNames()
  expect(rows).toHaveLength(2)
  expect(rows[0]).toContain('Ozon')
  expect(rows[0]).toContain('26,11%')
  expect(rows[1]).toContain('WB')
  expect(rows[1]).toContain('13,33%')

  fireEvent.change(screen.getByLabelText('Начало периода'), {
    target: { value: '2026-12-02' },
  })

  await waitFor(() =>
    expect(breakdownQueries).toContain(
      '?date_from=2026-12-02&date_to=2026-12-07&group_by=marketplace',
    ),
  )
  expect(marketplaceToggle.getAttribute('aria-checked')).toBe('true')
  expect(
    screen.getByRole('radio', { name: 'Товары' }).getAttribute('aria-checked'),
  ).toBe('false')
  const categoryCard = screen.getByRole('region', { name: 'Расходы по категориям' })
  expect(within(categoryCard).getAllByRole('listitem')[0].textContent).toContain('Ozon')
  expect(within(categoryCard).getAllByRole('listitem')[0].textContent).toContain('540 ₽')
  expect(within(categoryCard).getAllByRole('listitem')[0].textContent).toContain('220 ₽')
  expect(within(categoryCard).getAllByRole('listitem')[0].textContent).toContain('230 ₽')
  expect(within(categoryCard).getAllByRole('listitem')[1].textContent).toContain('WB')
  expect(within(categoryCard).getAllByRole('listitem')[1].textContent).toContain('300 ₽')
})

it('sorts profit, expenses and margin numerically in both directions and always keeps undefined margin last', async () => {
  const user = userEvent.setup()
  server.use(
    http.get('/api/analytics/summary', () => HttpResponse.json(summary)),
    http.get('/api/analytics/breakdown', () => HttpResponse.json(sortGroups)),
  )

  renderApp()
  await screen.findAllByText('Товар А')

  const chart = screen.getByRole('region', { name: 'Аналитика за период' })
  await user.click(within(chart).getByRole('radio', { name: 'Прибыль' }))
  await waitFor(() =>
    expect(within(chart).getAllByText('−100 ₽').length).toBeGreaterThan(0),
  )
  expect(within(chart).getAllByRole('listitem').map((row) => row.textContent)).toEqual([
    expect.stringContaining('Товар А'),
    expect.stringContaining('Товар Б'),
    expect.stringContaining('Товар В'),
  ])
  expect(within(chart).getAllByRole('listitem')[2].textContent).toContain('−100 ₽')
  const zeroAxis = chart.querySelector('[data-zero-axis="true"]') as HTMLElement
  expect(zeroAxis).toBeTruthy()
  expect(Number.parseFloat(zeroAxis.style.left)).toBeGreaterThan(0)
  const negativeBar = chart.querySelector('[data-bar-sign="negative"]') as HTMLElement
  expect(negativeBar).toBeTruthy()

  await user.click(within(chart).getByRole('radio', { name: 'Маржа' }))
  expect(within(chart).getAllByRole('listitem').map((row) => row.textContent)).toEqual([
    expect.stringContaining('Товар Б'),
    expect.stringContaining('Товар А'),
    expect.stringContaining('Товар В'),
  ])
  expect(within(chart).getAllByRole('listitem')[2].textContent).toContain('—')
  expect(within(chart).getByText(/Лидер по расходам:/).textContent).toContain('Товар А')
  await user.click(within(chart).getByRole('radio', { name: 'Выручка' }))
  expect(within(chart).getAllByRole('listitem')[0].textContent).toContain('Товар А')
  expect(within(chart).getByText(/Лидер по расходам:/).textContent).toContain('Товар А')

  expect(bodyRowNames().map((row) => row?.slice(0, 7))).toEqual([
    'Товар А',
    'Товар Б',
    'Товар В',
  ])
  expect(screen.getByText('Сортировка: прибыль, по убыванию')).toBeTruthy()

  const profitButton = screen.getByRole('button', { name: 'Сортировать по прибыли' })
  await user.click(profitButton)
  expect(profitButton.closest('th')?.getAttribute('aria-sort')).toBe('ascending')
  expect(bodyRowNames().map((row) => row?.slice(0, 7))).toEqual([
    'Товар В',
    'Товар Б',
    'Товар А',
  ])

  const expensesButton = screen.getByRole('button', {
    name: 'Сортировать по расходам',
  })
  await user.click(expensesButton)
  expect(expensesButton.closest('th')?.getAttribute('aria-sort')).toBe('descending')
  expect(profitButton.closest('th')?.getAttribute('aria-sort')).toBe('none')
  expect(bodyRowNames().map((row) => row?.slice(0, 7))).toEqual([
    'Товар А',
    'Товар Б',
    'Товар В',
  ])

  await user.click(expensesButton)
  expect(expensesButton.closest('th')?.getAttribute('aria-sort')).toBe('ascending')
  expect(bodyRowNames().map((row) => row?.slice(0, 7))).toEqual([
    'Товар В',
    'Товар Б',
    'Товар А',
  ])

  const marginButton = screen.getByRole('button', { name: 'Сортировать по марже' })
  await user.click(marginButton)
  expect(marginButton.closest('th')?.getAttribute('aria-sort')).toBe('descending')
  expect(screen.getByText('Сортировка: маржа, по убыванию')).toBeTruthy()
  expect(bodyRowNames().map((row) => row?.slice(0, 7))).toEqual([
    'Товар Б',
    'Товар А',
    'Товар В',
  ])

  await user.click(marginButton)
  expect(marginButton.closest('th')?.getAttribute('aria-sort')).toBe('ascending')
  expect(screen.getByText('Сортировка: маржа, по возрастанию')).toBeTruthy()
  expect(bodyRowNames().map((row) => row?.slice(0, 7))).toEqual([
    'Товар А',
    'Товар Б',
    'Товар В',
  ])

  const table = screen.getByRole('table')
  const allRows = within(table).getAllByRole('row')
  expect(allRows[allRows.length - 1].textContent).toContain('Итого')
  expect(allRows[allRows.length - 1].textContent).toContain('1 610 ₽')
})

it('keeps ties stable, places null margin last, shows zero groups and keeps the expense leader across metrics', async () => {
  const user = userEvent.setup()
  const groups = [
    {
      key: 1,
      name: 'Товар А',
      metrics: {
        sold_quantity: 1,
        revenue: 100000,
        cost: 0,
        expenses: { commission: 20000, logistics: 10000, advertising: 60000 },
        expense_total: 90000,
        profit: 10000,
        margin_percent: '10.00',
      },
      sale_ids: [1],
    },
    {
      key: 2,
      name: 'Товар Б',
      metrics: {
        sold_quantity: 1,
        revenue: 500000,
        cost: 0,
        expenses: { commission: 30000, logistics: 10000, advertising: 10000 },
        expense_total: 50000,
        profit: 200000,
        margin_percent: '40.00',
      },
      sale_ids: [2],
    },
    {
      key: 3,
      name: 'Товар В',
      metrics: {
        sold_quantity: 1,
        revenue: 200000,
        cost: 0,
        expenses: { commission: 30000, logistics: 10000, advertising: 10000 },
        expense_total: 50000,
        profit: 20000,
        margin_percent: '10.00',
      },
      sale_ids: [3],
    },
    {
      key: 4,
      name: 'Товар Г',
      metrics: {
        sold_quantity: 1,
        revenue: 0,
        cost: 0,
        expenses: { commission: 0, logistics: 0, advertising: 0 },
        expense_total: 0,
        profit: -10000,
        margin_percent: null,
      },
      sale_ids: [4],
    },
  ]
  server.use(
    http.get('/api/analytics/summary', () => HttpResponse.json(summary)),
    http.get('/api/analytics/breakdown', () => HttpResponse.json(groups)),
  )

  renderApp()
  const ranking = await screen.findByRole('region', { name: 'Аналитика за период' })

  expect(within(ranking).getAllByRole('listitem').map((row) => row.textContent)).toEqual([
    expect.stringContaining('Товар А'),
    expect.stringContaining('Товар Б'),
    expect.stringContaining('Товар В'),
    expect.stringContaining('Товар Г'),
  ])
  expect(within(ranking).getAllByRole('listitem')[0].textContent).toContain('900 ₽')
  expect(within(ranking).getAllByRole('listitem')[1].textContent).toContain('500 ₽')
  expect(within(ranking).getAllByRole('listitem')[2].textContent).toContain('500 ₽')
  expect(within(ranking).getAllByRole('listitem')[3].textContent).toContain('0 ₽')
  expect(within(ranking).getByText(/Лидер по расходам:/).textContent).toContain('Товар А')

  for (const [metric, expectedOrder] of [
    ['Выручка', ['Товар Б', 'Товар В', 'Товар А', 'Товар Г']],
    ['Прибыль', ['Товар Б', 'Товар В', 'Товар А', 'Товар Г']],
    ['Маржа', ['Товар Б', 'Товар А', 'Товар В', 'Товар Г']],
  ] as const) {
    await user.click(within(ranking).getByRole('radio', { name: metric }))
    const rows = within(ranking).getAllByRole('listitem')
    expect(rows.map((row) => row.textContent)).toEqual(
      expectedOrder.map((name) => expect.stringContaining(name)),
    )
    expect(within(ranking).getByText(/Лидер по расходам:/).textContent).toContain(
      'Товар А',
    )
    expect(within(ranking).getByText(/Лидер по расходам:/).textContent).toContain(
      '900 ₽',
    )
  }
  expect(within(ranking).getAllByRole('listitem')[3].textContent).toContain('—')
  expect(ranking.textContent).not.toContain('NaN')
  expect(ranking.textContent).not.toContain('Infinity')

  await user.click(within(ranking).getByRole('radio', { name: 'Прибыль' }))
  const zeroAxis = ranking.querySelector('[data-zero-axis="true"]') as HTMLElement
  expect(Number.parseFloat(zeroAxis.style.left)).toBeGreaterThan(0)
  expect(ranking.querySelector('[data-bar-sign="negative"]')).toBeTruthy()
})

it('switches the ranking metric from the keyboard', async () => {
  const user = userEvent.setup()
  server.use(
    http.get('/api/analytics/summary', () => HttpResponse.json(summary)),
    http.get('/api/analytics/breakdown', () => HttpResponse.json(productGroups)),
  )

  renderApp()
  const ranking = await screen.findByRole('region', { name: 'Аналитика за период' })
  const expenses = within(ranking).getByRole('radio', { name: 'Расходы' })
  expenses.focus()
  await user.keyboard('{ArrowRight}')
  const revenue = within(ranking).getByRole('radio', { name: 'Выручка' })
  expect(document.activeElement).toBe(revenue)
  await user.keyboard(' ')
  expect(revenue.getAttribute('aria-checked')).toBe('true')
  expect(within(ranking).getAllByRole('listitem')[0].textContent).toContain('4 500 ₽')
  expect(within(ranking).getAllByRole('listitem')[1].textContent).toContain('2 400 ₽')
})

it('shows an empty breakdown for a period without sales while keeping available stock visible', async () => {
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
  expect(screen.getByText('В товарах')).toBeTruthy()
  expect(screen.getByText('3 800 ₽')).toBeTruthy()
  const chart = screen.getByRole('region', { name: 'Аналитика за период' })
  expect(within(chart).getByText('Нет данных за период')).toBeTruthy()
  expect(chart.textContent).not.toContain('NaN')
  const categoryCard = screen.getByRole('region', { name: 'Расходы по категориям' })
  expect(within(categoryCard).getAllByText('0 ₽').length).toBeGreaterThanOrEqual(4)
  const table = screen.getByRole('table')
  expect(within(table).queryByText('Товар А')).toBeNull()
  const rows = within(table).getAllByRole('row')
  expect(rows).toHaveLength(2)
  expect(rows[1].textContent).toContain('Итого')
  expect(rows[1].textContent).toContain('—')
})

it('recovers from a breakdown read failure with keyboard retry without refetching summary', async () => {
  const user = userEvent.setup()
  let summaryCalls = 0
  let breakdownCalls = 0
  server.use(
    http.get('/api/analytics/summary', () => {
      summaryCalls += 1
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

  expect(await screen.findByText('Не удалось загрузить обзор')).toBeTruthy()
  expect(screen.getByRole('alert')).toBeTruthy()
  const retry = screen.getByRole('button', { name: 'Повторить' })
  retry.focus()
  await user.keyboard('{Enter}')

  expect((await screen.findAllByText('Товар А')).length).toBeGreaterThan(0)
  expect(summaryCalls).toBe(1)
  expect(breakdownCalls).toBe(2)
})

it('treats an invalid breakdown payload as an error that can be retried', async () => {
  const user = userEvent.setup()
  let calls = 0
  server.use(
    http.get('/api/analytics/summary', () => HttpResponse.json(summary)),
    http.get('/api/analytics/breakdown', () => {
      calls += 1
      return calls === 1
        ? HttpResponse.json([{ ...productGroups[0], key: true }])
        : HttpResponse.json(productGroups)
    }),
  )

  renderApp()

  expect(await screen.findByText('Не удалось загрузить обзор')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Повторить' }))
  expect((await screen.findAllByText('Товар А')).length).toBeGreaterThan(0)
})
