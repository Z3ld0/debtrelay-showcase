import { describe, it, expect } from 'vitest'
import { convertedBook, newBook, withEntry, withScenario, parseBook, serializeBook } from '../src/book'
import { reconcile } from '../src/ledger'
import { example } from '../src/scenario'
import { csv } from '../src/export'
import { project } from '../src/useReport'

function initialBook() {
  return newBook({...example('CAD'), start:'2025-01-15'},true)
}
const payment = {id:'first',debtId:'card',date:'2025-01-18',amount:4505n,confirmed:802501n}
const fx = {from:'CAD',to:'KWD',rate:'0.25',date:'2025-01-18',source:'Fixture'}

describe('Payment history and the original plan', () => {
  it('keeps a separate original after edits, changes to the extra amount and a conversion', () => {
    const start = initialBook()
    const saved = withEntry(start,payment)
    const changed = withEntry(saved,{...payment,date:'2025-02-12',confirmed:700085n})
    const budget = withScenario(changed,{...changed.scenario,extra:9400n})
    const updated = convertedBook(budget,fx)!
    expect(updated.entries).toEqual([{...payment,date:'2025-02-12',amount:11263n,confirmed:1750213n}])
    expect(updated.original).toEqual({scenario:start.scenario,conversions:[]})
    expect(updated.original?.scenario.debts[0]).not.toBe(start.scenario.debts[0])
    expect(updated.scenario.currency).toBe('KWD')
    expect(saved.entries).toEqual([payment])
    expect(start.entries).toEqual([])
    expect(project(updated.original!.scenario)).toEqual(project(start.scenario))
  })
  it('round-trips local minor units, zeros and reminders and removes only the deleted debt’s records', () => {
    const book = withEntry(initialBook(),{...payment,confirmed:0n})
    book.reminders.push({id:'a',debtId:'car',date:'2025-03-01',time:'10:30',zone:'America/Toronto',alarm:false})
    const restored = parseBook(serializeBook(book))
    expect(restored).toEqual(book)
    const changed = withScenario(restored,{...restored.scenario,debts:restored.scenario.debts.slice(1)})
    expect(changed.entries).toEqual([])
    expect(changed.reminders).toEqual(book.reminders)
    expect(changed.original).toEqual(book.original)
    expect(() => parseBook(serializeBook({...book, entries:[{...payment,amount:-1n}]}))).toThrow()
    expect(() => parseBook(serializeBook({...book, entries:[{...payment,debtId:'missing'}]}))).toThrow()
  })
  it('identifies the cut-off and confirmed balance in both CSV files, retaining ISO codes and plain decimals', () => {
    const {scenario,entries} = withEntry(initialBook(),payment)
    const ledger = reconcile(scenario,entries)
    if (ledger.error) throw Error(ledger.error)
    const report = {locale:'fr-CA' as const,scenario:ledger.scenario,results:ledger.results,conversions:[],
      tracking:{entries,balances:ledger.balances,cutoff:ledger.cutoff,start:scenario.start}}
    for(const kind of ['comparison','schedule'] as const) {
      const text = csv(kind,report)
      expect(text).toContain('"Plan recalculé","En date du","2025-01-18"')
      expect(text).toContain('"CAD","45.05","8025.01"')
      expect(text).toContain('"Solde confirmé"')
      expect(text).toContain('"Solde estimé"')
    }
  })
})
