import { test, expect } from '@playwright/test'
import { setupPage } from './browser.mjs'
import { showScreen } from './drive.mjs'
import { screens } from './screens.mjs'

for (const screen of screens) {
  test(screen.group + ' / ' + screen.id, async ({ page, baseURL, browserName }) => {
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => {
      if (message.type() === 'error') errors.push(message.text())
    })
    await setupPage(page)
    await showScreen(page, baseURL, screen, browserName === 'webkit' ? 'light' : 'dark')
    expect(errors).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  })
}
