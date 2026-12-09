import { defineConfig } from '@playwright/test'
const port=Number((globalThis as {process?:{env:Record<string,string|undefined>}}).process?.env.RETAIL_TEST_PORT??4173)
const baseURL=`http://127.0.0.1:${port}`
export default defineConfig({ testDir: './tests/browser', use: { baseURL, browserName: 'chromium' }, webServer: { command: `npx vite preview --outDir dist/spa --host 127.0.0.1 --port ${port}`, url: baseURL, timeout: 120000, reuseExistingServer: false } })
