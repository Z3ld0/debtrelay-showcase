import { useMemo } from 'react'
import { copy } from './copy'
import { simulate } from './engine'
import type { Report } from './export'
import type { Conversion, Locale, Scenario, Strategy } from './types'

const strategies: Strategy[] = ['snowball', 'avalanche', 'hybrid']

export function localizeScenario(raw: Scenario, locale: Locale) {
  return {...raw, debts: raw.debts.map(d => d.example ? {...d, name: copy[locale][d.example]} : d)}
}

export function project(scenario: Scenario) {
  return strategies.map(strategy => simulate(scenario, strategy))
}

export function useReport(raw: Scenario, locale: Locale, conversions: Conversion[] = []): Report {
  const scenario = useMemo(() => localizeScenario(raw,locale), [raw,locale])
  const results = useMemo(() => project(scenario), [scenario])
  return { locale, scenario, results, conversions }
}
