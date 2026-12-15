import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const appUrl = new URL(process.env.APP_URL || 'http://127.0.0.1:4173/herramientas/debtrelay/')
const externalRequests = []
const pageErrors = []
const ownDebtName = 'Guide QA private 841'
const locales = ['en-CA', 'es-MX', 'fr-CA']
const precision = { CAD: 2, KWD: 3, JPY: 0 }
const copy = {
  'en-CA': { start: 'See how it works', help: 'Help', replay: 'View the guide again', strategies: { snowball: 'Snowball', avalanche: 'Avalanche', hybrid: 'Hybrid' } },
  'es-MX': { start: 'Ver cómo funciona', help: 'Ayuda', replay: 'Volver a ver la guía', strategies: { snowball: 'Bola de nieve', avalanche: 'Avalancha', hybrid: 'Híbrida' } },
  'fr-CA': { start: 'Voir comment ça marche', help: 'Aide', replay: 'Revoir le guide', strategies: { snowball: 'Boule de neige', avalanche: 'Avalanche', hybrid: 'Hybride' } },
}

function monitor(page) {
  page.on('pageerror', error => pageErrors.push(error.message))
  page.on('request', request => {
    try {
      if (new URL(request.url()).origin !== appUrl.origin) externalRequests.push(request.url())
    } catch {
      externalRequests.push(request.url())
    }
  })
}

function digits(currency) {
  return precision[currency] ?? 2
}

function parseAmount(value, locale, currency) {
  let amount = String(value).replace(new RegExp(currency, 'gi'), '').replace(/[^\d,.-]/g, '')
  amount = locale === 'fr-CA'
    ? amount.replace(/\./g, '').replace(',', '.')
    : amount.replace(/,/g, '')
  const match = amount.match(/^(-?\d+)(?:\.(\d*))?$/)
  assert.ok(match, `Could not parse ${JSON.stringify(value)} as ${currency} in ${locale}`)
  const places = digits(currency)
  const fraction = match[2] ?? ''
  assert.ok(fraction.length <= places, `Too many decimal places in ${JSON.stringify(value)} for ${currency}`)
  return BigInt(match[1] + fraction.padEnd(places, '0'))
}

function formattedInput(value, locale, currency) {
  const places = digits(currency)
  return new Intl.NumberFormat(locale, {
    useGrouping: false,
    minimumFractionDigits: places,
    maximumFractionDigits: places,
  }).format(value)
}

async function ready(page) {
  const response = await page.goto(appUrl.href, { waitUntil: 'networkidle' })
  assert.equal(response?.status(), 200)
  await page.waitForFunction(() => document.documentElement.lang === 'en-CA')
  await page.evaluate(() => document.fonts.ready)
  const serviceWorkersAvailable = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return false
    await navigator.serviceWorker.ready
    return true
  })
  assert.equal(serviceWorkersAvailable, true, 'Service workers are required for offline guide coverage')
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
}

async function waitGuide(page, step) {
  const guide = page.locator('dialog[data-testid="guide"]')
  await guide.waitFor({ state: 'visible' })
  if (step !== undefined) {
    await page.waitForFunction(value => document.querySelector('dialog[data-testid="guide"]')?.dataset.step === String(value), step)
    assert.equal(await guide.getAttribute('data-step'), String(step))
  }
  return guide
}

async function next(page, guide, step) {
  await guide.getByTestId('guide-next').click()
  await waitGuide(page, step)
}

async function focusInside(page, guide) {
  await page.waitForFunction(() => {
    const dialog = document.querySelector('dialog[data-testid="guide"]')
    return Boolean(dialog?.open && dialog.contains(document.activeElement))
  })
  assert.equal(await guide.evaluate(dialog => dialog.contains(document.activeElement)), true)
}

async function focusReturned(page, testId) {
  await page.waitForFunction(id => document.activeElement?.getAttribute('data-testid') === id, testId)
}

