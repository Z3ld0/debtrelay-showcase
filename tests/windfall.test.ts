import {describe, expect, it} from 'vitest'
import {compareWindfall} from '../src/windfall'
import {reconcile} from '../src/ledger'
import {simulate} from '../src/engine'
import type {Entry} from '../src/ledger'
import type {Report} from '../src/export'
import type {Debt, Scenario, Strategy} from '../src/types'

const strategies: Strategy[] = ['snowball', 'avalanche', 'hybrid']

function debt(id: string, balance: bigint, minimum: bigint, apr = '0', currency = 'USD'): Debt {
  return {id, name: id, currency, balance, minimum, apr}
}

function scenario(overrides: Partial<Scenario> = {}): Scenario {
  return {
    currency: 'USD',
    debts: [debt('loan', 500n, 100n)],
    extra: 0n,
    threshold: 0n,
    start: '2026-01-15',
    end: '2026-05-15',
    ...overrides,
  }
}

function reportFor(input: Scenario): Report {
  return {
    locale: 'en-CA',
    scenario: input,
    results: strategies.map((strategy) => simulate(input, strategy)),
    conversions: [],
  }
}

function trackedReport(input: Scenario, entries: Entry[]): Report {
  const ledger = reconcile(input, entries)
  if (ledger.error) throw new Error(`Unexpected ledger error ${ledger.error}`)
  return {
    locale: 'en-CA',
    scenario: ledger.scenario,
    results: ledger.results,
    conversions: [],
    tracking: {
      entries,
      cutoff: ledger.cutoff,
      start: input.start,
      balances: ledger.balances,
    },
  }
}

function choiceOf(result: ReturnType<typeof compareWindfall>, id = 'loan') {
  if (result.error) throw new Error(`Unexpected windfall error ${result.error}`)
  const choice = result.choices.find((item) => item.debtId === id)
  if (!choice) throw new Error(`Missing windfall choice ${id}`)
  return choice
}

