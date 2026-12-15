import catalog from './currencies.json'
import type { Conversion, Locale, Scenario } from './types'

export const published = catalog.published
const units: Record<string, number> = catalog.units
const favourites = ['CAD', 'USD', 'MXN', 'EUR']
export const codes = [...favourites, ...Object.keys(units).filter(c => !favourites.includes(c))]
export function digits(code: string) {
  if (!Object.hasOwn(units, code)) throw new RangeError(code)
  return units[code]
}

const names = new Map<Locale, Intl.DisplayNames>()
const recent: Record<string, Record<Locale, string>> = {
  VED: { 'en-CA': 'Venezuelan sovereign bolívar', 'es-MX': 'bolívar soberano venezolano', 'fr-CA': 'bolivar souverain vénézuélien' },
  ZWG: { 'en-CA': 'Zimbabwe Gold', 'es-MX': 'oro de Zimbabue', 'fr-CA': 'or du Zimbabwe' },
  XCG: { 'en-CA': 'Caribbean guilder', 'es-MX': 'florín caribeño', 'fr-CA': 'florin des Caraïbes' },
  SLE: { 'en-CA': 'Sierra Leonean leone', 'es-MX': 'leona de Sierra Leona', 'fr-CA': 'leone sierra-léonais' },
}
export function currencyName(code: string, locale: Locale): string {
  if (recent[code]) return recent[code][locale]
  if (!names.has(locale)) names.set(locale, new Intl.DisplayNames(locale, {type: 'currency'}))
  return names.get(locale)!.of(code) ?? code
}

export function parseDecimal(text: string, locale: Locale): string | null {
  const fr = locale === 'fr-CA'
  const [whole, fraction, rest] = text.trim().split(fr ? ',' : '.')
  if (rest !== undefined || (fraction !== undefined && !/^\d+$/.test(fraction))) return null
  const grouped = fr ? /^\d{1,3}(?:[ \u00a0\u202f]\d{3})+$/ : /^\d{1,3}(?:,\d{3})+$/
  if (!/^\d+$/.test(whole) && !grouped.test(whole)) return null
  const integer = whole.replace(/[, \u00a0\u202f]/g, '').replace(/^0+(?=\d)/, '')
  return fraction ? integer + '.' + fraction : integer
}

export function parseMoney(text: string, code: string, locale: Locale): bigint | null {
  const input = parseDecimal(text, locale)
  if (input === null) return null
  const [whole, fraction = ''] = input.split('.')
  const precision = digits(code)
  if (fraction.length > precision) return null
  return BigInt(whole + fraction.padEnd(precision, '0'))
}

export function decimal(value: bigint, code: string) {
  const precision = digits(code)
  const sign = value < 0n ? '-' : ''
  const raw = (value < 0n ? -value : value).toString().padStart(precision + 1, '0')
  return precision ? sign + raw.slice(0, -precision) + '.' + raw.slice(-precision) : sign + raw
}
export const formatDecimal = (value: string, locale: Locale) => locale === 'fr-CA' ? value.replace('.', ',') : value
export const formatInput = (value: bigint, code: string, locale: Locale) => formatDecimal(decimal(value, code), locale)

// Intl formats the integer as BigInt. Supply exact fractional digits even in
// browsers whose NumberFormat coerces decimal strings to binary floats.
const formats = new Map<string, Intl.NumberFormat>()
export function money(value: bigint, code: string, locale: Locale, withCode = true): string {
  const key = [locale, code, withCode].join()
  const places = digits(code)
  if (!formats.has(key)) formats.set(key, new Intl.NumberFormat(locale, {
    style: withCode ? 'currency' : 'decimal', currency: code, currencyDisplay: 'code',
    minimumFractionDigits: places, maximumFractionDigits: places,
  }))
  const [integer, fraction] = decimal(value, code).split('.')
  const amount = integer === '-0' ? -0 : BigInt(integer)
  return formats.get(key)!.formatToParts(amount).map(p => p.type === 'fraction' ? fraction : p.value).join('')
}

export function convert(s: Scenario, fx: Conversion): Scenario | null {
  if (fx.from !== s.currency || !codes.includes(fx.to) || !fx.source.trim() ||
      !/^\d{4}-\d\d-\d\d$/.test(fx.date) || !/^\d+(?:\.\d+)?$/.test(fx.rate)) return null
  const [whole, fraction = ''] = fx.rate.split('.')
  const numerator = BigInt(whole + fraction) * 10n ** BigInt(digits(fx.to))
  const denominator = 10n ** BigInt(fraction.length + digits(fx.from))
  if (!numerator) return null
  let lost = false
  function change(value: bigint) {
    const rounded = (value * numerator + denominator / 2n) / denominator
    if (value > 0n && !rounded) lost = true
    return rounded
  }
  const updated = {
    ...s, currency: fx.to, extra: change(s.extra), threshold: change(s.threshold),
    debts: s.debts.map(d => ({ ...d, currency: fx.to, balance: change(d.balance), minimum: change(d.minimum) })),
  }
  return lost ? null : updated
}
