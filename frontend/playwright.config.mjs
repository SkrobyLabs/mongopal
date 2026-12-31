import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4273'
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.mjs',
  fullyParallel: true,
  workers: 3,
  forbidOnly: !!process.env.CI,
  outputDir: './test-results/browser',
  reporter: 'list',
  timeout: 30000,
  webServer: {
    command: 'npm run ui:preview',
    url: baseURL,
    reuseExistingServer: false,
  },
  use: {
    baseURL,
    locale: 'en-US',
    timezoneId: 'UTC',
    reducedMotion: 'reduce',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium', viewport: { width: 1280, height: 800 } } },
    { name: 'webkit', use: { browserName: 'webkit', viewport: { width: 1024, height: 700 } } },
  ],
})