async function scenarioSnapshot(page) {
  const raw = await page.evaluate(() => {
    const currency = document.querySelector('[data-testid="currency"]')?.textContent?.trim() ?? ''
    const calendar = document.querySelector('[data-testid="calendar"]')
    const calendarStrategy = calendar?.querySelector('.calendar-tools > select')
    const calendarRows = [...(calendar?.querySelectorAll('tbody button[aria-expanded="true"]') ?? [])]
    const switches = [...document.querySelectorAll('.switch button')]
    const legend = [...document.querySelectorAll('.legend button')]
    const debts = [...document.querySelectorAll('.drui-debt-row')].map((row, index) => ({
      name: row.querySelector('.drui-debt-copy strong')?.textContent?.trim() ?? `example-${index}`,
      balance: row.querySelector('.drui-debt-balance')?.textContent?.trim() ?? '',
      index,
    }))
    return {
      currency,
      debts,
      extra: document.querySelector('[data-testid="extra"]')?.value ?? '',
      threshold: document.querySelector('[data-testid="threshold"]')?.value ?? '',
      start: document.querySelector('#drui-start-date')?.value ?? '',
      end: document.querySelector('#drui-end-date')?.value ?? '',
      settingsOpen: document.querySelector('.drui-settings')?.getAttribute('aria-expanded') ?? '',
      calendarOpen: calendar?.open ?? false,
      calendarStrategy: calendarStrategy?.value ?? '',
      expandedCalendarRows: calendarRows.map(row => [...(calendar?.querySelectorAll('tbody button[aria-expanded]') ?? [])].indexOf(row)),
      chartMode: switches.findIndex(button => button.getAttribute('aria-pressed') === 'true'),
      chartFilters: legend.map(button => button.getAttribute('aria-pressed')),
    }
  })
  const locale = await page.locator('html').getAttribute('lang')
  return {
    ...raw,
    extra: parseAmount(raw.extra, locale, raw.currency).toString(),
    threshold: parseAmount(raw.threshold, locale, raw.currency).toString(),
    debts: raw.debts.map(debt => ({
      name: debt.name === ownDebtName ? debt.name : `example-${debt.index}`,
      balance: parseAmount(debt.balance, locale, raw.currency).toString(),
    })),
  }
}

async function assertPreserved(page, before) {
  assert.deepEqual(await scenarioSnapshot(page), before, 'The real scenario changed while using the guide')
}

async function assertGuideHasNoPrivateData(guide) {
  assert.ok(!(await guide.innerText()).includes(ownDebtName), 'The private debt name appeared in the guide')
}

async function prepareScenario(page) {
  await page.getByTestId('add').click()
  const form = page.locator('.drui-debt-dialog')
  const fields = form.locator('.drui-form-stack input')
  await fields.nth(0).fill(ownDebtName)
  await fields.nth(1).fill('2345.67')
  await fields.nth(2).fill('13.25')
  await fields.nth(3).fill('50.00')
  await form.locator('button[type="submit"]').click()
  await form.waitFor({ state: 'hidden' })

  await page.getByTestId('extra').fill('321.45')
  await page.getByTestId('threshold').fill('987.65')
  const calendar = page.getByTestId('calendar')
  await calendar.locator('summary').click()
  await calendar.locator('.calendar-tools > select').selectOption('avalanche')
  await calendar.locator('tbody button[aria-expanded]').first().click()
  await page.locator('.switch button').nth(1).click()
  await page.locator('.legend button').first().click()
  return scenarioSnapshot(page)
}

async function verifyEntryCopy(page) {
  const mainLocale = page.locator('select[name="locale"]')
  for (const locale of locales) {
    await mainLocale.selectOption(locale)
    await page.waitForFunction(value => document.documentElement.lang === value, locale)
    assert.equal((await page.getByTestId('guide-start').innerText()).trim(), copy[locale].start)
    assert.equal((await page.locator('.drui-header-text-button').innerText()).trim(), copy[locale].help)
  }
  await mainLocale.selectOption('en-CA')
  await page.waitForFunction(() => document.documentElement.lang === 'en-CA')
}

async function verifyCloseAndFocus(page, before) {
  const opener = page.getByTestId('guide-start')
  await opener.click()
  let guide = await waitGuide(page, 1)
  assert.equal(await guide.getByTestId('guide-restart').count(), 0, 'Restart is only available after the first step')
  await focusInside(page, guide)
  await assertGuideHasNoPrivateData(guide)
  await guide.getByTestId('guide-close').click()
  await guide.waitFor({ state: 'hidden' })
  await focusReturned(page, 'guide-start')
  await assertPreserved(page, before)

  await opener.click()
  guide = await waitGuide(page, 1)
  await guide.getByTestId('guide-next').focus()
  await page.keyboard.press('Enter')
  guide = await waitGuide(page, 2)
  await focusInside(page, guide)
  await assertGuideHasNoPrivateData(guide)
  await page.keyboard.press('Escape')
  await guide.waitFor({ state: 'hidden' })
  await focusReturned(page, 'guide-start')
  await assertPreserved(page, before)
}

