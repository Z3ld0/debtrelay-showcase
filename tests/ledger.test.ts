import { describe, expect, it } from 'vitest'
import { reconcile, type Entry, type Ledger } from '../src/ledger'
import type { Debt, Scenario, Strategy } from '../src/types'

function debt(id: string, balance: bigint, apr = '0', minimum = 100n, currency = 'USD'): Debt {
  return { id, name: id, currency, balance, apr, minimum }
}

function scenario(overrides: Partial<Scenario> = {}): Scenario {
  return {
    currency: 'USD',
    debts: [debt('card', 1000n, '0', 100n)],
    extra: 0n,
    threshold: 0n,
    start: '2024-01-15',
    end: '2024-06-15',
    ...overrides,
  }
}

function entry(id: string, debtId: string, date: string, amount: bigint, confirmed?: bigint): Entry {
  return confirmed === undefined
    ? { id, debtId, date, amount }
    : { id, debtId, date, amount, confirmed }
}

function success(ledger: Ledger): asserts ledger is Extract<Ledger, {error: null}> {
  if (ledger.error !== null) throw new Error('Expected a reconciled ledger, got ' + ledger.error)
}

function resultFor(ledger: Extract<Ledger, {error: null}>, strategy: Strategy) {
  const result = ledger.results.find((item) => item.strategy === strategy)
  if (!result) throw new Error('Missing ' + strategy + ' result')
  return result
}

