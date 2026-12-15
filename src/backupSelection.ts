import type { BackupData } from './backup'
import type { Book } from './book'
import { empty } from './scenario'

export interface Selection {
  debtIds: string[]
  includePlan: boolean
  includeOriginal: boolean
  entryIds: string[]
  reminderIds: string[]
}

export function initialSelection(book: Book): Selection {
  return {
    debtIds: book.scenario.debts.map(d => d.id),
    includePlan: true,
    includeOriginal: Boolean(book.original),
    entryIds: book.entries.map(e => e.id),
    reminderIds: book.reminders.map(r => r.id),
  }
}

export function selectBackup(book: Book, selection: Selection): BackupData {
  const { includePlan, debtIds, entryIds, reminderIds } = selection
  const debts = book.scenario.debts.filter(d => debtIds.includes(d.id))
  const selected = new Set(debts.map(d => d.id))
  const entries = includePlan ? book.entries.filter(e => selected.has(e.debtId) && entryIds.includes(e.id)) : []
  const reminders = book.reminders.filter(r => selected.has(r.debtId) && reminderIds.includes(r.id))
  const scenario = { ...(includePlan ? book.scenario : empty(book.scenario.currency)), debts }
  const conversions = includePlan ? book.conversions : []
  const copy: Book = { scenario, conversions, entries, reminders, demo: book.demo && debts.some(d => d.example) }

  // A snapshot can contain older debts, names and amounts. Never copy it by
  // accident when exporting a subset. A ledger still needs a starting plan.
  const includeOriginal = Boolean(includePlan && selection.includeOriginal && book.original &&
    debts.length === book.scenario.debts.length)
  if (includeOriginal) copy.original = book.original
  else if (entries.length) copy.original = structuredClone({ scenario, conversions })

  return structuredClone({ book: copy, includePlan, includeOriginal })
}