async function verifyHelpRestoration(page, before) {
  const helpButton = page.locator('.drui-header-text-button')
  const help = page.locator('dialog.modal')

  await helpButton.click()
  await help.waitFor({ state: 'visible' })
  assert.equal(await help.getByTestId('guide-replay').innerText(), copy['en-CA'].replay)
  await help.getByTestId('guide-replay').click()
  let guide = await waitGuide(page, 1)
  await next(page, guide, 2)
  assert.ok(await guide.getByTestId('guide-restart').isVisible())
  await guide.getByTestId('guide-close').click()
  await guide.waitFor({ state: 'hidden' })
  await help.waitFor({ state: 'visible' })
  await focusReturned(page, 'guide-replay')
  await assertPreserved(page, before)

  await help.getByTestId('guide-replay').click()
  guide = await waitGuide(page, 1)
  await next(page, guide, 2)
  await guide.getByTestId('guide-skip').click()
  await guide.waitFor({ state: 'hidden' })
  await help.waitFor({ state: 'visible' })
  await focusReturned(page, 'guide-replay')
  await assertPreserved(page, before)

  await help.getByTestId('guide-replay').click()
  guide = await waitGuide(page, 1)
  await next(page, guide, 2)
  await next(page, guide, 3)
  await next(page, guide, 4)
  await assertGuideHasNoPrivateData(guide)
  await guide.getByTestId('guide-use').click()
  await guide.waitFor({ state: 'hidden' })
  await help.waitFor({ state: 'hidden' })
  assert.ok(await page.getByTestId('guide-start').isVisible(), 'Use my data should return to the tool')
  await assertPreserved(page, before)
}

