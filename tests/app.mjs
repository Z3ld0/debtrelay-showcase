import { chromium, devices, webkit } from 'playwright'
import AxeBuilder from '@axe-core/playwright'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const url = process.env.APP_URL || 'http://127.0.0.1:4173/herramientas/debtrelay/'
const titles = {
  'en-CA': 'Debt payoff simulator',
  'es-MX': 'Simulador para liquidar deudas',
  'fr-CA': 'Simulateur de remboursement des dettes',
}
const locales = Object.keys(titles)
const errors = []
function monitor(page) {
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    if (/^https?:/.test(request.url()) && (!request.url().startsWith(url) || request.method() !== 'GET')) errors.push(request.url())
  })
}
async function setLocale(p, locale) {
  await p.locator('select[name=locale]').selectOption(locale)
  await p.waitForFunction(l => document.documentElement.lang === l, locale)
  assert.equal(await p.locator('h1').innerText(), titles[locale])
  assert.equal(await p.title(), 'DebtRelay · ' + titles[locale])
}
async function inspectLayout(p) {
  const bounds = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
  assert.equal(bounds[0], bounds[1], 'Horizontal overflow ' + bounds.join(' vs '))
}
async function checkFooter(p, name) {
  const signature = p.locator('footer .signature')
  const author = signature.getByRole('link', {name:'Yediel Cojuc', exact:true})
  const year = await p.evaluate(() => new Date().getFullYear())
  const text = value => `Made by Yediel Cojuc · Z3ld0 · ${value}`
  await p.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
  await p.context().setOffline(true)
  for (const locale of locales) {
    await setLocale(p, locale)
    await signature.scrollIntoViewIfNeeded()
    assert.equal(await signature.innerText(), text(year))
    assert.equal(await author.getAttribute('href'), 'https://www.ycojuc.dev/')
    assert.ok(await signature.evaluate(node => {
      const rect = node.getBoundingClientRect()
      return rect.left >= 0 && rect.right <= innerWidth && node.scrollWidth <= node.clientWidth &&
        node.clientHeight <= Math.ceil(parseFloat(getComputedStyle(node).lineHeight))
    }), 'Footer credit should fit on a single line')
    await author.click({trial:true})
    if (locale === 'es-MX' && name !== 'android-en') {
      await p.locator('footer').screenshot({path:'output/playwright/guide/footer-' +
        (name === 'desktop-es' ? 'desktop' : 'mobile') + '.png',scale:'css'})
    }
  }
  const atNoon = (y, m, d) => p.evaluate(([y,m,d]) => new Date(y,m,d,12).getTime(), [y,m,d])
  await p.clock.setFixedTime(await atNoon(year, 11, 31))
  await p.reload({waitUntil:'networkidle'})
  assert.equal(await signature.innerText(), text(year))
  await p.clock.setFixedTime(await atNoon(year + 1, 0, 1))
  await p.evaluate(() => window.dispatchEvent(new Event('pageshow')))
  await p.waitForFunction(value => document.querySelector('footer .signature')?.innerText === value, text(year + 1))
  await p.reload({waitUntil:'domcontentloaded'})
  assert.equal(await signature.innerText(), text(year + 1))
  console.log(name, 'EN/ES/FR footer link and layout, offline New Year on resume and reload')
}
async function audit(p) {
  const {violations} = await new AxeBuilder({page:p}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()
  for (const v of violations) errors.push([v.id, v.nodes.map(n => [n.target.join(), n.failureSummary])])
}
async function exportDocument(p, kind) {
  const download = p.waitForEvent('download')
  await p.getByTestId(kind).click()
  const file = await download
  return readFile(await file.path(), 'utf8')
}
async function convert(p, code, rate) {
  await p.getByTestId('currency').click()
  const chooser = p.locator('.drui-currency-dialog')
  assert.deepEqual((await chooser.locator('.drui-currency-option strong').allInnerTexts()).slice(0,4), ['CAD','USD','MXN','EUR'])
  await chooser.locator('[type=search]').fill(code)
  await chooser.locator('.drui-currency-option').filter({hasText:code}).first().click()
  assert.notEqual(await p.getByTestId('currency').innerText(), code)
  await chooser.locator('[value=convert]').check()
  await chooser.locator('button[type=submit]').click()
  assert.ok(await chooser.locator('[role=alert]').isVisible())
  const inputs = chooser.locator('.drui-form-stack input')
  await inputs.nth(0).fill(rate)
  await inputs.nth(1).fill('2026-12-15')
  await inputs.nth(2).fill('Fixture')
  await chooser.locator('button[type=submit]').click()
  await chooser.waitFor({state:'hidden'})
  assert.equal(await p.getByTestId('currency').innerText(), code)
  assert.match(await p.locator('.conversion').last().innerText(), /Fixture/)
}
async function workflow(p) {
  await p.goto(url, {waitUntil:'networkidle'})
  assert.equal(await p.locator('html').getAttribute('lang'), 'en-CA')
  await audit(p)
  const extra = p.getByTestId('extra')
  const original = await p.locator('svg.lines path.snowball').getAttribute('d')
  await p.locator('.drui-range').press('ArrowRight')
  assert.notEqual(await p.locator('svg.lines path.snowball').getAttribute('d'), original)
  await p.locator('.scrub').press('ArrowRight')
  assert.equal(await p.locator('.scrub').inputValue(), '1')
  await p.locator('.scrub').press('Escape')
  await p.locator('.switch button').last().click()
  assert.notEqual(await p.locator('svg.lines path.snowball').getAttribute('d'), original)
  await p.locator('.switch button').first().click()
  await p.getByTestId('calendar').locator('summary').click()
  await p.locator('.calendar tbody button').first().click()
  assert.equal(await p.locator('.loan-detail').count(), 3)
  for (const key of ['avalanche', 'hybrid', 'snowball']) await p.locator('.calendar-tools > select').selectOption(key)
  await p.getByTestId('calendar').locator('summary').click()
  await p.getByTestId('clear').click()
  await p.getByTestId('confirm').click()
  assert.equal(await p.locator('.drui-debt-row').count(), 0)
  await p.getByTestId('add').click()
  const form = p.locator('.drui-debt-dialog')
  const fields = form.locator('.drui-form-stack input')
  await fields.nth(0).fill('Private test 839')
  await fields.nth(1).fill('1,00')
  await fields.nth(2).fill('12')
  await fields.nth(3).fill('110.00')
  await form.locator('button[type=submit]').click()
  assert.ok(await form.locator('[aria-invalid=true]').first().isVisible())
  await fields.nth(1).fill('1,000.00')
  await form.locator('button[type=submit]').click()
  await form.waitFor({state:'hidden'})
  await p.getByTestId('export').click()
  assert.match(await exportDocument(p, 'schedule'), /"1000\.00","10\.00","110\.00","900\.00"/)
  await p.keyboard.press('Escape')

  for (const code of ['CAD','USD','MXN','EUR','JPY','KWD']) {
    if (code !== 'CAD') await convert(p, code, '1,0')
    const decimals = code === 'JPY' ? '' : code === 'KWD' ? '.567' : '.56'
    await setLocale(p, 'en-CA')
    await extra.fill('1,234' + decimals)
    const base = await p.getByTestId('snowball').locator('.duration strong').innerText()
    const number = '1234' + decimals
    await extra.fill(number)
    for (const locale of locales) {
      await setLocale(p, locale)
      const expected = locale === 'fr-CA' ? number.replace('.', ',') : number
      await p.waitForFunction(([plain,grouped]) => {
        const input = document.querySelector('[data-testid=extra]')
        return input.value === plain || input.value === grouped
      }, [expected, expected.replace('1234', locale === 'fr-CA' ? '1\u00a0234' : '1,234')])
      await extra.fill(locale === 'fr-CA' ? expected.replace('1234','1\u00a0234') : expected.replace('1234','1,234'))
      assert.equal(await extra.getAttribute('aria-invalid'), 'false')
      assert.equal(await p.getByTestId('snowball').locator('.duration strong').innerText(), base)
      assert.match(await p.locator('.drui-debt-copy strong').first().innerText(), /Private test 839/)
      await p.getByTestId('export').click()
      const content = await exportDocument(p, 'comparison')
      assert.ok(content.includes('"' + number + '"'))
      assert.ok(content.includes('"' + code + '"'))
      assert.ok(content.includes({ 'en-CA':'Snowball','es-MX':'Bola de nieve','fr-CA':'Boule de neige'}[locale]))
      await p.keyboard.press('Escape')
      await inspectLayout(p)
    }
    console.log(code, 'EN/ES/FR: grouped input, session, ISO CSV')
  }
  assert.deepEqual(await p.evaluate(async () => [localStorage.length, sessionStorage.length, (await indexedDB.databases()).length, document.cookie]), [0,0,0,''])
  await p.getByTestId('currency').click()
  await p.locator('.drui-currency-option').filter({hasText:'CAD'}).first().click()
  await p.locator('.drui-currency-dialog button[type=submit]').click()
  assert.equal(await p.locator('.drui-debt-row').count(), 0)
  assert.equal(await p.locator('.conversion').count(), 0)
  assert.equal(await extra.inputValue(), '0,00')
  await p.reload({waitUntil:'networkidle'})
  assert.ok(!(await p.locator('body').textContent()).includes('Private test 839'))
}
const browser = await chromium.launch()
try {
  const context = await browser.newContext({locale:'de-DE', reducedMotion:'reduce'})
  const page = await context.newPage()
  monitor(page)
  await workflow(page)
  for (const width of [320,375,430,480,640,768,1024,1280,1440]) {
    await page.setViewportSize({width,height:900})
    for (const l of locales) { await setLocale(page, l); await inspectLayout(page) }
  }
  await context.close()
} finally { await browser.close() }

for (const [engine, device, locale, name] of [
  [chromium, {viewport:{width:1440,height:960}}, 'es-MX', 'desktop-es'],
  [chromium, devices['Pixel 7'], 'en-CA', 'android-en'],
  [webkit, devices['iPhone 13'], 'fr-CA', 'iphone-fr'],
]) {
  const browser = await engine.launch()
  try {
    const context = await browser.newContext({...device, locale})
    const p = await context.newPage()
    monitor(p)
    await p.goto(url, {waitUntil:'networkidle'})
    await p.waitForFunction(lang => document.documentElement.lang === lang, locale)
    await p.evaluate(() => document.fonts.ready)
    await inspectLayout(p)
    await p.screenshot({path:'output/playwright/' + name + '.png', fullPage:true, scale:'css'})
    if (device.isMobile) {
      await p.locator('.calendar summary').click()
      await p.locator('.calendar tbody button').first().click()
      await inspectLayout(p)
      assert.equal(await p.locator('.loan-detail').count(), 3)
    }
    await checkFooter(p, name)
  } finally {await browser.close()}
}
assert.deepEqual(errors, [])
console.log('UI, CSV, keyboard, axes, privacy, accessibility and layout checks passed.')
