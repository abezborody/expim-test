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
  {
    product_id: 2,
    quantity: 3,
    value: 180000,
    average_unit_cost: 60000,
    batches: [
      { batch_id: 3, date: '2026-12-04', quantity: 3, unit_cost: 60000, value: 180000 },
    ],
  },
]

function renderApp() {
  window.history.replaceState(null, '', '/#inventory')
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })

  render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  )
}

it('loads catalog and closing inventory for the default period with only date_to', async () => {
  let productsCalls = 0
  const inventoryQueries: string[] = []
  server.use(
    http.get('/api/products', () => {
      productsCalls += 1
      return HttpResponse.json(products)
    }),
    http.get('/api/inventory', ({ request }) => {
      inventoryQueries.push(new URL(request.url).search)
      return HttpResponse.json(inventory)
    }),
  )

  renderApp()

  expect(await screen.findByRole('heading', { name: 'Остатки' })).toBeTruthy()
  expect(await screen.findByText('Товар А')).toBeTruthy()
  expect(screen.getByText('PRODUCT-A')).toBeTruthy()
  expect(screen.getByText('Товар Б')).toBeTruthy()
  expect((screen.getByLabelText('Начало периода') as HTMLInputElement).value).toBe('2026-12-01')
  expect((screen.getByLabelText('Конец периода') as HTMLInputElement).value).toBe('2026-12-07')
  expect(screen.getByText('на 07.12.2026')).toBeTruthy()

  const rows = screen.getAllByRole('row')
  expect(rows).toHaveLength(3)
  expect(rows[1].textContent).toContain('1 шт.')
  expect(rows[1].textContent).toContain('1 000')
  expect(rows[1].textContent).toContain('1 000')
  expect(rows[2].textContent).toContain('3 шт.')
  expect(rows[2].textContent).toContain('1 800')
  expect(rows[2].textContent).toContain('600')

  expect(productsCalls).toBe(1)
  expect(inventoryQueries).toEqual(['?date_to=2026-12-07'])
})

function useApiHandlers(overrides?: {
  inventory?: () => Response | Promise<Response>
}) {
  let productsCalls = 0
  const inventoryQueries: string[] = []
  server.use(
    http.get('/api/products', () => {
      productsCalls += 1
      return HttpResponse.json(products)
    }),
    http.get('/api/inventory', ({ request }) => {
      inventoryQueries.push(new URL(request.url).search)
      return overrides?.inventory?.() ?? HttpResponse.json(inventory)
    }),
  )
  return { inventoryQueries, getProductsCalls: () => productsCalls }
}

it('shows loading placeholders until the catalog and inventory arrive', async () => {
  server.use(
    http.get('/api/products', async () => {
      await delay(20)
      return HttpResponse.json(products)
    }),
    http.get('/api/inventory', async () => {
      await delay(20)
      return HttpResponse.json(inventory)
    }),
  )

  renderApp()

  expect(screen.getByRole('status').textContent).toContain('Загрузка остатков')
  expect(screen.getByRole('heading', { name: 'Остатки' })).toBeTruthy()
  expect(await screen.findByText('Товар А')).toBeTruthy()
})

it('expands remaining batches from the keyboard', async () => {
  const user = userEvent.setup()
  useApiHandlers()
  renderApp()

  const toggle = await screen.findByRole('button', { name: 'Партии товара Товар А' })
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(screen.queryByText('03.12.2026')).toBeNull()

  toggle.focus()
  await user.keyboard('{Enter}')

  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  const content = document.getElementById(toggle.getAttribute('aria-controls') ?? '')
  expect(content).toBeTruthy()
  const batches = within(content as HTMLElement)
  expect(batches.getByText('03.12.2026')).toBeTruthy()
  expect(batches.getByText('1 шт.')).toBeTruthy()
  expect(batches.getAllByText('1 000 ₽')).toHaveLength(2)

  await user.keyboard(' ')
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(screen.queryByText('03.12.2026')).toBeNull()
})

it('filters inventory only by date_to and ignores changes to the start date', async () => {
  const { inventoryQueries } = useApiHandlers()
  renderApp()
  await screen.findByText('Товар А')

  fireEvent.change(screen.getByLabelText('Начало периода'), {
    target: { value: '2026-12-03' },
  })
  expect(inventoryQueries).toEqual(['?date_to=2026-12-07'])
  expect(screen.getByText('на 07.12.2026')).toBeTruthy()

  fireEvent.change(screen.getByLabelText('Конец периода'), {
    target: { value: '2026-12-03' },
  })

  await waitFor(() => expect(inventoryQueries).toHaveLength(2))
  expect(inventoryQueries[1]).toBe('?date_to=2026-12-03')
  expect(await screen.findByText('на 03.12.2026')).toBeTruthy()
})

