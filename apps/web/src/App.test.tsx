import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { expect, it } from 'vitest'
import { App } from './App'
import { server } from './test/setup'

function renderApp() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })

  render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  )
  return screen.getByRole<HTMLButtonElement>('button', { name: 'Проверить снова' })
}

const health = '/api/health'
const success = http.get(health, () => HttpResponse.json({ status: 'ok' }))

it('disables retry while checking health and displays the response', async () => {
  server.use(success)
  const button = renderApp()
  expect(screen.getByRole('status').textContent).toContain('Проверяем подключение')
  expect(button.disabled).toBe(true)
  await screen.findByText('API подключён')
  expect(button.disabled).toBe(false)
})

it.each([
  ['HTTP failure', () => new HttpResponse(null, { status: 503 })],
  ['network failure', () => HttpResponse.error()],
  ['invalid payload', () => HttpResponse.json({ status: 'unknown' })],
] as const)('recovers from %s on keyboard retry', async (_, failure) => {
  const user = userEvent.setup()
  server.use(http.get(health, failure, { once: true }), success)
  const button = renderApp()
  await screen.findByText('Не удалось подключиться к API')
  await user.tab()
  expect(document.activeElement).toBe(button)
  await user.keyboard('{Enter}')
  await screen.findByText('API подключён')
})
