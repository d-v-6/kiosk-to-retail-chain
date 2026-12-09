import { defineConfig } from '@playwright/test'
export default defineConfig({ testDir: './tests/browser', use: { baseURL: 'http://127.0.0.1:4173', browserName: 'chromium' }, webServer: { command: 'npx vite preview --outDir dist/spa --host 127.0.0.1 --port 4173', url: 'http://127.0.0.1:4173', timeout: 120000, reuseExistingServer: false } })
