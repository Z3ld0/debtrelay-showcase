import type { Month, Payment, Result, Scenario, Strategy } from './types'

const DEFAULT_END = '9999-12-31'

interface CalendarDate {
  year: number
  month: number
  day: number
}

interface Rate {
  numerator: bigint
  denominator: bigint
}

interface DebtState {
  id: string
  balance: bigint
  initialBalance: bigint
  minimum: bigint
  rate: Rate
  order: number
}

function isStrategy(value: string): value is Strategy {
  return value === 'snowball' || value === 'avalanche' || value === 'hybrid'
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
    return leap ? 29 : 28
  }
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31
}

function parseDate(value: string): CalendarDate | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const year = Number(value.slice(0, 4))
  const month = Number(value.slice(5, 7))
  const day = Number(value.slice(8, 10))
  if (year < 1 || year > 9999 || month < 1 || month > 12) return null
  if (day < 1 || day > daysInMonth(year, month)) return null
  return { year, month, day }
}

function monthIndex(date: CalendarDate): number {
  return (date.year - 1) * 12 + date.month - 1
}

function dateAtMonth(start: CalendarDate, index: number): string {
  const year = Math.floor(index / 12) + 1
  const month = index % 12 + 1
  const day = Math.min(start.day, daysInMonth(year, month))
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function parseRate(value: string): Rate | null {
  const match = /^(0|[1-9]\d*)(?:\.(\d+))?$/.exec(value)
  if (!match) return null
  const fraction = match[2] ?? ''
  return {
    numerator: BigInt(`${match[1]}${fraction}`),
    denominator: 10n ** BigInt(fraction.length),
  }
}

function compareRates(left: Rate, right: Rate): number {
  const leftProduct = left.numerator * right.denominator
  const rightProduct = right.numerator * left.denominator
  if (leftProduct > rightProduct) return 1
  if (leftProduct < rightProduct) return -1
  return 0
}

function roundHalfUp(numerator: bigint, denominator: bigint): bigint {
  const quotient = numerator / denominator
  const remainder = numerator % denominator
  return remainder * 2n >= denominator ? quotient + 1n : quotient
}

function monthlyInterest(balance: bigint, rate: Rate): bigint {
  return roundHalfUp(balance * rate.numerator, rate.denominator * 1200n)
}

export function interestFor(balance: bigint, apr: string): bigint | null {
  const rate = parseRate(apr)
  return rate ? monthlyInterest(balance, rate) : null
}

export function isValidISODate(value: string): boolean {
  return parseDate(value) !== null
}

export function monthlyDate(startText: string, offset: number): string | null {
  const start = parseDate(startText)
  if (!start || !Number.isInteger(offset) || offset < 0) return null
  const index = monthIndex(start) + offset
  if (Math.floor(index / 12) + 1 > 9999) return null
  return dateAtMonth(start, index)
}

function minimum(left: bigint, right: bigint): bigint {
  return left < right ? left : right
}

function emptyResult(strategy: Strategy, status: Result['status']): Result {
  return {
    strategy,
    status,
    months: [],
    interest: 0n,
    first: null,
    payoff: null,
    negative: false,
  }
}

function compareSnowball(left: DebtState, right: DebtState, balances: bigint[]): number {
  const leftBalance = balances[left.order] ?? 0n
  const rightBalance = balances[right.order] ?? 0n
  if (leftBalance < rightBalance) return -1
  if (leftBalance > rightBalance) return 1
  const rateOrder = compareRates(right.rate, left.rate)
  return rateOrder || left.order - right.order
}

function compareAvalanche(left: DebtState, right: DebtState, balances: bigint[]): number {
  const rateOrder = compareRates(right.rate, left.rate)
  if (rateOrder) return rateOrder
  const leftBalance = balances[left.order] ?? 0n
  const rightBalance = balances[right.order] ?? 0n
  if (leftBalance < rightBalance) return -1
  if (leftBalance > rightBalance) return 1
  return left.order - right.order
}

function chooseHybridTarget(states: DebtState[], threshold: bigint): DebtState | null {
  return states
    .filter((state) => state.initialBalance > 0n && state.initialBalance < threshold)
    .sort((left, right) => {
      if (left.initialBalance < right.initialBalance) return -1
      if (left.initialBalance > right.initialBalance) return 1
      return compareAvalanche(left, right, states.map((state) => state.initialBalance))
    })[0] ?? null
}

export function selectHybridTargetId(scenario: Scenario): string | null {
  const states: DebtState[] = []
  for (let order = 0; order < scenario.debts.length; order += 1) {
    const debt = scenario.debts[order]
    const rate = debt ? parseRate(debt.apr) : null
    if (!debt || rate === null) return null
    states.push({
      id: debt.id,
      balance: debt.balance,
      initialBalance: debt.balance,
      minimum: debt.minimum,
      rate,
      order,
    })
  }
  return chooseHybridTarget(states, scenario.threshold)?.id ?? null
}

/** Simulates a fixed monthly budget without mutating the supplied scenario. */
export function simulate(
  scenario: Scenario,
  strategy: Strategy,
  options: {
    skipFirstMonthInterest?: boolean
    firstMonthMinimums?: bigint[]
    firstMonthBudget?: bigint
    monthlyAnchor?: string
    hybridTargetId?: string | null
    continueAfterInsufficient?: boolean
  } = {},
): Result {
  if (!isStrategy(strategy)) return emptyResult(strategy, 'invalid')
  if (typeof scenario !== 'object' || scenario === null || !Array.isArray(scenario.debts)) {
    return emptyResult(strategy, 'invalid')
  }

  if (typeof scenario.currency !== 'string' || scenario.currency.length === 0) {
    return emptyResult(strategy, 'invalid')
  }
  for (const debt of scenario.debts) {
    if (debt === null || typeof debt !== 'object' || typeof debt.currency !== 'string') {
      return emptyResult(strategy, 'invalid')
    }
    if (debt.currency !== scenario.currency) return emptyResult(strategy, 'mixed')
  }

  const startText = scenario.start
  const endText = scenario.end ?? DEFAULT_END
  if (typeof startText !== 'string' || typeof endText !== 'string') {
    return emptyResult(strategy, 'invalid')
  }
  const start = parseDate(startText)
  const monthlyAnchor = options.monthlyAnchor ? parseDate(options.monthlyAnchor) : start
  const end = parseDate(endText)
  if (!start || !monthlyAnchor || !end || endText < startText) return emptyResult(strategy, 'invalid')
  if (typeof scenario.extra !== 'bigint' || typeof scenario.threshold !== 'bigint' || scenario.threshold < 0n) {
    return emptyResult(strategy, 'invalid')
  }

  const states: DebtState[] = []
  let minimumTotal = 0n
  for (let order = 0; order < scenario.debts.length; order += 1) {
    const debt = scenario.debts[order]
    if (!debt || typeof debt.id !== 'string' || typeof debt.balance !== 'bigint' ||
        typeof debt.minimum !== 'bigint' || typeof debt.apr !== 'string' ||
        debt.balance < 0n || debt.minimum < 0n) {
      return emptyResult(strategy, 'invalid')
    }
    const rate = parseRate(debt.apr)
    if (!rate) return emptyResult(strategy, 'invalid')
    states.push({
      id: debt.id,
      balance: debt.balance,
      initialBalance: debt.balance,
      minimum: debt.minimum,
      rate,
      order,
    })
    minimumTotal += debt.minimum
  }

  if (scenario.extra < 0n) return emptyResult(strategy, 'budget')
  const monthlyBudget = minimumTotal + scenario.extra

  if (states.length === 0) return emptyResult(strategy, 'paid')

  const initialZero = states.find((state) => state.balance === 0n)
  let first: Result['first'] = initialZero ? { id: initialZero.id, date: startText } : null
  const allInitiallyPaid = states.every((state) => state.balance === 0n)
  if (allInitiallyPaid) {
    return {
      ...emptyResult(strategy, 'paid'),
      first,
      payoff: startText,
    }
  }

  const hybridTarget = strategy === 'hybrid'
    ? options.hybridTargetId === undefined
      ? chooseHybridTarget(states, scenario.threshold)
      : options.hybridTargetId === null
        ? null
        : states.find((state) => state.id === options.hybridTargetId && state.balance > 0n) ?? null
    : null

  const months: Month[] = []
  let totalInterest = 0n
  let negative = false
  const startMonth = monthIndex(start)
  const endMonth = monthIndex(end)

  for (let index = startMonth; index <= endMonth; index += 1) {
    const date = index === startMonth ? startText : dateAtMonth(monthlyAnchor, index)
    if (date > endText) break

    const openings = states.map((state) => state.balance)
    const firstMonth = index === startMonth
    const skipInterest = options.skipFirstMonthInterest === true && firstMonth
    const interests = states.map((state) => state.balance > 0n && !skipInterest ? monthlyInterest(state.balance, state.rate) : 0n)
    const dueBalances = states.map((state, i) => state.balance + (interests[i] ?? 0n))
    const payments = dueBalances.map((dueBalance, i) => minimum(
      firstMonth ? options.firstMonthMinimums?.[i] ?? states[i]?.minimum ?? 0n : states[i]?.minimum ?? 0n,
      dueBalance,
    ))
    const budgetForMonth = firstMonth ? options.firstMonthBudget ?? monthlyBudget : monthlyBudget
    let funds = budgetForMonth - payments.reduce((sum, payment) => sum + payment, 0n)

    if (strategy === 'hybrid' && hybridTarget && funds > 0n) {
      const targetBalance = dueBalances[hybridTarget.order] ?? 0n
      const targetPaid = payments[hybridTarget.order] ?? 0n
      const targetRemaining = targetBalance - targetPaid
      const extraPayment = minimum(funds, targetRemaining)
      payments[hybridTarget.order] = targetPaid + extraPayment
      funds -= extraPayment
    }

    while (funds > 0n) {
      const remaining = dueBalances.map((due, i) => due - (payments[i] ?? 0n))
      const candidates = states.filter((state) => (remaining[state.order] ?? 0n) > 0n)
      if (candidates.length === 0) break
      candidates.sort((left, right) => strategy === 'snowball'
        ? compareSnowball(left, right, remaining)
        : compareAvalanche(left, right, remaining))
      const target = candidates[0]
      if (!target) break
      const targetRemaining = remaining[target.order] ?? 0n
      const extraPayment = minimum(funds, targetRemaining)
      payments[target.order] = (payments[target.order] ?? 0n) + extraPayment
      funds -= extraPayment
    }

    const rows: Payment[] = states.map((state, i) => {
      const opening = openings[i] ?? 0n
      const interest = interests[i] ?? 0n
      const payment = payments[i] ?? 0n
      const closing = dueBalances[i] !== undefined ? dueBalances[i] - payment : 0n
      if (closing > opening) negative = true
      return { id: state.id, opening, interest, payment, closing }
    })
    const monthBalance = rows.reduce((sum, row) => sum + row.closing, 0n)
    const monthInterest = interests.reduce((sum, value) => sum + value, 0n)
    totalInterest += monthInterest
    months.push({ date, rows, balance: monthBalance })

    if (first === null) {
      const paidIndex = rows.findIndex((row) => row.opening > 0n && row.closing === 0n)
      const paidState = states[paidIndex]
      if (paidState) first = { id: paidState.id, date }
    }

    for (let i = 0; i < states.length; i += 1) {
      const state = states[i]
      const row = rows[i]
      if (state && row) state.balance = row.closing
    }

    if (monthBalance === 0n) {
      return { strategy, status: 'paid', months, interest: totalInterest, first, payoff: date, negative }
    }

    const firstMonthIsPartial = firstMonth && options.firstMonthBudget !== undefined
    if (!firstMonthIsPartial) {
      const cannotAmortizeIndividually = openings.some((opening, i) => {
        return opening > 0n && (interests[i] ?? 0n) >= monthlyBudget
      })
      const noDebtDecreased = rows.every((row) => row.closing >= row.opening)
      const noExtraProgress = scenario.extra === 0n && monthBalance > 0n && noDebtDecreased
      const unchangedBalances = monthBalance > 0n && rows.every((row) => row.opening === row.closing)
      if (!options.continueAfterInsufficient && (cannotAmortizeIndividually || noExtraProgress || unchangedBalances)) {
        return { strategy, status: 'insufficient', months, interest: totalInterest, first, payoff: null, negative }
      }
    }
  }

  return { strategy, status: 'horizon', months, interest: totalInterest, first, payoff: null, negative }
}
