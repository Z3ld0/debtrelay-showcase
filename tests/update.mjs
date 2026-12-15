import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { readFile, readdir } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { chromium, devices, webkit } from 'playwright'

const root = JSON.parse(await readFile('dist/manifest.webmanifest', 'utf8')).scope
const mime = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2',
}
const files = new Map()
for (const path of await readdir('dist', {recursive: true, withFileTypes: true})) {
  if (!path.isFile()) continue
  const key = join(path.parentPath, path.name).replaceAll('\\', '/').slice('dist/'.length)
  files.set(key, await readFile(join('dist', key)))
}
let revision = 'previous'
// Serve two distinct release shells from memory, leaving the real build untouched.
const server = createServer((req, res) => {
  const path = req.url.startsWith(root) ? req.url.slice(root.length) || 'index.html' : ''
  if (!files.has(path)) return res.writeHead(404).end()
  let data = files.get(path)
  if (path === 'index.html') data = data.toString().replace('<html ', '<html data-revision="' + revision + '" ')
  if (path === 'sw.js' && revision === 'previous') {
    data = data.toString().replace(/const BUILD_ID = "[^"]+";/, 'const BUILD_ID = "previous";')
  }
  res.writeHead(200, {'Content-Type': mime[extname(path)], 'Cache-Control': 'no-store'})
  res.end(data)
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port + root
const variants = [
  [chromium, {}, 'en-CA', 'Reload'],
  [chromium, devices['Pixel 7'], 'es-MX', 'Recargar'],
  [webkit, devices['iPhone 13'], 'fr-CA', 'Recharger'],
]
try {
  for (const [engine, device, locale, label] of variants) {
    revision = 'previous'
    const browser = await engine.launch()
    try {
      const context = await browser.newContext({...device, locale, serviceWorkers: 'allow'})
      const page = await context.newPage()
      await page.goto(url)
      await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller))
      assert.equal(await page.getByTestId('update').count(), 0)
      const amount = locale === 'fr-CA' ? '127,35' : '127.35'
      await page.getByTestId('extra').fill(amount)
      const before = await page.getByTestId('hybrid').innerText()
      revision = 'current'
      await page.evaluate(() => window.dispatchEvent(new Event('online')))
      await page.getByTestId('update').waitFor()
      assert.equal(await page.getByTestId('reload').innerText(), label)
      assert.equal(await page.locator('html').getAttribute('data-revision'), 'previous')
      await Promise.all([page.waitForEvent('domcontentloaded'), page.getByTestId('reload').click()])
      await page.locator('html[data-revision="current"] [data-testid=extra]').waitFor()
      assert.equal(await page.getByTestId('extra').inputValue(), amount)
      assert.equal(await page.getByTestId('hybrid').innerText(), before)
      await page.waitForFunction(tag => document.documentElement.lang === tag, locale)
      assert.equal(await page.getByTestId('update').count(), 0)
      assert.deepEqual(await page.evaluate(() => [window.name, localStorage.length, sessionStorage.length]), ['',0,0])
      const caches = await page.evaluate(() => window.caches.keys())
      assert.equal(caches.some(c => c.endsWith('previous')), false)
      assert.equal(caches.length, 1)
      console.log(engine.name(), locale, 'waiting → ' + label + ' → current, session preserved, old cache removed')
    } finally {
      await browser.close()
    }
  }
} finally {
  server.close()
}
