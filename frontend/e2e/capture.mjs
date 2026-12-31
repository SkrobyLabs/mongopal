import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { createRequire } from 'node:module'
import { setupPage, withBrowser } from './browser.mjs'
import { showScreen } from './drive.mjs'
import { screens } from './screens.mjs'

const { values, positionals } = parseArgs({
  options: {
    output: { type: 'string', default: 'test-results/screens' },
    path: { type: 'string' },
    theme: { type: 'string', default: 'dark' },
    width: { type: 'string', default: '1280' },
    height: { type: 'string', default: '800' },
    port: { type: 'string', default: '4273' },
    workers: { type: 'string', default: '2' },
    png: { type: 'boolean' },
    audit: { type: 'boolean' },
  },
  allowPositionals: true,
})
const dir = resolve(values.output)
if (!['dark', 'light'].includes(values.theme)) throw new Error('Expected --theme dark or light')
for (const option of ['width', 'height', 'workers', 'port']) {
  if (!Number.isSafeInteger(+values[option]) || +values[option] <= 0) throw new Error('Invalid --' + option)
}
for (const name of positionals) {
  if (!screens.some(s => s.id === name || s.group === name)) throw new Error('Unknown screen or group ' + name)
}
const queue = screens.filter(s => !positionals.length || positionals.includes(s.id) || positionals.includes(s.group))
if (!queue.length) throw new Error('No matching screen or group')
await mkdir(dir, { recursive: true })
const results = {}
const viewport = { width: Number(values.width), height: Number(values.height) }
await withBrowser(async (browser, url) => {
  async function worker() {
    for (let screen = queue.shift(); screen; screen = queue.shift()) {
      const page = await browser.newPage({ viewport, reducedMotion: 'reduce', locale: 'en-US', timezoneId: 'UTC' })
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      page.on('console', message => {
        if (message.type() === 'error') errors.push(message.text().slice(0, 280))
      })
      await setupPage(page)
      try {
        await showScreen(page, url, screen, values.theme)
      } catch (err) {
        errors.push(err.message.slice(0, 450))
      }
      const data = await page.evaluate(() => ({
        text: document.body.innerText.slice(0, 6500),
        calls: window.__mongoPalTest?.calls.map(c => c.method),
        overflow: document.documentElement.scrollWidth - innerWidth,
      }))
      if (data.overflow) errors.push('Horizontal page overflow: ' + data.overflow + 'px')
      if (values.png) {
        await page.screenshot({ path: join(dir, screen.id + '.png'), caret: 'hide', animations: 'disabled' })
      } else {
        const session = await page.context().newCDPSession(page)
        const shot = await session.send('Page.captureScreenshot', { format: 'webp', quality: 88 })
        await writeFile(join(dir, screen.id + '.webp'), Buffer.from(shot.data, 'base64'))
      }
      if (values.audit) {
        await page.addScriptTag({ path: createRequire(import.meta.url).resolve('axe-core/axe.min.js') })
        data.violations = await page.evaluate(async () => {
          const dialogs = Array.from(document.querySelectorAll('[aria-modal=true]')).filter(node => node.getClientRects().length)
          const { violations } = await window.axe.run(dialogs.at(-1) || document, {
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
            resultTypes: ['violations'],
          })
          return violations.map(({ id, impact, help, nodes }) => ({
            id, impact, help,
            nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
          }))
        })
        for (const rule of data.violations) errors.push(rule.id + ' (' + rule.nodes.length + ')')
      }
      results[screen.id] = { ...data, errors }
      console.log(screen.id, errors.length ? JSON.stringify(errors) : 'OK')
      await page.close()
    }
  }
  await Promise.all(Array.from({ length: Number(values.workers) }, worker))
}, { path: values.path, port: Number(values.port) })
await writeFile(join(dir, 'results.json'), JSON.stringify(results, null, 2))
if (Object.values(results).some(result => result.errors.length)) process.exitCode = 1
