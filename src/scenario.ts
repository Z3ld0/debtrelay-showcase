import { digits } from './money'
import type { Locale, Scenario } from './types'

export const locales: Locale[] = ['en-CA', 'es-MX', 'fr-CA']
export function preferred(languages: readonly string[]): Locale {
  for (const tag of languages) {
    const language = tag.split('-')[0].toLowerCase()
    const match = locales.find(l => l.startsWith(language + '-'))
    if (match) return match
  }
  return 'en-CA'
}

export function today() {
  const date = new Date()
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
export function empty(currency: string): Scenario {
  return {currency, debts: [], extra: 0n, threshold: 0n, start: today(), end: '9999-12-31'}
}
export function example(currency: string): Scenario {
  const unit = 10n ** BigInt(digits(currency))
  return {
    ...empty(currency), extra: 180n * unit, threshold: 2500n * unit,
    debts: [
      {example: 'card', id: 'card', name: '', currency, balance: 8200n * unit, apr: '24.9', minimum: 180n * unit},
      {example: 'car', id: 'car', name: '', currency, balance: 4800n * unit, apr: '5.5', minimum: 95n * unit},
      {example: 'loan', id: 'loan', name: '', currency, balance: 1650n * unit, apr: '8', minimum: 45n * unit},
    ],
  }
}