async function verifyInteractiveGuide(page, before, context) {
  const opener = page.getByTestId('guide-start')
  await opener.click()
  let guide = await waitGuide(page, 1)
  await assertGuideHasNoPrivateData(guide)
  await next(page, guide, 2)

  const guideExtra = guide.getByTestId('guide-extra')
  const range = guide.locator('.drui-range')
  assert.equal(await range.count(), 1, 'Step 2 must use the real range input inside the guide')
  assert.equal(await guideExtra.getAttribute('type'), 'text')
  assert.equal(await range.getAttribute('type'), 'range')
  assert.equal(await guideExtra.inputValue(), '0.00', 'A newly opened guide must start with no extra payment')
  const zeroMonths = (await guide.getByTestId('guide-months').innerText()).trim()
  const zeroInterest = parseAmount(await guide.getByTestId('guide-interest').innerText(), 'en-CA', 'CAD')
  const path = guide.locator('.lines path.avalanche')
  const originalPath = await path.getAttribute('d')
  assert.equal(zeroMonths, '84')
  assert.equal(zeroInterest, 1199494n)
  assert.match(await guide.getByTestId('guide-first').innerText(), /Personal loan/)
  assert.match(await guide.getByTestId('guide-interest').innerText(), /\bCAD\b/)

  await range.press('ArrowRight')
  assert.equal(await guideExtra.inputValue(), '0.01')
  await guideExtra.fill(formattedInput(63.25, 'en-CA', 'CAD'))
  assert.equal(parseAmount(await guideExtra.inputValue(), 'en-CA', 'CAD'), 6325n)
  const selectedMonths = (await guide.getByTestId('guide-months').innerText()).trim()
  const selectedInterest = parseAmount(await guide.getByTestId('guide-interest').innerText(), 'en-CA', 'CAD')
  const selectedRange = await range.inputValue()
  const selectedAmount = await range.getAttribute('aria-valuetext')
  assert.ok(selectedRange !== '0', 'Typing an amount must update the range control')
  assert.match(selectedAmount, /\bCAD\b/)

  const otherTab = await context.newPage()
  await otherTab.goto('about:blank')
  await page.bringToFront()
  await waitGuide(page, 2)
  assert.equal(parseAmount(await guideExtra.inputValue(), 'en-CA', 'CAD'), 6325n, 'Focus changes must preserve the guide step and amount')
  await otherTab.close()

  for (const locale of locales) {
    await guide.locator('select[name="guide-locale"]').selectOption(locale)
    await page.waitForFunction(value => document.documentElement.lang === value, locale)
    assert.equal(await guide.getAttribute('data-step'), '2', 'Changing guide language must preserve the current step')
    assert.equal(parseAmount(await guideExtra.inputValue(), locale, 'CAD'), 6325n, 'Changing guide language must preserve the amount')
    assert.equal((await guide.getByTestId('guide-months').innerText()).trim(), selectedMonths, 'Changing guide language must preserve the calculated months')
    assert.equal(parseAmount(await guide.getByTestId('guide-interest').innerText(), locale, 'CAD'), selectedInterest, 'Changing guide language must preserve the calculated interest')
    await assertGuideHasNoPrivateData(guide)
    await assertPreserved(page, before)
  }
  await guide.locator('select[name="guide-locale"]').selectOption('en-CA')
  await page.waitForFunction(() => document.documentElement.lang === 'en-CA')

  await guide.getByTestId('guide-restart').click()
  await waitGuide(page, 1)
  await next(page, guide, 2)
  assert.equal(parseAmount(await guideExtra.inputValue(), 'en-CA', 'CAD'), 0n, 'Restart must reset the guide amount')
  const rangeAtZero = await range.inputValue()
  await guide.getByTestId('guide-try').click()
  assert.equal(parseAmount(await guideExtra.inputValue(), 'en-CA', 'CAD'), 18000n, 'Try must enter 180 currency units')
  assert.notEqual(await range.inputValue(), rangeAtZero, 'Try must update the real range input')
  assert.equal((await guide.getByTestId('guide-months').innerText()).trim(), '37')
  assert.equal(parseAmount(await guide.getByTestId('guide-interest').innerText(), 'en-CA', 'CAD'), 381192n)
  assert.match(await guide.getByTestId('guide-first').innerText(), /Credit card/)
  assert.notEqual(await path.getAttribute('d'), originalPath)
  assert.equal(await path.evaluate(node => getComputedStyle(node).transitionDuration), '0s')

  await next(page, guide, 3)
  assert.ok(await guide.getByTestId('guide-restart').isVisible())
  for (const strategy of ['avalanche', 'snowball', 'hybrid']) {
    const choice = guide.getByTestId(`guide-${strategy}`)
    await choice.click()
    assert.equal(await choice.getAttribute('aria-pressed'), 'true', `${strategy} must be selectable for comparison`)
    assert.ok((await guide.locator('.walk-payoff h3').innerText()).includes(copy['en-CA'].strategies[strategy]))
  }
  await guide.getByTestId('guide-back').click()
  guide = await waitGuide(page, 2)
  assert.equal(parseAmount(await guide.getByTestId('guide-extra').inputValue(), 'en-CA', 'CAD'), 18000n, 'Back must preserve the temporary guide amount')
  await assertPreserved(page, before)
  await guide.getByTestId('guide-back').click()
  guide = await waitGuide(page, 1)
  await assertPreserved(page, before)
  await next(page, guide, 2)
  assert.equal(parseAmount(await guide.getByTestId('guide-extra').inputValue(), 'en-CA', 'CAD'), 18000n, 'Returning to step 2 must restore the temporary guide amount')
  await next(page, guide, 3)
  await next(page, guide, 4)
  assert.ok(await guide.getByTestId('guide-restart').isVisible())

  await guide.getByTestId('guide-restart').click()
  guide = await waitGuide(page, 1)
  await assertPreserved(page, before)
  await next(page, guide, 2)
  assert.equal(parseAmount(await guide.getByTestId('guide-extra').inputValue(), 'en-CA', 'CAD'), 0n, 'Restart from step 4 must reset the guide amount')
  await guide.getByTestId('guide-try').click()
  assert.equal(parseAmount(await guide.getByTestId('guide-extra').inputValue(), 'en-CA', 'CAD'), 18000n)
  await next(page, guide, 3)
  await next(page, guide, 4)
  await guide.getByTestId('guide-use').click()
  await guide.waitFor({ state: 'hidden' })
  await focusReturned(page, 'guide-start')
  await assertPreserved(page, before)

  await opener.click()
  guide = await waitGuide(page, 1)
  await next(page, guide, 2)
  assert.equal(parseAmount(await guide.getByTestId('guide-extra').inputValue(), 'en-CA', 'CAD'), 0n, 'Opening the guide again must reset its temporary amount')
  await guide.getByTestId('guide-close').click()
  await guide.waitFor({ state: 'hidden' })
  await assertPreserved(page, before)
}

