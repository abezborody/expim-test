import { defineConfig } from 'playwright/test'

const api = 'http://127.0.0.1:18000'
const web = 'http://127.0.0.1:15173'

export default defineConfig({
  testDir: './tests/acceptance',
  workers: 1,
  use: { baseURL: web, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 } } },
  ],
  webServer: [
    {
      command: 'uv run --directory apps/api python ../../tests/acceptance/serve_api.py',
      url: api + '/api/health',
      reuseExistingServer: false,
    },
    {
      command: 'npm run dev -w apps/web -- --host 127.0.0.1 --port 15173 --strictPort',
      env: { EXPIM_API_ORIGIN: api },
      url: web,
      reuseExistingServer: false,
    },
  ],
})
