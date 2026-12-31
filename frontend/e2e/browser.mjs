import { preview } from 'vite'
import { chromium, webkit } from 'playwright'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

export async function withBrowser(run, { engine = 'chromium', path, port = 4273 } = {}) {
  const server = await preview({
    configFile: false, root,
    build: { outDir: path || 'node_modules/.cache/ui' },
    preview: { host: '127.0.0.1', port, strictPort: true },
  })
  try {
    const browser = await ({ chromium, webkit })[engine].launch()
    try {
      await run(browser, 'http://127.0.0.1:' + port)
    } finally {
      await browser.close()
    }
  } finally {
    await server.close()
  }
}

export async function setupPage(page) {
  page.setDefaultTimeout(6000)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { value: 'MacIntel' })
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('mongopal-settings', JSON.stringify({ aiEnabled: true, queryLimit: 50 }))
      localStorage.setItem('mongopal_query_history', JSON.stringify([
        { query: 'db.orders.find({ status: "paid" })', collection: 'orders', timestamp: Date.now() - 900000 },
        { query: 'SELECT * FROM orders LIMIT 50', mode: 'sql', collection: 'orders', timestamp: Date.now() - 3600000 },
      ]))
      sessionStorage.setItem('seeded', 'yes')
    }
  })
}
