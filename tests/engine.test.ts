import { describe, expect, it } from 'vitest'
import { simulate } from '../src/engine'
import type { Debt, Scenario, Strategy } from '../src/types'

function debt(
  id: string,
  balance: bigint,
  apr: string,
  minimum: bigint,
  currency = 'USD',
): Debt {
  return { id, name: id, currency, balance, apr, minimum }
}

function scenario(overrides: Partial<Scenario> = {}): Scenario {
  return {
    currency: 'USD',
    debts: [],
    extra: 0n,
    threshold: 0n,
    start: '2024-01-01',
    end: '2024-12-01',
    ...overrides,
  }
}

function run(debts: Debt[], strategy: Strategy, extra = 0n, end = '2024-12-01') {
  return simulate(scenario({ debts, extra, end }), strategy)
}

describe('simulate', () => {
  it('applies monthly interest before payment and conserves bigint minor units', () => {
    const result = run([debt('card', 1000n, '12', 110n)], 'avalanche', 0n, '2024-01-01')

    expect(result.status).toBe('horizon')
    expect(result.months[0]?.rows[0]).toEqual({
      id: 'card', opening: 1000n, interest: 10n, payment: 110n, closing: 900n,
    })
    expect(result.interest).toBe(10n)
  })

  it('rounds an exact half unit upward', () => {
    const result = run([debt('half', 50n, '12', 1n)], 'snowball', 0n, '2024-01-01')
    const row = result.months[0]?.rows[0]

    expect(row?.interest).toBe(1n)
    expect(row?.closing).toBe(50n)
    expect(result.negative).toBe(false)
  })

  it('pays a zero-percent debt to its exact payoff month', () => {
    const result = run([debt('zero-rate', 1000n, '0', 100n)], 'avalanche', 0n, '2024-10-01')

    expect(result.status).toBe('paid')
    expect(result.interest).toBe(0n)
    expect(result.months).toHaveLength(10)
    expect(result.first).toEqual({ id: 'zero-rate', date: '2024-10-01' })
    expect(result.payoff).toBe('2024-10-01')
  })

  it('uses capture order after equal snowball balances and rates', () => {
    const result = run([
      debt('first', 100n, '0', 0n),
      debt('second', 100n, '0', 0n),
    ], 'snowball', 10n, '2024-01-01')

    expect(result.months[0]?.rows.map((row) => row.payment)).toEqual([10n, 0n])
  })

  it('breaks snowball balance ties with the higher rate', () => {
    const result = run([
      debt('lower-rate', 100n, '0', 0n),
      debt('higher-rate', 100n, '1', 0n),
    ], 'snowball', 10n, '2024-01-01')

    expect(result.months[0]?.rows.map((row) => row.payment)).toEqual([0n, 10n])
  })

  it('breaks avalanche rate ties with the lower balance, then capture order', () => {
    const result = run([
      debt('larger', 300n, '12', 0n),
      debt('smaller-first', 200n, '12', 0n),
      debt('smaller-second', 200n, '12', 0n),
    ], 'avalanche', 50n, '2024-01-01')

    expect(result.months[0]?.rows.map((row) => row.payment)).toEqual([0n, 50n, 0n])
  })

  it('reassigns a capped minimum and extra in the same month, then carries the fixed budget', () => {
    const result = run([
      debt('small', 30n, '0', 50n),
      debt('large', 200n, '0', 10n),
    ], 'snowball', 20n, '2024-03-01')

    expect(result.status).toBe('paid')
    expect(result.months.map((month) => month.rows.map((row) => row.payment))).toEqual([
      [30n, 50n],
      [0n, 80n],
      [0n, 70n],
    ])
    expect(result.months.map((month) => month.rows[1]?.closing)).toEqual([150n, 70n, 0n])
    expect(result.payoff).toBe('2024-03-01')
  })

  it('selects only the smallest hybrid candidate and switches to avalanche in that month', () => {
    const result = simulate(scenario({
      debts: [
        debt('hybrid-target', 100n, '0', 100n),
        debt('other-small', 120n, '0', 0n),
        debt('avalanche-target', 500n, '24', 0n),
      ],
      extra: 100n,
      threshold: 130n,
      end: '2024-01-01',
    }), 'hybrid')

    expect(result.months[0]?.rows.map((row) => row.payment)).toEqual([100n, 0n, 100n])
    expect(result.months[0]?.rows.map((row) => row.closing)).toEqual([0n, 120n, 410n])
  })

  it('returns budget for negative extra', () => {
    const result = simulate(scenario({ debts: [debt('one', 100n, '0', 10n)], extra: -1n }), 'snowball')

    expect(result.status).toBe('budget')
    expect(result.months).toEqual([])
    expect(result.payoff).toBeNull()
  })

  it('flags negative amortization and diagnoses an individual debt that cannot shrink', () => {
    const result = run([debt('growing', 1000n, '1200', 10n)], 'avalanche', 0n, '2024-12-01')

    expect(result.status).toBe('insufficient')
    expect(result.months).toHaveLength(1)
    expect(result.months[0]?.rows[0]?.closing).toBe(1990n)
    expect(result.negative).toBe(true)
    expect(result.payoff).toBeNull()
  })

  it('detects a fixed point when minimums only cover interest', () => {
    const result = run([
      debt('one', 1000n, '12', 10n),
      debt('two', 1000n, '12', 10n),
    ], 'avalanche', 0n, '9999-12-31')

    expect(result.status).toBe('insufficient')
    expect(result.months).toHaveLength(1)
    expect(result.months[0]?.rows.map((row) => row.closing)).toEqual([1000n, 1000n])
    expect(result.negative).toBe(false)
  })

  it('detects non-amortization when all minimums are below interest and there is no extra', () => {
    const result = run([
      debt('one', 1000n, '12', 5n),
      debt('two', 1000n, '12', 5n),
      debt('three', 1000n, '12', 5n),
    ], 'avalanche', 0n, '9999-12-31')

    expect(result.status).toBe('insufficient')
    expect(result.months).toHaveLength(1)
    expect(result.months[0]?.rows.map((row) => row.closing)).toEqual([1005n, 1005n, 1005n])
    expect(result.negative).toBe(true)
  })

  it('does not declare insufficiency when a paid debt releases minimum budget', () => {
    const result = run([
      debt('released', 50n, '0', 100n),
      debt('remaining', 10000n, '7.2', 0n),
    ], 'avalanche', 0n, '2024-02-01')

    expect(result.status).toBe('horizon')
    expect(result.months[0]?.rows.map((row) => row.closing)).toEqual([0n, 10010n])
    expect(result.months[1]?.rows[1]?.closing).toBe(9970n)
    expect(result.negative).toBe(true)
  })

  it('treats KWD amounts as thousand-unit minor amounts', () => {
    const result = simulate(scenario({
      currency: 'KWD',
      debts: [debt('kwd', 1000n, '12', 110n, 'KWD')],
      end: '2024-01-01',
    }), 'avalanche')

    expect(result.months[0]?.rows[0]?.interest).toBe(10n)
    expect(result.months[0]?.rows[0]?.closing).toBe(900n)
  })

  it('uses inclusive monthly horizons and recovers the original day after a short month', () => {
    const result = simulate(scenario({
      debts: [debt('long', 1000n, '0', 1n)],
      start: '2024-01-31',
      end: '2024-03-31',
    }), 'snowball')

    expect(result.status).toBe('horizon')
    expect(result.months.map((month) => month.date)).toEqual([
      '2024-01-31', '2024-02-29', '2024-03-31',
    ])
  })

  it('accepts the default maximum end date and stops at the four-digit ISO boundary', () => {
    const input = scenario({
      debts: [debt('boundary', 2n, '0', 0n)],
      extra: 1n,
      start: '9999-12-31',
    })
    const withoutEnd = { ...input, end: undefined } as unknown as Scenario
    const result = simulate(withoutEnd, 'snowball')

    expect(result.status).toBe('horizon')
    expect(result.months.map((month) => month.date)).toEqual(['9999-12-31'])
    expect(result.payoff).toBeNull()
  })

  it('returns invalid and mixed statuses without fabricating dates', () => {
    const invalid = simulate(scenario({
      debts: [debt('bad-date', 100n, '0', 10n)],
      start: '2024-02-30',
    }), 'snowball')
    const mixed = simulate(scenario({
      debts: [debt('usd', 100n, '0', 10n), debt('cad', 100n, '0', 10n, 'CAD')],
    }), 'snowball')

    expect(invalid.status).toBe('invalid')
    expect(invalid.months).toEqual([])
    expect(invalid.first).toBeNull()
    expect(invalid.payoff).toBeNull()
    expect(mixed.status).toBe('mixed')
    expect(mixed.months).toEqual([])
    expect(mixed.payoff).toBeNull()
  })

  it('reconciles every month and the total reported interest', () => {
    const result = run([
      debt('one', 500n, '12', 50n),
      debt('two', 250n, '24', 25n),
    ], 'avalanche', 25n, '2024-12-01')

    const calculatedInterest = result.months.reduce((sum, month) => {
      const rowInterest = month.rows.reduce((rowSum, row) => rowSum + row.interest, 0n)
      expect(month.balance).toBe(month.rows.reduce((balance, row) => balance + row.closing, 0n))
      for (const row of month.rows) {
        expect(row.opening + row.interest - row.payment).toBe(row.closing)
      }
      return sum + rowInterest
    }, 0n)

    expect(result.interest).toBe(calculatedInterest)
  })
})