describe('compareWindfall', () => {
  it('applies a zero-interest windfall between scheduled payments and reports calendar months saved', () => {
    const report = reportFor(scenario())
    const result = compareWindfall(report, 'snowball', 400n, '2026-02-14')
    const choice = choiceOf(result)

    expect(choice.applied).toBe(400n)
    expect(choice.leftover).toBe(0n)
    expect(choice.result.first).toEqual({id: 'loan', date: '2026-02-14'})
    expect(choice.result.payoff).toBe('2026-02-14')
    expect(choice.interestSaved).toBe(0n)
    expect(choice.monthsSaved).toBe(3)
    expect(choice.result.months.map((month) => month.date)).toEqual(['2026-01-15', '2026-02-14'])
  })

  it('applies the windfall after the regular payment on the same date', () => {
    const result = compareWindfall(reportFor(scenario()), 'snowball', 300n, '2026-02-15')
    const choice = choiceOf(result)
    const february = choice.result.months.at(-1)

    expect(choice.applied).toBe(300n)
    expect(choice.result.payoff).toBe('2026-02-15')
    expect(february?.rows[0]?.payment).toBe(400n)
    expect(february?.rows[0]?.closing).toBe(0n)
    expect(choice.result.months).toHaveLength(2)
  })

  it('applies the windfall after a past scheduled payment when the date is later in the month', () => {
    const result = compareWindfall(reportFor(scenario()), 'snowball', 300n, '2026-02-16')
    const choice = choiceOf(result)

    expect(choice.applied).toBe(300n)
    expect(choice.result.payoff).toBe('2026-02-16')
    expect(choice.result.months.map((month) => month.date)).toEqual(['2026-01-15', '2026-02-15', '2026-02-16'])
  })

  it('keeps the periodic payment first when it settles another debt on the windfall date', () => {
    const input = scenario({
      debts: [debt('captured-first', 200n, 0n), debt('regular-first', 100n, 100n)],
      end: '2026-02-15',
    })
    const result = compareWindfall(reportFor(input), 'snowball', 200n, input.start)
    const choice = choiceOf(result, 'captured-first')

    expect(choice.result.first).toEqual({id: 'regular-first', date: input.start})
    expect(choice.result.payoff).toBe(input.start)
  })

  it('caps the one-off payment at the selected balance and leaves any remainder undistributed', () => {
    const input = scenario({
      debts: [debt('selected', 100n, 0n), debt('other', 200n, 50n)],
      end: '2026-03-15',
    })
    const result = compareWindfall(reportFor(input), 'snowball', 1_000n, input.start)
    const choice = choiceOf(result, 'selected')
    const firstMonth = choice.result.months[0]

    expect(choice.applied).toBe(100n)
    expect(choice.leftover).toBe(900n)
    expect(firstMonth?.rows[1]?.payment).toBe(50n)
    expect(firstMonth?.rows[1]?.closing).toBe(150n)
  })

  it('returns no choices when all debts are already settled', () => {
    const input = scenario({debts: [debt('loan', 0n, 100n)]})
    const result = compareWindfall(reportFor(input), 'snowball', 10n, input.start)

    expect(result.error).toBeNull()
    if (!result.error) expect(result.choices).toEqual([])
  })

  it('compares only open debts around February month-end and the last scheduled payment', () => {
    const report = reportFor(scenario({
      start:'2025-01-31', end:'2025-03-31',
      debts:[debt('closed',100n,100n),debt('loan',300n,100n,'12')],
    }))
    for (const strategy of strategies) {
      const before = compareWindfall(report,strategy,500n,'2025-02-27')
      if (before.error) throw new Error(before.error)
      expect(before.choices.map(c=>c.debtId)).toEqual(['loan'])
      expect(choiceOf(before)).toMatchObject({applied:203n,leftover:297n,interestSaved:2n,monthsSaved:1})
      const onDate = compareWindfall(report,strategy,500n,'2025-02-28')
      expect(choiceOf(onDate)).toMatchObject({applied:5n,leftover:495n,interestSaved:0n,monthsSaved:1})
      const last = choiceOf(compareWindfall(report,strategy,500n,'2025-03-30'))
      expect(last.monthsSaved).toBe(0)
      expect(last.result.payoff).toBe('2025-03-30')
      expect(compareWindfall(report,strategy,500n,'2025-03-31')).toMatchObject({error:null,choices:[]})
    }
  })

  it('leaves payoff savings null when neither result has a comparable payoff date', () => {
    const input = scenario({
      debts: [debt('stalled', 500n, 0n)],
      end: '2026-01-20',
    })
    const choice = choiceOf(compareWindfall(reportFor(input), 'snowball', 10n, '2026-01-16'), 'stalled')

    expect(choice.result.payoff).toBeNull()
    expect(choice.interestSaved).toBeNull()
    expect(choice.monthsSaved).toBeNull()
  })

  it('keeps KWD interest in integer minor units and does not accrue daily interest', () => {
    const input = scenario({
      currency: 'KWD',
      debts: [debt('kwd', 100_000n, 10_000n, '12', 'KWD')],
      end: '2026-03-15',
    })
    const choice = choiceOf(compareWindfall(reportFor(input), 'avalanche', 10_000n, '2026-02-14'), 'kwd')

    expect(choice.applied).toBe(10_000n)
    expect(choice.result.months[0]?.rows[0]?.interest).toBe(1_000n)
    expect(choice.result.months.find((month) => month.date === '2026-02-14')?.rows[0]?.interest).toBe(0n)
    expect(choice.result.months.find((month) => month.date === '2026-02-15')?.rows[0]?.interest).toBe(810n)
  })

  it('keeps JPY amounts integral and applies the one-off after the scheduled payment', () => {
    const input = scenario({
      currency: 'JPY',
      debts: [debt('yen', 1_000n, 100n, '0', 'JPY')],
    })
    const choice = choiceOf(compareWindfall(reportFor(input), 'snowball', 900n, input.start), 'yen')

    expect(choice.applied).toBe(900n)
    expect(choice.result.months[0]?.rows[0]?.payment).toBe(1_000n)
    expect(choice.result.payoff).toBe(input.start)
  })

  it('replays a tracked partial month without adding interest or charging the historical payment twice', () => {
    const input = scenario({
      debts: [debt('loan', 1_000n, 100n, '12')],
      extra: 50n,
      end: '2026-03-15',
    })
    const entries: Entry[] = [{id: 'entry', debtId: 'loan', date: '2026-01-10', amount: 30n}]
    const report = trackedReport(input, entries)
    const choice = choiceOf(compareWindfall(report, 'snowball', 50n, '2026-01-12'))

    expect(report.scenario.start).toBe('2026-01-15')
    expect(choice.applied).toBe(50n)
    expect(choice.result.months[0]?.date).toBe('2026-01-12')
    expect(choice.result.months[0]?.rows[0]?.interest).toBe(0n)
    expect(choice.result.months[1]?.date).toBe('2026-01-15')
    expect(choice.result.months[1]?.rows[0]?.payment).toBe(120n)
    expect(choice.result.months[1]?.rows[0]?.closing).toBe(810n)
    expect(choice.result.months[2]?.rows[0]?.interest).toBe(8n)
  })

  it('does not invent a payment at cutoff when the tracked horizon has no projected month', () => {
    const input = scenario({
      debts: [debt('loan', 500n, 100n, '12')],
      end: '2026-02-14',
    })
    const report = trackedReport(input, [{id: 'entry', debtId: 'loan', date: '2026-02-10', amount: 10n}])
    const choice = choiceOf(compareWindfall(report, 'snowball', 10n, '2026-02-10'))

    expect(report.scenario.start).toBe('2026-02-10')
    expect(report.results[0]?.months).toEqual([])
    expect(choice.result.months).toHaveLength(1)
    expect(choice.result.months[0]?.date).toBe('2026-02-10')
    expect(choice.result.months[0]?.rows[0]?.interest).toBe(0n)
    expect(choice.result.months[0]?.rows[0]?.payment).toBe(10n)
    expect(choice.result.payoff).toBeNull()
  })

  it('preserves the original hybrid target while applying a windfall to another debt', () => {
    const input = scenario({
      debts: [debt('target', 90n, 0n), debt('higher-rate', 300n, 0n, '12')],
      extra: 10n,
      threshold: 100n,
      end: '2026-03-15',
    })
    const choice = choiceOf(compareWindfall(reportFor(input), 'hybrid', 20n, input.start), 'higher-rate')

    expect(choice.result.months[1]?.rows[0]?.id).toBe('target')
    expect(choice.result.months[1]?.rows[0]?.payment).toBe(10n)
    expect(choice.result.months[1]?.rows[1]?.payment).toBe(0n)
  })

  it('does not mutate the report and validates amount, date, and plan failures', () => {
    const report = reportFor(scenario())
    const before = structuredClone(report)
    const first = compareWindfall(report, 'snowball', 50n, '2026-02-14')
    const second = compareWindfall(report, 'snowball', 50n, '2026-02-14')

    expect(first).toEqual(second)
    expect(report).toEqual(before)
    expect(compareWindfall(report, 'snowball', 0n, '2026-02-14')).toEqual({error: 'amount'})
    expect(compareWindfall(report, 'snowball', 10n, '2026-02-30')).toEqual({error: 'date'})
    expect(compareWindfall(report, 'snowball', 10n, '2026-05-16')).toEqual({error: 'date'})
    expect(compareWindfall({...report, results: []}, 'snowball', 10n, '2026-02-14')).toEqual({error: 'plan'})
  })
})
