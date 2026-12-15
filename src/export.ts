import { copy } from './copy'
import { decimal } from './money'
import type { Entry } from './ledger'
import { trackingCopy } from './trackingCopy'
import type { Locale, Result, Scenario, Conversion } from './types'

export type DocumentType = 'comparison' | 'schedule'
export interface Report {
  locale: Locale
  scenario: Scenario
  results: Result[]
  conversions: Conversion[]
  tracking?: { entries: Entry[]; cutoff: string; start: string; balances: {debtId:string; confirmed:boolean; due:bigint}[] }
}

function field(value: string | number): string {
  const text = String(value)
  const safe = /^\s*[=+@\-＝＋＠－]/u.test(text) || /^[\t\r\n]/.test(text) ? "'" + text : text
  return '"' + safe.replace(/"/g, '""') + '"'
}

export function csv(kind: DocumentType, {scenario: s, results, locale, conversions, tracking}: Report) {
  const t = copy[locale]
  const labels = trackingCopy[locale]
  const amount = (n: bigint) => decimal(n, s.currency)
  const names = new Map(s.debts.map(d => [d.id, d.name]))
  const lines: string[] = []
  function append(...cells: (string | number)[]) { lines.push(cells.map(field).join(',')) }
  if (kind === 'comparison') {
    append(t.strategy, t.currency, t.status, t.months, t.payoff, t.totalInterest, t.first, t.date, t.partial, t.start, t.until, t.extra, t.threshold, t.rulesLabel)
    for (const r of results) {
      append(t[r.strategy], s.currency, t[r.status], r.payoff ? r.months.length : '', r.payoff ?? '',
        r.payoff ? amount(r.interest) : '', names.get(r.first?.id ?? '') ?? '', r.first?.date ?? '',
        amount(r.interest), s.start, s.end, amount(s.extra), amount(s.threshold), r.negative ? t.negative : '')
    }
  } else {
    append(t.strategy, t.currency, t.date, t.debt, t.starting, t.interest, t.payment, t.closing, t.status)
    for (const r of results) {
      for (const m of r.months) for (const row of m.rows) {
        if (row.opening > 0n) append(t[r.strategy], s.currency, m.date, names.get(row.id) ?? '', amount(row.opening),
          amount(row.interest), amount(row.payment), amount(row.closing), row.closing > row.opening ? t.negative : '')
      }
      if (!r.payoff) append(t[r.strategy], s.currency, '', '', '', '', '', '', t[r.status])
    }
  }
  append()
  if (tracking) {
    append(labels.adjusted, labels.asOf, tracking.cutoff, t.start, tracking.start)
    append(labels.asRecorded)
    append(labels.payments)
    append(t.date, t.debt, t.currency, t.payment, labels.confirmed)
    for (const e of [...tracking.entries].sort((a,b) => a.date.localeCompare(b.date))) {
      append(e.date, names.get(e.debtId) ?? '', s.currency, amount(e.amount), e.confirmed === undefined ? '' : amount(e.confirmed))
    }
    append(t.debt, t.currency, t.balance, t.status, labels.due)
    for (const row of tracking.balances) {
      const d = s.debts.find(d => d.id === row.debtId)!
      append(d.name, s.currency, amount(d.balance), row.confirmed ? labels.confirmed : labels.estimated, amount(row.due))
    }
    append()
  }
  append(t.debt, t.currency, t.starting, t.apr, t.minimum)
  for (const d of s.debts) append(d.name, s.currency, amount(d.balance), d.apr, amount(d.minimum))
  append(t.start, t.until, t.currency, t.extra, t.threshold)
  append(s.start, s.end, s.currency, amount(s.extra), amount(s.threshold))
  if (conversions.length) {
    append(t.converted, t.rate, t.date, t.source)
    for (const fx of conversions) append(fx.from + ' → ' + fx.to, fx.rate, fx.date, fx.source)
  }
  append(t.rulesLabel)
  const rules = tracking ? [labels.assumptions,labels.budget,labels.precision,...t.rules.slice(2)] : t.rules
  for (const rule of rules) append(rule)
  append(t.notice)
  append('DebtRelay · Yediel Cojuc')
  return '\uFEFF' + lines.join('\r\n') + '\r\n'
}

export function download(kind: DocumentType, report: Report) {
  const data = new Blob([csv(kind, report)], {type: 'text/csv;charset=utf-8'})
  const url = URL.createObjectURL(data)
  const link = document.createElement('a')
  const suffix = report.tracking ? '-' + report.tracking.cutoff : ''
  link.download = ['DebtRelay', copy[report.locale][kind], report.scenario.currency].join('-') + suffix + '.csv'
  link.href = url
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url))
}
