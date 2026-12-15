import { interestFor, isValidISODate, monthlyDate, simulate } from './engine'
import type { Result, Scenario, Strategy } from './types'

export interface Entry {
  id: string
  debtId: string
  date: string
  amount: bigint
  confirmed?: bigint
}

export type Ledger =
  | {error: 'duplicate' | 'amount' | 'balance' | 'date' | 'debt' | 'excess' | 'scenario'}
  | {
    error: null
    cutoff: string
    scenario: Scenario
    results: Result[]
    balances: {debtId: string; balance: bigint; confirmed: boolean; paid: bigint; due: bigint}[]
    remaining: bigint
  }

interface IndexedEntry {
  entry: Entry
  order: number
  debtIndex: number
}

const strategies: Strategy[] = ['snowball', 'avalanche', 'hybrid']

function failure(error: Exclude<Ledger['error'], null>): Ledger {
  return { error }
}

function monthIndex(date: string): number {
  const year = Number(date.slice(0, 4))
  const month = Number(date.slice(5, 7))
  return (year - 1) * 12 + month - 1
}

function validScenario(s: Scenario): boolean {
  if (typeof s !== 'object' || s === null || !Array.isArray(s.debts) ||
      typeof s.start !== 'string' || typeof s.end !== 'string' ||
      !isValidISODate(s.start) || !isValidISODate(s.end) || s.end < s.start) return false

  const seenIds = new Set<string>()
  for (const debt of s.debts) {
    if (!debt || typeof debt.id !== 'string' || seenIds.has(debt.id)) return false
    seenIds.add(debt.id)
  }

  const validation = simulate({ ...s, end: s.start }, 'snowball')
  return validation.status !== 'invalid' && validation.status !== 'mixed' && validation.status !== 'budget'
}

function projectedResult(strategy: Strategy, status: Result['status']): Result {
  return { strategy, status, months: [], interest: 0n, first: null, payoff: null, negative: false }
}

function futureFirst(result: Result): Result['first'] {
  for (const month of result.months) {
    const settled = month.rows.find((row) => row.opening > 0n && row.closing === 0n)
    if (settled) return { id: settled.id, date: month.date }
  }
  return null
}

