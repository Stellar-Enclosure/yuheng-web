import { defineConfig } from '@playwright/test'
import { browserOrigin, fixtureServer, publicOAuthFixture } from './e2e/support/public-oauth'

export default defineConfig({
  testDir: './e2e',
  outputDir: '.generated/playwright-results',
  testIgnore: '**/e2e/integration/**',
  use: { baseURL: browserOrigin, serviceWorkers: 'block' },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 4173 --strictPort',
    url: fixtureServer,
    env: {VITE_BASE_PATH: '/', VITE_PERMISSION_NAMESPACE: 'default', VITE_PERMISSION_ENVIRONMENT: 'test',
      VITE_YUHENG_OAUTH_CONFIG: JSON.stringify(publicOAuthFixture)},
    reuseExistingServer: false,
  },
})
