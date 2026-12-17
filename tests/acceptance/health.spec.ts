import { expect, test } from 'playwright/test'

test('connects through the Vite proxy without horizontal overflow', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('status')).toHaveText('API подключён')
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  expect(overflow).toBe(false)
})

test('retries a failed request from the keyboard against FastAPI', async ({ page }) => {
  const health = '**/api/health'
  await page.route(health, route => route.abort())
  await page.goto('/')
  const status = page.getByRole('status')
  await expect(status).toHaveText('Не удалось подключиться к API')
  await page.unroute(health)
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Проверить снова' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(status).toHaveText('API подключён')
})
