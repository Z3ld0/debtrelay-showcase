import { isReminder, type Reminder } from './calendar'
import { reconcile, type Entry } from './ledger'
import { codes, convert } from './money'
import { isValidISODate } from './engine'
import type { Scenario, Conversion } from './types'

interface Plan {
  scenario: Scenario
  conversions: Conversion[]
}

export interface Book extends Plan {
  demo: boolean
  original?: Plan
  entries: Entry[]
  reminders: Reminder[]
}

export function newBook(scenario: Scenario, demo: boolean): Book {
  return { scenario, demo, conversions: [], entries: [], reminders: [] }
}

// Scenario edits always replace objects. Keep the first plan independent of
// edits to a payment, the monthly budget, the dates or the currency.
export function withEntry(book: Book, entry: Entry): Book {
  const editing = book.entries.some(item => item.id === entry.id)
  return {
    ...book,
    original: book.original ?? structuredClone({scenario: book.scenario, conversions: book.conversions}),
    entries: editing ? book.entries.map(item => item.id === entry.id ? entry : item) : [...book.entries, entry],
  }
}

export function withScenario(book: Book, scenario: Scenario): Book {
  const ids = new Set(scenario.debts.map(d => d.id))
  return {
    ...book, scenario,
    demo: book.demo && scenario.debts.some(d => d.example),
    entries: book.entries.filter(e => ids.has(e.debtId)),
    reminders: book.reminders.filter(e => ids.has(e.debtId)),
  }
}

export function convertedBook(book: Book, fx: Conversion): Book | null {
  // Apply the same explicit rate and rounding to the ledger and to the inputs.
  const scenario = convert(book.scenario, fx)
  if (!scenario) return null
  const entries: Entry[] = []
  for (const entry of book.entries) {
    const amount = convert({...book.scenario, debts: [], extra:entry.amount, threshold:entry.confirmed ?? 0n}, fx)
    if (!amount) return null
    entries.push({...entry, amount:amount.extra, confirmed:entry.confirmed === undefined ? undefined : amount.threshold})
  }
  if (entries.length && reconcile(scenario, entries).error) return null
  return {...book, scenario, entries, conversions:[...book.conversions, fx]}
}

export const storageKey = 'DebtRelay:records:v1:' + import.meta.env.BASE_URL

function hasAmount(value: unknown): value is bigint {
  return typeof value === 'bigint' && value >= 0n
}

function validPlan(plan: Plan) {
  const s = plan?.scenario
  return s && codes.includes(s.currency) && Array.isArray(s.debts) && hasAmount(s.extra) && hasAmount(s.threshold) &&
    typeof s.start === 'string' && typeof s.end === 'string' &&
    (!s.start || isValidISODate(s.start)) && (!s.end || isValidISODate(s.end)) &&
    new Set(s.debts.map(d => d.id)).size === s.debts.length &&
    s.debts.every(d => d && typeof d.id === 'string' && typeof d.name === 'string' &&
      d.currency === s.currency && hasAmount(d.balance) && hasAmount(d.minimum) &&
      typeof d.apr === 'string' && /^\d+(?:\.\d+)?$/.test(d.apr) &&
      (d.example === undefined || ['card','car','loan','store'].includes(d.example))) &&
    Array.isArray(plan.conversions) && plan.conversions.every(f => f && codes.includes(f.from) && codes.includes(f.to) &&
      typeof f.rate === 'string' && typeof f.source === 'string' && typeof f.date === 'string' &&
      isValidISODate(f.date))
}

export function serializeBook(book: Book) {
  return JSON.stringify(book, (_, value) => typeof value === 'bigint' ? String(value) : value)
}

export function parseBook(text: string): Book {
  const amounts = ['balance','minimum','extra','threshold','amount','confirmed']
  const b: Book = JSON.parse(text, (key, value) =>
    amounts.includes(key) && typeof value === 'string' && /^\d+$/.test(value) ? BigInt(value) : value)
  if (!validPlan(b) || typeof b.demo !== 'boolean' || (b.original !== undefined && !validPlan(b.original)) ||
      !Array.isArray(b.entries) || !Array.isArray(b.reminders) || (b.entries.length && !b.original)) throw Error('Invalid plan')
  const known = (id:string) => b.scenario.debts.some(d => d.id === id)
  if (b.entries.some(e => !e || !known(e.debtId) || !e.id || typeof e.id !== 'string' || typeof e.date !== 'string' || !isValidISODate(e.date) ||
      !hasAmount(e.amount) || e.amount === 0n || (e.confirmed !== undefined && !hasAmount(e.confirmed))) ||
      new Set(b.entries.map(e => e.id)).size !== b.entries.length ||
      b.reminders.some(r => !isReminder(r) || !known(r.debtId)) ||
      new Set(b.reminders.map(r => r.debtId)).size !== b.reminders.length) throw Error('Invalid records')
  return b
}

export function readBook() {
  try {
    const encoded = localStorage.getItem(storageKey)
    return {book: encoded ? parseBook(encoded) : null, failed: false}
  } catch {
    return {book:null, failed:true}
  }
}
