import { describe, expect, it } from 'vitest'
import { codes, convert, currencyName, decimal, digits, formatInput, money, parseDecimal, parseMoney } from '../src/money'
import { example, locales, preferred } from '../src/scenario'
import { csv } from '../src/export'
import { simulate } from '../src/engine'
import { copy } from '../src/copy'

describe('offline currency catalog and locale', () => {
  it('uses the first supported browser language with en-CA fallback', () => {
    expect(preferred(['de', 'es-ES', 'fr'])).toBe('es-MX')
    expect(preferred(['fr-FR', 'es'])).toBe('fr-CA')
    expect(preferred(['pt'])).toBe('en-CA')
  })
  it('excludes fund, metal, test, historic and non-currency codes', () => {
    expect(codes.slice(0, 4)).toEqual(['CAD', 'USD', 'MXN', 'EUR'])
    for (const c of ['XAU', 'XAG', 'XXX', 'XTS', 'BOV', 'CLF', 'MXV', 'XAD', 'BGN', 'USN']) expect(codes).not.toContain(c)
    expect(digits('CLP')).toBe(0)
    expect(digits('JPY')).toBe(0)
    expect(digits('KWD')).toBe(3)
    expect(digits('IQD')).toBe(3)
    for (const c of codes) for (const l of locales) expect(currencyName(c, l)).not.toBe(c)
  })
  it.each(locales)('preserves exact minor units and displays the ISO code in %s', (locale) => {
    for (const c of codes) {
      const amount = 9007199254740993123456n
      expect(parseMoney(formatInput(amount, c, locale), c, locale)).toBe(amount)
      expect(money(amount, c, locale)).toContain(c)
      expect(money(amount, c, locale).replace(/\D/g, '')).toBe(String(amount))
    }
  })
  it('rejects ambiguous or malformed grouping, currency fractions and exponent notation', () => {
    expect(parseMoney('1,234.56', 'CAD', 'es-MX')).toBe(123456n)
    expect(parseMoney('1 234,567', 'KWD', 'fr-CA')).toBe(1234567n)
    expect(parseDecimal('0,0010', 'fr-CA')).toBe('0.0010')
    for (const value of ['1,23', '1,2,345', '12.345', '1 256', '-2', '+32', '1e4', '1.', '']) {
      expect(parseMoney(value, 'CAD', 'en-CA')).toBeNull()
    }
    expect(parseMoney('1.02', 'CAD', 'fr-CA')).toBeNull()
    expect(parseMoney('1,000', 'CAD', 'fr-CA')).toBeNull()
    expect(parseMoney('1.00', 'JPY', 'es-MX')).toBeNull()
  })
})

const fx = {from: 'CAD', to: 'KWD', date: '2026-12-15', rate: '0.235', source: 'Fixture'}
describe('explicit conversion and export', () => {
  it('rounds each amount once, converts all inputs and blocks lost positive amounts', () => {
    const s = {...example('CAD'), extra: 101n}
    const converted = convert(s, fx)!
    expect(converted.extra).toBe(237n)
    expect(decimal(converted.threshold, 'KWD')).toBe('587.500')
    expect(converted.debts.every(d => d.currency === 'KWD')).toBe(true)
    expect(converted.debts[0].minimum).toBe(42300n)
    expect(s.currency).toBe('CAD')
    expect(convert(s, {...fx, source: ''})).toBeNull()
    expect(convert(s, {...fx, rate: '0.00001'})).toBeNull()
    expect(convert(s, {...fx, from: 'MXN'})).toBeNull()
    expect(convert({...s, extra: 1n}, {...fx, to: 'JPY', rate: '50'} )?.extra).toBe(1n)
  })
  it.each(locales)('quotes user text, neutralizes formulas and keeps decimal points in %s', locale => {
    const scenario = example('KWD')
    scenario.debts[0].name = '=SUM(1,2)"'
    const results = [simulate(scenario, 'avalanche')]
    const report = {locale, scenario, results, conversions: [fx]}
    for (const kind of ['comparison', 'schedule'] as const) {
      const file = csv(kind, report)
      expect(file).toContain(copy[locale].avalanche)
      expect(file).toContain(copy[locale].notice)
      expect(file).toContain('KWD')
      expect(file).toContain('"8200.000"')
      expect(file).toContain('2026-12-15')
      expect(file).toContain('"\'=SUM(1,2)"""')
      expect(file).toContain('Fixture')
    }
  })
})