export function reconcile(s: Scenario, entries: Entry[]): Ledger {
  if (!validScenario(s) || !Array.isArray(entries) || entries.length === 0) return failure('scenario')

  const startMonth = s.start.slice(0, 7)
  const endMonth = s.end.slice(0, 7)
  const debtIndex = new Map(s.debts.map((debt, i) => [debt.id, i]))
  const seenIds = new Set<string>()
  const seenOperations = new Set<string>()
  const indexed: IndexedEntry[] = []

  for (let order = 0; order < entries.length; order += 1) {
    const entry = entries[order]
    if (!entry || typeof entry !== 'object') return failure('scenario')
    if (typeof entry.date !== 'string' || !isValidISODate(entry.date) || entry.date < s.start.slice(0, 7) + '-01' ||
        entry.date > s.end || entry.date.slice(0, 7) < startMonth || entry.date.slice(0, 7) > endMonth) {
      return failure('date')
    }
    if (typeof entry.amount !== 'bigint' || entry.amount <= 0n) return failure('amount')
    if (entry.confirmed !== undefined && (typeof entry.confirmed !== 'bigint' || entry.confirmed < 0n)) {
      return failure('balance')
    }
    if (typeof entry.id !== 'string') return failure('scenario')
    if (seenIds.has(entry.id)) return failure('duplicate')
    seenIds.add(entry.id)
    if (typeof entry.debtId !== 'string' || !debtIndex.has(entry.debtId)) return failure('debt')
    const operationKey = JSON.stringify([entry.debtId, entry.date, entry.amount.toString()])
    if (seenOperations.has(operationKey)) return failure('duplicate')
    seenOperations.add(operationKey)
    indexed.push({entry, order, debtIndex: debtIndex.get(entry.debtId)!})
  }

  indexed.sort((left, right) => left.entry.date < right.entry.date ? -1 :
    left.entry.date > right.entry.date ? 1 : left.order - right.order)
  const cutoff = indexed[indexed.length - 1]!.entry.date
  const cutoffMonth = cutoff.slice(0, 7)
  const cutoffMonthIndex = monthIndex(cutoff)
  const entriesByMonth = new Map<string, IndexedEntry[]>()
  for (const operation of indexed) {
    const month = operation.entry.date.slice(0, 7)
    const monthEntries = entriesByMonth.get(month) ?? []
    monthEntries.push(operation)
    entriesByMonth.set(month, monthEntries)
  }
  const balances = s.debts.map((debt) => debt.balance)
  const paidInCutoff = s.debts.map(() => 0n)
  const lastCutoffConfirmation = s.debts.map((): boolean | undefined => undefined)
  let totalPaidInCutoff = 0n
  const firstOffset = monthIndex(s.start)

  for (let offset = 0; firstOffset + offset <= cutoffMonthIndex; offset += 1) {
    const scheduledDate = monthlyDate(s.start, offset)
    if (!scheduledDate) return failure('scenario')
    const month = scheduledDate.slice(0, 7)
    for (let i = 0; i < balances.length; i += 1) {
      const debt = s.debts[i]
      const balance = balances[i]
      if (!debt || balance === undefined || balance <= 0n) continue
      const interest = interestFor(balance, debt.apr)
      if (interest === null) return failure('scenario')
      balances[i] = balance + interest
    }

    for (const {entry, debtIndex: i} of entriesByMonth.get(month) ?? []) {
      const balance = balances[i]
      if (balance === undefined || balance <= 0n) return failure('excess')
      if (entry.amount > balance && entry.confirmed === undefined) return failure('excess')
      balances[i] = entry.confirmed === undefined ? balance - entry.amount : entry.confirmed
      if (month === cutoffMonth) {
        paidInCutoff[i] = (paidInCutoff[i] ?? 0n) + entry.amount
        lastCutoffConfirmation[i] = entry.confirmed !== undefined
        totalPaidInCutoff += entry.amount
      }
    }
  }

  const minimumDue = s.debts.map((debt, i) => {
    const balance = balances[i] ?? 0n
    const unpaidMinimum = debt.minimum - (paidInCutoff[i] ?? 0n)
    return balance > 0n && unpaidMinimum > 0n
      ? (unpaidMinimum < balance ? unpaidMinimum : balance)
      : 0n
  })
  const pendingMinimumTotal = minimumDue.reduce((sum, amount) => sum + amount, 0n)
  const monthlyBudget = s.debts.reduce((sum, debt) => sum + debt.minimum, 0n) + s.extra
  const allSettledAtCutoff = balances.every((balance) => balance === 0n)
  const budgetAfterEntries = monthlyBudget - totalPaidInCutoff
  const remaining = allSettledAtCutoff
    ? 0n
    : pendingMinimumTotal > budgetAfterEntries ? pendingMinimumTotal : budgetAfterEntries

  const cutoffOffset = cutoffMonthIndex - firstOffset
  const nextDate = monthlyDate(s.start, cutoffOffset + 1)
  const habitualDate = monthlyDate(s.start, cutoffOffset)
  if (!habitualDate) return failure('scenario')
  const sameMonthDate = cutoff > habitualDate ? cutoff : habitualDate
  const sameMonthProjection = !allSettledAtCutoff && remaining > 0n && sameMonthDate <= s.end
  const hasFutureMonth = !allSettledAtCutoff && nextDate !== null && nextDate <= s.end
  const projectionStart = sameMonthProjection ? sameMonthDate : hasFutureMonth ? nextDate : cutoff
  const projectedScenario: Scenario = {
    ...s,
    start: projectionStart,
    debts: s.debts.map((debt, i) => ({...debt, balance: balances[i] ?? debt.balance})),
  }

  const balancesOutput = s.debts.map((debt, i) => ({
    debtId: debt.id,
    balance: balances[i] ?? 0n,
    confirmed: lastCutoffConfirmation[i] === true,
    paid: paidInCutoff[i] ?? 0n,
    due: minimumDue[i] ?? 0n,
  }))

  const results = allSettledAtCutoff
    ? strategies.map((strategy) => ({
      ...projectedResult(strategy, 'paid'),
      payoff: cutoff,
    }))
    : strategies.map((strategy) => {
      if (!sameMonthProjection && !hasFutureMonth) return projectedResult(strategy, 'horizon')
      const options = sameMonthProjection
        ? {
          skipFirstMonthInterest: true,
          firstMonthMinimums: minimumDue,
          firstMonthBudget: remaining,
          monthlyAnchor: s.start,
        }
        : {monthlyAnchor: s.start}
      const result = simulate(projectedScenario, strategy, options)
      const first = futureFirst(result)
      const payoff = result.months.find((month) => month.balance === 0n)?.date ?? null
      return { ...result, first, payoff: result.status === 'paid' ? payoff : null }
    })

  return {
    error: null,
    cutoff,
    scenario: projectedScenario,
    results,
    balances: balancesOutput,
    remaining,
  }
}
