import { useState } from 'react'
import { CaretDown, ClockCounterClockwise, PencilSimple, Trash } from '@phosphor-icons/react'
import type { Book } from './book'
import type { Ledger, Entry } from './ledger'
import type { Report } from './export'
import type { Locale, Scenario } from './types'
import { copy, dateLabel } from './copy'
import { money } from './money'
import { trackingCopy } from './trackingCopy'
import './records.css'

interface HistoryProps {
  locale: Locale
  book: Book
  saved: boolean
  onSave: (save: boolean) => void
  onEdit: (entry: Entry) => void
  onReminder: (debtId: string) => void
  onDelete: (id?: string) => void
}

export function History({locale,book,saved,onSave,onEdit,onReminder,onDelete}:HistoryProps) {
  const [deletion, setDeletion] = useState<string | null>(null)
  const [removed, setRemoved] = useState(false)
  const t = trackingCopy[locale]
  const s = book.scenario
  const debt = (id:string) => s.debts.find(d => d.id === id)?.name
  const amount = (value:bigint) => money(value, s.currency, locale)
  const entries = [...book.entries].reverse().sort((a,b) => b.date.localeCompare(a.date))
  const reminders = [...book.reminders].sort((a,b) => a.date.localeCompare(b.date))
  const confirm = (id?:string) => <div className="record-confirm">
    <p>{id ? t.removeQuestion : t.eraseText}</p>
    <div>
      <button className="action" onClick={() => setDeletion(null)}>{copy[locale].cancel}</button>
      <button data-testid="records-confirm" className="action record-danger" onClick={() => {
        onDelete(id)
        setDeletion(null)
        if (!id) setRemoved(true)
      }}>{id ? t.remove : t.erase}</button>
    </div>
  </div>

  return <div className="record-history">
    {!entries.length && !reminders.length && <p data-testid="records-empty">{t.empty}</p>}
    {entries.length > 0 && <section>
      <h3>{t.payments}</h3>
      {entries.map(e => <div className="history-item" data-testid="payment-item" key={e.id}>
        <div className="history-data">
          <div><strong>{debt(e.debtId)}</strong><span>{dateLabel(e.date, locale, 'day')}</span></div>
          <b>{amount(e.amount)}</b>
        </div>
        <div className="history-actions">
          <span>{e.confirmed === undefined ? t.estimated : t.confirmed + ' · ' + amount(e.confirmed)}</span>
          <button data-testid="edit-payment" aria-label={t.edit + ' · ' + debt(e.debtId) + ' · ' + amount(e.amount)} onClick={() => onEdit(e)}><PencilSimple/>{t.edit}</button>
          <button data-testid="delete-payment" aria-label={t.remove + ' · ' + debt(e.debtId) + ' · ' + amount(e.amount)} onClick={() => setDeletion(e.id)}><Trash/>{t.remove}</button>
        </div>
        {deletion === e.id && confirm(e.id)}
      </div>)}
    </section>}
    {reminders.length > 0 && <section>
      <h3>{t.reminders}</h3>
      {reminders.map(r => <div key={r.id} className="history-item history-data" data-testid="reminder-item">
        <div><strong>{debt(r.debtId)}</strong><span>{dateLabel(r.date, locale, 'day')} · {r.time} · {r.zone}</span></div>
        <button onClick={() => onReminder(r.debtId)}><PencilSimple/>{t.edit}</button>
      </div>)}
    </section>}
    <div className="records-save">
      <label><input type="checkbox" checked={saved} onChange={e => onSave(e.target.checked)} data-testid="save-device" aria-describedby="device-description"/>{t.save}</label>
      <p id="device-description">{t.privacy}</p>
    </div>
    {removed && <p role="status">{t.removed}</p>}
    {(book.original || entries.length > 0 || reminders.length > 0) &&
      (deletion === '' ? confirm() : <button className="records-erase" data-testid="erase-records" onClick={() => setDeletion('')}><Trash/>{t.erase}</button>)}
  </div>
}

interface PlanProps {
  report: Report
  live: Scenario
  ledger: Ledger | null
  original: boolean
  hasOriginal: boolean
  saved: boolean
  count: number
  onView: (original: boolean) => void
  onHistory: () => void
}

export function PlanSummary({report,live,ledger,original,hasOriginal,saved,count,onView,onHistory}:PlanProps) {
  const {locale, scenario:s} = report
  const t = trackingCopy[locale]
  const amount = (v:bigint) => money(v, s.currency, locale)
  const total = s.debts.reduce((sum,d) => sum + d.balance,0n)
  const current = ledger?.error === null && !original ? ledger : null
  const first = report.results[0]?.months[0]
  const remaining = current && current.remaining < total ? current.remaining : total
  return <section className="surface record-plan" data-testid="plan-summary" tabIndex={-1} aria-label={t.title}>
    <div className="plan-tools">
      {hasOriginal && <div className="plan-toggle">
        <button aria-pressed={!original} data-testid="view-current" disabled={!!ledger?.error} onClick={() => onView(false)}>{t.adjusted}</button>
        <button aria-pressed={original} data-testid="view-original" onClick={() => onView(true)}>{t.original}</button>
      </div>}
      <button className="history-link" data-testid="plan-history" onClick={onHistory}><ClockCounterClockwise/>{t.history} ({count})</button>
    </div>
    {ledger?.error && <p className="record-conflict" role="alert">{ledger.error === 'date' ? t.invalidDate : ledger.error === 'excess' ? t.invalidAmount : t.conflict}</p>}
    {current && <>
      <div className="plan-date" data-testid="cutoff">{t.asOf} {dateLabel(current.cutoff,locale,'day')}</div>
      <dl className="plan-facts" aria-live="polite">
        <div><dt>{current.balances.some(b=>!b.confirmed) ? t.estimated : t.confirmed}</dt><dd data-testid="cut-balance">{amount(total)}</dd></div>
        <div><dt>{t.paid}</dt><dd data-testid="month-paid">{amount(current.balances.reduce((sum,b)=>sum+b.paid,0n))}</dd></div>
        <div><dt>{t.remaining}</dt><dd data-testid="month-left">{amount(remaining)}</dd></div>
      </dl>
      <p className="plan-note">{total === 0n ? t.settled : <>{first && <strong>{t.next} · {dateLabel(first.date,locale,'day')}. </strong>}{t.asRecorded}</>}</p>
      <details className="plan-method">
        <summary>{t.how}<CaretDown/></summary>
        <p>{t.assumptions}</p><p>{t.budget}</p>
        {current.balances.map(b => <div key={b.debtId} className="balance-detail">
          <strong>{live.debts.find(d=>d.id===b.debtId)?.name}</strong>
          <span>{b.confirmed ? t.confirmed : t.estimated} · {amount(b.balance)}</span>
          <span>{t.due} · {amount(b.due)}</span>
        </div>)}
      </details>
    </>}
    {original && <>
      <div className="plan-date">{t.start} · {dateLabel(s.start,locale,'day')} · {amount(total)}</div>
      <p className="plan-note">{t.reference}</p>
    </>}
    <button onClick={onHistory} className="storage-link" data-testid="storage-status">{saved ? t.saved : t.session + ' · ' + t.save}</button>
  </section>
}
