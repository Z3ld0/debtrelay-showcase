import { isValidISODate, monthlyDate, selectHybridTargetId, simulate } from './engine'
import type { Report } from './export'
import type { Month, Payment, Result, Scenario, Strategy } from './types'

export type Windfall =
  | {error: 'amount' | 'date' | 'plan'}
  | {
    error: null
    base: Result
    choices: {
      debtId: string
      applied: bigint
      leftover: bigint
      result: Result
      interestSaved: bigint | null
      monthsSaved: number | null
    }[]
  }

interface PartialFirstMonth {
  skipFirstMonthInterest: true
  firstMonthMinimums: bigint[]
  firstMonthBudget: bigint
}

interface PlanConfig {
  anchor: string
  partial?: PartialFirstMonth
}

interface Replay {
  months: Month[]
  balances: bigint[]
  interest: bigint
}

function fail(error: Exclude<Windfall['error'], null>): Windfall {
  return {error}
}

function monthIndex(date: string): number {
  const year = Number(date.slice(0, 4))
  const month = Number(date.slice(5, 7))
  return (year - 1) * 12 + month - 1
}

function minimum(left: bigint, right: bigint): bigint {
  return left < right ? left : right
}

function planConfig(report: Report, base: Result): PlanConfig | null {
  const {scenario: s, tracking} = report
  const anchor = tracking?.start ?? s.start
  if (!isValidISODate(anchor)) return null
  if (!tracking) return {anchor}
  if (!isValidISODate(tracking.cutoff) || !Array.isArray(tracking.entries) || !Array.isArray(tracking.balances)) return null

  const firstMonth = base.months[0]
  if (!firstMonth || firstMonth.date !== s.start || firstMonth.date.slice(0, 7) !== tracking.cutoff.slice(0, 7)) {
    return {anchor}
  }

  const dueByDebt = new Map(tracking.balances.map((balance) => [balance.debtId, balance.due]))
  const firstMonthMinimums = s.debts.map((debt) => dueByDebt.get(debt.id))
  if (firstMonthMinimums.some((amount) => typeof amount !== 'bigint' || amount < 0n)) return null
  const pendingMinimums = firstMonthMinimums.reduce<bigint>((sum, amount) => sum + (amount ?? 0n), 0n)
  const paidInCutoffMonth = tracking.entries.reduce((sum, entry) =>
    entry.date.slice(0, 7) === tracking.cutoff.slice(0, 7) ? sum + entry.amount : sum, 0n)
  const monthlyBudget = s.debts.reduce((sum, debt) => sum + debt.minimum, 0n) + s.extra
  const budgetAfterEntries = monthlyBudget - paidInCutoffMonth
  const firstMonthBudget = pendingMinimums > budgetAfterEntries ? pendingMinimums : budgetAfterEntries

  return {
    anchor,
    partial: {
      skipFirstMonthInterest: true,
      firstMonthMinimums: firstMonthMinimums.map((amount) => amount ?? 0n),
      firstMonthBudget,
    },
  }
}

function replayToDate(s: Scenario, strategy: Strategy, date: string, config: PlanConfig): Replay | null {
  const balances = s.debts.map((debt) => debt.balance)
  if (date < s.start) return {months: [], balances, interest: 0n}

  const replayScenario = {...s, end: date}
  const options = {
    monthlyAnchor: config.anchor,
    continueAfterInsufficient: true,
    ...(config.partial ?? {}),
  }
  const replay = simulate(replayScenario, strategy, options)
  if (replay.status === 'invalid' || replay.status === 'mixed' || replay.status === 'budget') return null

  const indexById = new Map(s.debts.map((debt, index) => [debt.id, index]))
  for (const month of replay.months) {
    for (const row of month.rows) {
      const index = indexById.get(row.id)
      if (index !== undefined) balances[index] = row.closing
    }
  }
  return {months: replay.months, balances, interest: replay.interest}
}

function nextPaymentDate(
  report: Report,
  base: Result,
  config: PlanConfig,
  date: string,
  exactPaymentDate: boolean,
): string | null {
  if (base.months.length === 0) return null
  const s = report.scenario
  if (!exactPaymentDate && date < s.start) return s.start
  const offset = monthIndex(date) - monthIndex(config.anchor)
  if (offset < 0) return null
  if (exactPaymentDate) return monthlyDate(config.anchor, offset + 1)
  const scheduledInMonth = monthlyDate(config.anchor, offset)
  if (scheduledInMonth && scheduledInMonth > date) return scheduledInMonth
  return monthlyDate(config.anchor, offset + 1)
}

function firstPayoff(months: Month[]): Result['first'] {
  for (const month of months) {
    const row = month.rows.find((payment) => payment.opening > 0n && payment.closing === 0n)
    if (row) return {id: row.id, date: month.date}
  }
  return null
}

function payoffDate(months: Month[]): string | null {
  return months.find((month) => month.balance === 0n)?.date ?? null
}

function calendarMonthsApart(left: string, right: string): number {
  return monthIndex(left) - monthIndex(right)
}

function scenarioIsUsable(report: Report, base: Result): boolean {
  const s = report.scenario
  if (!s || !Array.isArray(s.debts) || !isValidISODate(s.start) || !isValidISODate(s.end) || s.start > s.end) return false
  if (!base || base.status === 'invalid' || base.status === 'mixed' || base.status === 'budget') return false
  const ids = new Set<string>()
  for (const debt of s.debts) {
    if (!debt || typeof debt.id !== 'string' || ids.has(debt.id)) return false
    ids.add(debt.id)
  }
  if (report.tracking && report.tracking.cutoff > s.end) return false
  return true
}

