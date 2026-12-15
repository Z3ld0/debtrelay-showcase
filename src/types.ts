export type Locale = 'en-CA' | 'es-MX' | 'fr-CA'
export type Strategy = 'snowball' | 'avalanche' | 'hybrid'
export interface Debt {
  id: string
  name: string
  currency: string
  balance: bigint
  apr: string
  minimum: bigint
  example?: 'card' | 'car' | 'loan' | 'store'
}
export interface Scenario {
  currency: string
  debts: Debt[]
  extra: bigint
  threshold: bigint
  start: string
  end: string
}
export interface Payment {
  id: string
  opening: bigint
  interest: bigint
  payment: bigint
  closing: bigint
}
export interface Month {
  date: string
  rows: Payment[]
  balance: bigint
}
export interface Result {
  strategy: Strategy
  status: 'paid' | 'horizon' | 'insufficient' | 'budget' | 'mixed' | 'invalid'
  months: Month[]
  interest: bigint
  first: {id: string, date: string} | null
  payoff: string | null
  negative: boolean
}
export interface Conversion {
  from: string
  to: string
  rate: string
  date: string
  source: string
}
export interface HeaderProps {
  locale: Locale
  scenario: Scenario
  onLocale: (locale: Locale) => void
  onCurrency: (code: string, conversion?: Conversion) => boolean
  onHelp: () => void
  onInstall: () => void
  installed: boolean
}
export interface ControlsProps {
  locale: Locale
  scenario: Scenario
  onChange: (scenario: Scenario) => void
}
