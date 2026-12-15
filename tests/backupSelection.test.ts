import {describe, expect, it} from 'vitest'
import {initialSelection, selectBackup} from '../src/backupSelection'
import {decryptBackup, encryptBackup} from '../src/backup'
import {newBook, serializeBook, withEntry} from '../src/book'
import {example, today} from '../src/scenario'

function fixture() {
  const scenario = example('KWD')
  scenario.start = '2025-01-08'
  scenario.debts[1].name = 'excluded-name'
  const payment = {id:'keep', date:scenario.start, debtId:'card', amount:1245n}
  const book = withEntry(newBook(scenario,true),payment)
  book.scenario.extra = 27n
  book.entries.push({...payment,id:'omit',amount:42n}, {...payment,id:'car-payment',debtId:'car'})
  const reminder = {date:scenario.start, time:'08:45', zone:'UTC', alarm:false, id:'alarm', debtId:'loan'}
  book.reminders.push(reminder,{...reminder,id:'car-alarm',debtId:'car'})
  return book
}

describe('backup selection', () => {
  it('preserves the whole book by default as an independent copy', () => {
    const book = fixture()
    const data = selectBackup(book,initialSelection(book))
    expect(data).toEqual({book,includePlan:true,includeOriginal:true})
    data.book.scenario.debts[0].balance = 0n
    expect(book.scenario.debts[0].balance).toBe(8200000n)
  })

  it('never includes unselected debt data in the reference plan or records', () => {
    const book = fixture()
    const data = selectBackup(book,{...initialSelection(book),debtIds:['card','loan'],entryIds:['keep','car-payment']})
    expect(data.includeOriginal).toBe(false)
    expect(data.book.original?.scenario).toEqual(data.book.scenario)
    expect(data.book.original?.scenario).not.toBe(data.book.scenario)
    expect(data.book.entries).toEqual([book.entries[0]])
    expect(data.book.reminders).toEqual([book.reminders[0]])
    expect(serializeBook(data.book)).not.toMatch(/excluded-name|car-payment|car-alarm|omit/)
  })

  it('can omit the original, payments and individual reminders independently', () => {
    const book = fixture()
    const data = selectBackup(book,{...initialSelection(book),includeOriginal:false,entryIds:[],reminderIds:['car-alarm']})
    expect(data.book.original).toBeUndefined()
    expect(data.book.entries).toEqual([])
    expect(data.book.reminders).toEqual([book.reminders[1]])
    expect(data.book.scenario).toEqual(book.scenario)
  })

  it('restores only selected KWD debts and payments with a new reference, even without local storage', async () => {
    const book = fixture()
    const selection = {...initialSelection(book),debtIds:['card'],entryIds:['keep']}
    const data = selectBackup(book,selection)
    const file = await encryptBackup(data,'clé · pruebas')
    const restored = await decryptBackup(file,'clé · pruebas')
    expect(restored).toEqual(data)
    expect(restored.book.original?.scenario.extra).toBe(27n)
    expect(restored.book.entries[0].amount).toBe(1245n)
  })

  it('keeps debts in their currency without plan settings, conversions or payments', async () => {
    const book = fixture()
    book.conversions.push({date:book.scenario.start,from:'USD',to:'KWD',rate:'0.3',source:'test'})
    const data = selectBackup(book,{...initialSelection(book),includePlan:false})
    expect(data.book.scenario).toEqual({...book.scenario,extra:0n,threshold:0n,start:today()})
    expect(data.book.reminders).toEqual(book.reminders)
    expect(data.book.entries).toEqual([])
    expect(data.book.conversions).toEqual([])
    expect(data.book.original).toBeUndefined()
    expect(data.includeOriginal).toBe(false)
    const restored = await decryptBackup(await encryptBackup(data,'restore'),'restore')
    expect(restored).toEqual(data)
  })
})
