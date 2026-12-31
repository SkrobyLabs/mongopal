// Exercise the published folder over file:// so broken, remote or missing
// assets cannot be masked by a development server. No running app is needed.
import assert from 'node:assert/strict'
import { chromium, webkit, expect } from '@playwright/test'
import { screens } from './screens.mjs'

const standalone = process.argv.includes('--standalone')
const url = new URL(standalone ? '../../build/bin/MongoPal-review.html' : '../../docs/ui-review/index.html', import.meta.url).href
const variants = ['before', 'after', 'light', 'compact', 'atlas', 'orbit', 'slate', 'opal', 'carbon', 'willow', 'clay']

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch()
  try {
    // WebKit's offline flag also blocks local file:// navigation. Block the
    // network explicitly in both engines and reject any attempted remote load.
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, offline: engine === chromium })
    await page.route(/^https?:/i, route => route.abort())
    const failures = []
    page.on('pageerror', error => failures.push(error.message))
    page.on('requestfailed', req => failures.push(req.url()))
    page.on('request', req => {
      if (standalone && req.url() === url) return
      if (standalone || !req.url().startsWith('file://')) failures.push('Unexpected request ' + req.url().slice(0, 140))
    })
    await page.goto(url)
    assert.deepEqual(await page.evaluate(() => window.screenInventory), screens)
    if (standalone) {
      assert.equal(await page.evaluate(() => Object.keys(window.reviewImages).length), screens.length * variants.length)
    }
    await expect(page.locator('nav a')).toHaveCount(screens.length)
    await expect(page.locator('nav [aria-current]')).toHaveAttribute('href', '#table')
    await page.locator('#rationale').click()
    await expect(page.locator('#decision tr')).toHaveCount(8)
    await page.keyboard.press('Escape')
    await expect(page.locator('#reference option')).toHaveCount(8)
    await page.selectOption('#reference', 'willow')
    await expect(page.locator('#comparison img.willow')).toBeVisible()
    await page.locator('[data-mode=slider]').click()
    assert.ok(await page.locator('#comparison img.top').evaluate(image => {
      const path = 'assets/willow/table.webp'
      return image.getAttribute('src') === (window.reviewImages?.[path] || path)
    }))
    await page.getByRole('slider').focus()
    await page.keyboard.press('ArrowRight')
    await expect(page.getByRole('slider')).toHaveValue('51')
    await page.selectOption('#reference', 'before')
    await page.selectOption('#variant', 'light')
    await expect(page.locator('#comparison img.light')).toBeVisible()
    await page.selectOption('#variant', 'compact')
    await expect(page.locator('#comparison img.compact')).toBeVisible()
    await expect(page.locator('[data-mode=slider]')).toBeDisabled()
    await page.locator('[data-mode=solo]').click()
    await expect(page.locator('#comparison img')).toHaveCount(1)
    await page.locator('#comparison button').click()
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('#zoom-title')).toContainText('Atlas')
    await page.locator('#zoom img').click()
    await expect(page.locator('#zoom img')).toHaveClass('full')
    await expect(page.locator('#actual')).toHaveAttribute('aria-pressed', 'true')
    await page.locator('#actual').press('Enter')
    await expect(page.locator('#actual')).toHaveAttribute('aria-pressed', 'false')
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.locator('#open').click()
    await page.getByRole('searchbox').fill('absent-screen')
    await expect(page.getByText(/No matching screens/)).toBeVisible()
    await page.getByRole('searchbox').fill('dirty-close')
    await expect(page.locator('nav a')).toHaveCount(1)
    await page.keyboard.press('Enter')
    await expect(page.locator('h1')).toHaveText(screens.find(s => s.id === 'dirty-close').title)
    await expect(page.locator('#sidebar')).toBeHidden()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.selectOption('#variant', 'after')
    await page.locator('[data-mode=pair]').click()
    // Check each link against its exact images. Decode every WebP in batches
    // of one screen to keep memory bounded when using a real WebKit process.
    for (const screen of screens) {
      await page.evaluate(id => { location.hash = id }, screen.id)
      await expect(page.locator('h1')).toHaveText(screen.title)
      await expect(page.locator('nav [aria-current]')).toHaveAttribute('href', '#' + screen.id)
      await page.evaluate(async ({ id, variants, standalone }) => {
        const shown = [...document.querySelectorAll('#comparison img, .concepts img')]
        const expected = variants.filter(key => key !== 'light' && key !== 'compact')
        if (shown.length !== expected.length) throw new Error('Missing image for ' + id)
        await Promise.all(variants.map(async key => {
          const path = 'assets/' + key + '/' + id + '.webp'
          const source = standalone ? window.reviewImages[path] : path
          if (standalone && !source?.startsWith('data:image/webp;base64,')) throw new Error('Missing data for ' + path)
          const img = shown.find(img => img.getAttribute('src') === source)
          if (expected.includes(key) && !img?.alt) throw new Error('Missing or mislabeled ' + path)
          const check = img || new Image()
          if (!img) check.src = source
          await check.decode()
          const size = key === 'compact' ? [800, 600] : [1280, 800]
          if (check.naturalWidth !== size[0] || check.naturalHeight !== size[1]) throw new Error('Wrong size for ' + path)
        }))
      }, { id: screen.id, variants, standalone })
    }
    assert.deepEqual(failures, [])
    console.log(engine.name(), screens.length, 'screens,', screens.length * variants.length, 'offline images verified')
  } finally {
    await browser.close()
  }
}