describe('reconcile', () => {
  it('reconciles a partial payment, keeps the cutoff balance, then projects the rest without duplicate interest', () => {
    const source = scenario({
      debts: [debt('card', 1000n, '12', 100n)],
      extra: 50n,
    })
    const original = structuredClone(source)
    const ledger = reconcile(source, [entry('partial', 'card', '2024-01-10', 30n)])

    success(ledger)
    expect(ledger.cutoff).toBe('2024-01-10')
    expect(ledger.balances).toEqual([{
      debtId: 'card', balance: 980n, confirmed: false, paid: 30n, due: 70n,
    }])
    expect(ledger.remaining).toBe(120n)
    expect(ledger.scenario.start).toBe('2024-01-15')
    expect(ledger.scenario.debts[0]?.balance).toBe(980n)
    const avalanche = resultFor(ledger, 'avalanche')
    expect(avalanche.months[0]?.date).toBe('2024-01-15')
    expect(avalanche.months[0]?.rows[0]).toEqual({
      id: 'card', opening: 980n, interest: 0n, payment: 120n, closing: 860n,
    })
    expect(avalanche.months[1]?.date).toBe('2024-02-15')
    expect(avalanche.months[1]?.rows[0]?.interest).toBe(9n)
    expect(source).toEqual(original)
  })

  it('preserves other debts minimums after multiple cutoff payments', () => {
    const ledger = reconcile(scenario({
      debts: [debt('a', 500n, '0', 100n), debt('b', 1000n, '0', 80n)],
      extra: 50n,
    }), [
      entry('b-payment', 'b', '2024-01-15', 50n),
      entry('a-payment', 'a', '2024-01-15', 200n),
    ])

    success(ledger)
    expect(ledger.balances).toEqual([
      { debtId: 'a', balance: 300n, confirmed: false, paid: 200n, due: 0n },
      { debtId: 'b', balance: 950n, confirmed: false, paid: 50n, due: 30n },
    ])
    expect(ledger.remaining).toBe(30n)
    for (const strategy of ['snowball', 'avalanche', 'hybrid'] as const) {
      const month = resultFor(ledger, strategy).months[0]
      expect(month?.rows.map((row) => row.payment)).toEqual([0n, 30n])
      expect(month?.date).toBe('2024-01-15')
    }
  })

  it('uses a confirmed post-payment balance as the replacement balance', () => {
    const ledger = reconcile(scenario({
      debts: [debt('card', 1000n, '12', 100n)],
    }), [entry('confirmed', 'card', '2024-01-20', 100n, 700n)])

    success(ledger)
    expect(ledger.balances[0]).toEqual({
      debtId: 'card', balance: 700n, confirmed: true, paid: 100n, due: 0n,
    })
    expect(ledger.scenario.start).toBe('2024-02-15')
    const result = resultFor(ledger, 'snowball')
    expect(result.months[0]?.rows[0]?.interest).toBe(7n)
    expect(result.months[0]?.rows[0]?.closing).toBe(607n)
  })

  it('uses the cutoff date for the remaining payment and recovers the original day next month', () => {
    const ledger = reconcile(scenario({
      debts: [debt('card', 1000n, '0', 100n)],
      start: '2024-01-31',
      end: '2024-04-30',
    }), [entry('partial', 'card', '2024-02-15', 50n)])

    success(ledger)
    expect(ledger.scenario.start).toBe('2024-02-29')
    const result = resultFor(ledger, 'avalanche')
    expect(result.months.slice(0, 3).map((month) => month.date)).toEqual([
      '2024-02-29', '2024-03-31', '2024-04-30',
    ])
    expect(result.months[0]?.rows[0]?.interest).toBe(0n)
    expect(result.months[0]?.rows[0]?.payment).toBe(50n)
  })

  it('applies same-day entries in registration order and uses the last operation confirmation', () => {
    const ledger = reconcile(scenario({
      debts: [debt('a', 100n, '0', 100n), debt('b', 100n, '0', 100n)],
    }), [
      entry('confirm-a', 'a', '2024-01-15', 40n, 60n),
      entry('later-a', 'a', '2024-01-15', 10n),
    ])

    success(ledger)
    expect(ledger.balances[0]).toEqual({
      debtId: 'a', balance: 50n, confirmed: false, paid: 50n, due: 50n,
    })
    expect(ledger.remaining).toBe(150n)
    const result = resultFor(ledger, 'snowball')
    expect(result.first).toEqual({ id: 'a', date: '2024-01-15' })
    expect(result.payoff).toBe('2024-01-15')
  })

  it('allows an over-estimate payment only with a confirmed replacement balance', () => {
    const source = scenario({ debts: [debt('card', 100n, '0', 100n)] })
    expect(reconcile(source, [entry('too-much', 'card', '2024-01-15', 101n)]))
      .toEqual({ error: 'excess' })

    const ledger = reconcile(source, [entry('settled', 'card', '2024-01-15', 101n, 0n)])
    success(ledger)
    expect(ledger.balances[0]?.balance).toBe(0n)
    expect(ledger.remaining).toBe(0n)
    expect(ledger.results.map((result) => result.strategy)).toEqual(['snowball', 'avalanche', 'hybrid'])
    expect(ledger.results.every((result) => result.status === 'paid' && result.first === null)).toBe(true)
  })

  it('rejects payments against a zero balance even with confirmation', () => {
    const ledger = reconcile(scenario({ debts: [debt('paid', 0n, '0', 100n)] }), [
      entry('impossible', 'paid', '2024-01-15', 1n, 0n),
    ])
    expect(ledger).toEqual({ error: 'excess' })
  })

  it('validates real dates, exact end boundary, and allows an early date in the initial month', () => {
    expect(reconcile(scenario(), [entry('bad', 'card', '2024-02-30', 1n)]))
      .toEqual({ error: 'date' })
    expect(reconcile(scenario(), [entry('early', 'card', '2023-12-31', 1n)]))
      .toEqual({ error: 'date' })
    expect(reconcile(scenario({ end: '2024-01-20', extra: 100n }), [
      entry('end-day', 'card', '2024-01-20', 100n),
    ])).toMatchObject({ error: null, cutoff: '2024-01-20', scenario: { start: '2024-01-20' } })
    expect(reconcile(scenario({ end: '2024-01-20' }), [
      entry('after-end', 'card', '2024-01-21', 1n),
    ])).toEqual({ error: 'date' })
  })

  it('rejects repeated entry IDs and repeated debt, amount, date operations', () => {
    const source = scenario()
    expect(reconcile(source, [
      entry('same', 'card', '2024-01-15', 10n),
      entry('same', 'card', '2024-01-16', 11n),
    ])).toEqual({ error: 'duplicate' })
    expect(reconcile(source, [
      entry('first', 'card', '2024-01-15', 10n),
      entry('second', 'card', '2024-01-15', 10n),
    ])).toEqual({ error: 'duplicate' })
  })

  it('rejects invalid amounts, negative confirmed balances, and unknown debts', () => {
    expect(reconcile(scenario(), [entry('zero', 'card', '2024-01-15', 0n)]))
      .toEqual({ error: 'amount' })
    expect(reconcile(scenario(), [entry('negative-confirmed', 'card', '2024-01-15', 1n, -1n)]))
      .toEqual({ error: 'balance' })
    expect(reconcile(scenario(), [entry('unknown', 'missing', '2024-01-15', 1n)]))
      .toEqual({ error: 'debt' })
  })

  it('reapplies monthly interest once per calendar month and recalculates after removing an entry', () => {
    const source = scenario({ debts: [debt('card', 1000n, '12', 100n)] })
    const records = [
      entry('jan', 'card', '2024-01-15', 100n),
      entry('feb', 'card', '2024-02-01', 100n),
    ]
    const full = reconcile(source, records)
    const afterRemoval = reconcile(source, records.slice(0, 1))

    success(full)
    success(afterRemoval)
    expect(full.cutoff).toBe('2024-02-01')
    expect(full.balances[0]?.balance).toBe(819n)
    expect(full.balances[0]?.paid).toBe(100n)
    expect(full.scenario.start).toBe('2024-03-15')
    expect(afterRemoval.balances[0]?.balance).toBe(910n)
    expect(afterRemoval.scenario.start).toBe('2024-02-15')
    expect(source.debts[0]?.balance).toBe(1000n)
    expect(source.start).toBe('2024-01-15')
    expect(records).toHaveLength(2)
  })

  it('handles zero-percent JPY and three-decimal KWD amounts without conversion', () => {
    const jpy = reconcile(scenario({
      currency: 'JPY',
      debts: [debt('yen', 1000n, '0', 100n, 'JPY')],
    }), [entry('yen-payment', 'yen', '2024-01-15', 100n)])
    const kwd = reconcile(scenario({
      currency: 'KWD',
      debts: [debt('dinar', 1000n, '12', 110n, 'KWD')],
    }), [entry('dinar-payment', 'dinar', '2024-01-15', 110n)])

    success(jpy)
    success(kwd)
    expect(jpy.balances[0]?.balance).toBe(900n)
    expect(kwd.balances[0]?.balance).toBe(900n)
    expect(kwd.results[0]?.months[0]?.rows[0]?.interest).toBe(9n)
  })

  it('keeps the cutoff valid at the four-digit date boundary with no later payment month', () => {
    const ledger = reconcile(scenario({
      debts: [debt('last', 100n, '0', 50n)],
      start: '9999-12-31',
      end: '9999-12-31',
    }), [entry('final', 'last', '9999-12-31', 50n)])

    success(ledger)
    expect(ledger.cutoff).toBe('9999-12-31')
    expect(ledger.scenario.start).toBe('9999-12-31')
    expect(resultFor(ledger, 'avalanche').status).toBe('horizon')
    expect(resultFor(ledger, 'avalanche').months).toEqual([])
  })

  it('excludes debt already paid at cutoff from the first future payoff', () => {
    const ledger = reconcile(scenario({
      debts: [debt('already-paid', 100n, '0', 100n), debt('future', 100n, '0', 100n)],
    }), [entry('settled-at-cutoff', 'already-paid', '2024-01-15', 100n, 0n)])

    success(ledger)
    const result = resultFor(ledger, 'hybrid')
    expect(result.first).toEqual({ id: 'future', date: '2024-01-15' })
    expect(result.payoff).toBe('2024-01-15')
  })
})