it('shows an empty warehouse state', async () => {
  useApiHandlers({ inventory: () => HttpResponse.json([]) })
  renderApp()

  expect(await screen.findByText('На складе нет товаров')).toBeTruthy()
  expect(screen.queryByRole('table')).toBeNull()
})

it('recovers from an inventory read failure with keyboard retry', async () => {
  const user = userEvent.setup()
  let calls = 0
  const { inventoryQueries } = useApiHandlers({
    inventory: () => {
      calls += 1
      return calls === 1
        ? HttpResponse.error()
        : HttpResponse.json(inventory)
    },
  })
  renderApp()

  expect(await screen.findByText('Не удалось загрузить остатки')).toBeTruthy()
  expect(screen.getByRole('alert')).toBeTruthy()
  const retry = screen.getByRole('button', { name: 'Повторить' })
  retry.focus()
  await user.keyboard('{Enter}')

  expect(await screen.findByText('Товар А')).toBeTruthy()
  expect(inventoryQueries).toHaveLength(2)
})

it('treats an invalid inventory payload as an error that can be retried', async () => {
  const user = userEvent.setup()
  let calls = 0
  useApiHandlers({
    inventory: () => {
      calls += 1
      return calls === 1
        ? HttpResponse.json([{ product_id: 1, quantity: 'one' }])
        : HttpResponse.json(inventory)
    },
  })
  renderApp()

  expect(await screen.findByText('Не удалось загрузить остатки')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Повторить' }))
  expect(await screen.findByText('Товар А')).toBeTruthy()
})

it('restores focus to the menu trigger when closing the mobile sidebar with Escape', async () => {
  const user = userEvent.setup()
  useApiHandlers()
  const originalWidth = window.innerWidth
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: 390,
  })

  try {
    renderApp()
    await screen.findByText('Товар А')

    const trigger = screen.getByRole('button', { name: 'Открыть меню' })
    trigger.focus()
    expect(document.activeElement).toBe(trigger)

    await user.keyboard('{Enter}')
    const sheet = await screen.findByRole('dialog')
    expect(sheet.getAttribute('data-mobile')).toBe('true')
    await waitFor(() =>
      expect(document.activeElement?.closest('[data-mobile="true"]')).toBeTruthy(),
    )

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.activeElement).toBe(trigger)
  } finally {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: originalWidth,
    })
  }
})

it('requests inventory without an upper bound and renders a snapshot label when date_to is cleared', async () => {
  const { inventoryQueries } = useApiHandlers()
  renderApp()
  await screen.findByText('Товар А')

  expect(screen.getByText('на 07.12.2026')).toBeTruthy()

  fireEvent.change(screen.getByLabelText('Конец периода'), {
    target: { value: '' },
  })

  await waitFor(() =>
    expect(inventoryQueries).toEqual(['?date_to=2026-12-07', '']),
  )
  expect(await screen.findByText('на последнюю операцию')).toBeTruthy()
  expect(screen.queryByText('На складе нет товаров')).toBeNull()
  expect(screen.getByText('Товар А')).toBeTruthy()
  expect(screen.getByText('Товар Б')).toBeTruthy()
})

it('closes the mobile navigation sheet after choosing a section', async () => {
  const user = userEvent.setup()
  const originalWidth = window.innerWidth
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: 390,
  })
  server.use(
    http.get('/api/products', () => HttpResponse.json(products)),
    http.get('/api/inventory', () => HttpResponse.json(inventory)),
    http.get('/api/analytics/summary', () =>
      HttpResponse.json({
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
      }),
    ),
    http.get('/api/analytics/breakdown', () => HttpResponse.json([])),
  )

  try {
    renderApp()
    await screen.findByText('Товар А')

    await user.click(screen.getByRole('button', { name: 'Открыть меню' }))
    const sheet = await screen.findByRole('dialog')
    await user.click(within(sheet).getByRole('link', { name: 'Обзор' }))

    expect(await screen.findByRole('heading', { name: 'Финансовый обзор' })).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  } finally {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: originalWidth,
    })
  }
})