function windfallResult(
  report: Report,
  strategy: Strategy,
  base: Result,
  date: string,
  debtIndex: number,
  amount: bigint,
  replay: Replay,
  config: PlanConfig,
  originalHybridTarget: string | null,
): {result: Result; applied: bigint; leftover: bigint} | null {
  const s = report.scenario
  const debt = s.debts[debtIndex]
  const balance = replay.balances[debtIndex]
  if (!debt || balance === undefined || balance <= 0n) return null
  const applied = minimum(amount, balance)
  const leftover = amount - applied
  const prefixFirst = firstPayoff(replay.months)
  const afterBalances = replay.balances.slice()
  afterBalances[debtIndex] = balance - applied
  const months = replay.months.slice()
  const exactMonthIndex = months.findIndex((month) => month.date === date)

  if (exactMonthIndex >= 0) {
    const month = months[exactMonthIndex]
    if (!month) return null
    let found = false
    const rows = month.rows.map((row) => {
      if (row.id !== debt.id) return row
      found = true
      return {...row, payment: row.payment + applied, closing: row.closing - applied}
    })
    if (!found) return null
    months[exactMonthIndex] = {...month, rows, balance: month.balance - applied}
  } else {
    const rows: Payment[] = s.debts.map((item, index) => {
      const opening = replay.balances[index] ?? 0n
      const payment = index === debtIndex ? applied : 0n
      return {id: item.id, opening, interest: 0n, payment, closing: opening - payment}
    })
    months.push({date, rows, balance: rows.reduce((sum, row) => sum + row.closing, 0n)})
  }

  let future: Result | null = null
  if (!afterBalances.every((amountAtCutoff) => amountAtCutoff === 0n)) {
    const nextDate = nextPaymentDate(report, base, config, date, exactMonthIndex >= 0)
    if (nextDate && nextDate <= s.end) {
      const futureScenario: Scenario = {
        ...s,
        start: nextDate,
        debts: s.debts.map((item, index) => ({...item, balance: afterBalances[index] ?? item.balance})),
      }
      const usePartial = config.partial && nextDate === s.start
      const targetId = strategy === 'hybrid'
        ? originalHybridTarget && afterBalances[s.debts.findIndex((item) => item.id === originalHybridTarget)]! > 0n
          ? originalHybridTarget
          : null
        : undefined
      future = simulate(futureScenario, strategy, {
        monthlyAnchor: config.anchor,
        ...(usePartial ? config.partial : {}),
        ...(strategy === 'hybrid' ? {hybridTargetId: targetId} : {}),
      })
    }
  }

  const allMonths = [...months, ...(future?.months ?? [])]
  const payoff = payoffDate(allMonths)
  const status = payoff ? 'paid' : future?.status ?? 'horizon'
  const interest = replay.interest + (future?.interest ?? 0n)
  const negative = allMonths.some((month) => month.rows.some((row) => row.closing > row.opening))
  const first = prefixFirst ?? (afterBalances[debtIndex] === 0n
    ? {id: debt.id, date}
    : firstPayoff(future?.months ?? []))
  return {
    applied,
    leftover,
    result: {
      strategy,
      status,
      months: allMonths,
      interest,
      first,
      payoff: status === 'paid' ? payoff : null,
      negative,
    },
  }
}

export function compareWindfall(report: Report, strategy: Strategy, amount: bigint, date: string): Windfall {
  if (typeof amount !== 'bigint' || amount <= 0n) return fail('amount')
  if (typeof date !== 'string' || !isValidISODate(date)) return fail('date')
  if (!report || typeof report !== 'object' || !Array.isArray(report.results)) return fail('plan')

  const base = report.results.find((result) => result?.strategy === strategy)
  if (!base || !scenarioIsUsable(report, base)) return fail('plan')

  const earliest = report.tracking?.cutoff ?? report.scenario.start
  if (!isValidISODate(earliest) || earliest > report.scenario.end || date < earliest || date > report.scenario.end) {
    return fail('date')
  }
  if (report.tracking && !isValidISODate(report.tracking.start)) return fail('plan')

  const config = planConfig(report, base)
  if (!config) return fail('plan')
  const replay = base.months.length === 0
    ? {months: [], balances: report.scenario.debts.map((debt) => debt.balance), interest: 0n}
    : replayToDate(report.scenario, strategy, date, config)
  if (!replay) return fail('plan')

  const choices: Extract<Windfall, {error: null}>['choices'] = []
  const originalHybridTarget = strategy === 'hybrid' ? selectHybridTargetId(report.scenario) : null
  for (let index = 0; index < report.scenario.debts.length; index += 1) {
    if ((replay.balances[index] ?? 0n) <= 0n) continue
    const choice = windfallResult(report, strategy, base, date, index, amount, replay, config, originalHybridTarget)
    if (!choice) return fail('plan')
    const comparable = base.payoff !== null && choice.result.payoff !== null
    choices.push({
      debtId: report.scenario.debts[index]!.id,
      applied: choice.applied,
      leftover: choice.leftover,
      result: choice.result,
      interestSaved: comparable ? base.interest - choice.result.interest : null,
      monthsSaved: comparable ? calendarMonthsApart(base.payoff!, choice.result.payoff!) : null,
    })
  }

  return {error: null, base, choices}
}