async function verifyCurrency(browser, currency) {
  const context = await browser.newContext({ locale: 'en-CA', reducedMotion: 'reduce' })
  const page = await context.newPage()
  monitor(page)
  try {
    await ready(page)
    await page.getByTestId('currency').click()
    const chooser = page.locator('.drui-currency-dialog')
    await chooser.locator('input[type="search"]').fill(currency)
    await chooser.locator('.drui-currency-option').filter({ hasText: currency }).first().click()
    await chooser.locator('input[value="scenario"]').check()
    await chooser.locator('button[type="submit"]').click()
    await chooser.waitFor({ state: 'hidden' })
    assert.equal((await page.getByTestId('currency').innerText()).trim(), currency)

    await page.getByTestId('guide-start').click()
    const guide = await waitGuide(page, 1)
    await next(page, guide, 2)
    assert.ok((await guide.locator('.walk-sample').innerText()).includes(currency))
    assert.match(await guide.getByTestId('guide-interest').innerText(), new RegExp(`\\b${currency}\\b`))
    await guide.getByTestId('guide-try').click()
    assert.equal(
      parseAmount(await guide.getByTestId('guide-extra').inputValue(), 'en-CA', currency),
      180n * 10n ** BigInt(digits(currency)),
      `${currency} precision must be respected without mixing currencies`,
    )
    const printedCodes = (await guide.innerText()).match(/\b(?:CAD|USD|EUR|MXN|KWD|JPY)\b/g) ?? []
    assert.ok(printedCodes.length > 0 && printedCodes.every(code => code === currency), `${currency} guide mixed ISO codes`)
    await guide.getByTestId('guide-close').click()
    await guide.waitFor({ state: 'hidden' })
    assert.equal(await page.locator('.drui-debt-row').count(), 0)
    assert.equal(await page.getByTestId('currency').innerText(), currency)
  } finally {
    await context.close()
  }
}

async function verifyMobileOffline(browser) {
  const context = await browser.newContext({
    locale: 'en-CA',
    reducedMotion: 'reduce',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'allow',
  })
  const page = await context.newPage()
  monitor(page)
  try {
    await ready(page)
    assert.equal(await page.evaluate(() => innerWidth), 390)
    await context.setOffline(true)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
    await page.getByTestId('guide-start').waitFor({ state: 'visible' })
    assert.equal(await page.evaluate(() => navigator.onLine), false)
    await assertNoHorizontalOverflow(page)
    const before = await scenarioSnapshot(page)

    await page.getByTestId('guide-start').click()
    let guide = await waitGuide(page, 1)
    await assertNoHorizontalOverflow(page)
    await next(page, guide, 2)
    await guide.locator('select[name="guide-locale"]').selectOption('fr-CA')
    await page.waitForFunction(() => document.documentElement.lang === 'fr-CA')
    assert.equal(await guide.getAttribute('data-step'), '2')
    assert.equal(parseAmount(await guide.getByTestId('guide-extra').inputValue(), 'fr-CA', 'CAD'), 0n)
    await guide.getByTestId('guide-extra').fill('180,00')
    assert.equal(await guide.getByTestId('guide-months').innerText(), '37')
    assert.match(await guide.getByTestId('guide-first').innerText(), /Carte de crédit/)
    await next(page, guide, 3)
    await guide.locator('select[name="guide-locale"]').selectOption('es-MX')
    await waitGuide(page, 3)
    await guide.getByTestId('guide-snowball').click()
    assert.match(await guide.getByTestId('guide-first').innerText(), /Préstamo personal/)
    await next(page, guide, 4)
    await assertNoHorizontalOverflow(page)
    await guide.getByTestId('guide-skip').click()
    await guide.waitFor({ state: 'hidden' })
    await assertPreserved(page, before)
  } finally {
    await context.close()
  }
}

async function assertNoHorizontalOverflow(page) {
  const [scrollWidth, clientWidth] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
  assert.ok(scrollWidth <= clientWidth, `Horizontal overflow at ${clientWidth}px: ${scrollWidth}px`)
  assert.ok(await page.locator('.walk-body, .walk-actions, .walk-top').evaluateAll(nodes =>
    nodes.every(node => node.scrollWidth <= node.clientWidth)), 'Guide content exceeds its container')
}

const browser = await chromium.launch()
try {
  const context = await browser.newContext({
    locale: 'en-CA',
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 960 },
    serviceWorkers: 'allow',
  })
  const page = await context.newPage()
  monitor(page)
  try {
    await ready(page)
    await assertNoHorizontalOverflow(page)
    const before = await prepareScenario(page)
    await verifyEntryCopy(page)
    await assertPreserved(page, before)
    await verifyCloseAndFocus(page, before)
    await verifyHelpRestoration(page, before)
    await verifyInteractiveGuide(page, before, context)
    await assertNoHorizontalOverflow(page)
  } finally {
    await context.close()
  }

  for (const currency of ['USD', 'MXN', 'EUR', 'KWD', 'JPY']) await verifyCurrency(browser, currency)
  await verifyMobileOffline(browser)
} finally {
  await browser.close()
}

assert.deepEqual(externalRequests, [], `External requests were made: ${externalRequests.join(', ')}`)
assert.deepEqual(pageErrors, [], `Page errors occurred: ${pageErrors.join('; ')}`)
process.stdout.write('Guide isolation, navigation, localization, keyboard, currency, responsive and offline checks passed.\n')
