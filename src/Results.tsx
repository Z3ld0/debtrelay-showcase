import { useState, Fragment } from 'react'
import { CalendarBlank, CaretDown, CaretRight, CaretLeft, DownloadSimple, WarningCircle, ChartLineDown } from '@phosphor-icons/react'
import { Chart, Swatch } from './Chart'
import { copy, dateLabel } from './copy'
import { download, type Report } from './export'
import { money } from './money'
import type { Payment, Strategy } from './types'

function Calendar({report}: {report: Report}) {
  const {locale, results, scenario: s} = report
  const t = copy[locale]
  const [strategy, setStrategy] = useState<Strategy>('snowball')
  const [page, setPage] = useState(0)
  const [expanded, setExpanded] = useState<string[]>([])
  const result = results.find(r => r.strategy === strategy)!
  const years = [...new Set(result.months.map(m => m.date.substring(0, 4)))]
  const index = Math.min(page, years.length - 1)
  const visible = result.months.filter(m => m.date.startsWith(years[index]))
  const display = (value: bigint) => money(value, s.currency, locale, false)
  const cells = (row: Omit<Payment, 'id'>) => <>
    <td data-label={t.starting}>{display(row.opening)}</td>
    <td data-label={t.interest}>{display(row.interest)}</td>
    <td data-label={t.payment}>{display(row.payment)}</td>
    <td data-label={t.closing}>{display(row.closing)}</td>
  </>
  return <details className="calendar surface" data-testid="calendar">
    <summary><CalendarBlank size={21} />{t.schedule}<CaretDown className="chev" /></summary>
    <div className="calendar-body">
      <div className="calendar-tools">
        <select aria-label={t.strategy} value={strategy} onChange={e => {setStrategy(e.target.value as Strategy); setPage(0)}}>
          {results.map(r => <option key={r.strategy} value={r.strategy}>{t[r.strategy]}</option>)}
        </select>
        <div className="year-control">
          <button disabled={index <= 0} onClick={() => setPage(index - 1)} aria-label={t.prev}><CaretLeft /></button>
          <select aria-label={t.date} value={years[index]} onChange={e => setPage(years.indexOf(e.target.value))}>
            {years.map(y => <option key={y}>{y}</option>)}
          </select>
          <button disabled={index >= years.length - 1} onClick={() => setPage(index + 1)} aria-label={t.next}><CaretRight /></button>
        </div>
        <button className="csv" onClick={() => download('schedule', report)} aria-label={t.download}><DownloadSimple size={18}/> CSV</button>
      </div>
      <table>
        <caption className="sr">{t.schedule} · {t[strategy]} · {s.currency}</caption>
        <thead><tr><th scope="col">{t.date} · {s.currency}</th>
          {[t.starting, t.interest, t.payment, t.closing].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{visible.map(m => {
          const open = expanded.includes(m.date)
          const totals = m.rows.reduce((a, row) => ({
            opening: a.opening + row.opening, closing: a.closing + row.closing,
            interest: a.interest + row.interest, payment: a.payment + row.payment,
          }), {opening: 0n, interest: 0n, payment: 0n, closing: 0n})
          return <Fragment key={m.date}>
            <tr><th scope="row"><button aria-expanded={open}
              onClick={() => setExpanded(open ? expanded.filter(d => d !== m.date) : [...expanded, m.date])}>
              <CaretRight/>{dateLabel(m.date, locale, 'day')}<span className="sr"> · {t.subtotal}</span></button></th>{cells(totals)}</tr>
            {open && m.rows.filter(r => r.opening).map(p => <tr key={p.id} className="loan-detail">
              <th scope="row">{s.debts.find(d => d.id === p.id)?.name}</th>{cells(p)}
            </tr>)}
          </Fragment>
        })}</tbody>
      </table>
      <small>{t.notice} · {s.currency}</small>
    </div>
  </details>
}

export function Results({report, onDemo}: {report: Report, onDemo: () => void}) {
  const {scenario: s, locale, results} = report
  const t = copy[locale]
  const hasMonths = results.some(r => r.months.length > 0)
  const warnings = new Set(results.filter(r => !r.payoff).map(r => t[r.status]))
  if (results.some(r => r.negative)) warnings.add(t.negative)
  if (!s.debts.length) return <div className="empty surface">
    <ChartLineDown size={56} /><h2>{t.emptyTitle}</h2><p>{t.emptyText}</p>
    <button className="action" onClick={onDemo}>{t.load}</button>
  </div>
  return <div className="results">
    {warnings.size > 0 && <div className="warnings" role="status">
      {Array.from(warnings).map(w => <p key={w}><WarningCircle size={19}/>{w}</p>)}
    </div>}
    <div className="surface output">
      {hasMonths && <Chart report={report} />}
      <section aria-label={t.comparison} className="comparison" aria-live="polite" aria-atomic="true">
        {results.map(r => {
          const first = s.debts.find(d => d.id === r.first?.id)
          return <article key={r.strategy} data-testid={r.strategy} className="strategy">
            <h3><Swatch strategy={r.strategy}/>{t[r.strategy]}</h3>
            {r.payoff ? <div className="duration"><strong>{r.months.length}</strong> {r.months.length === 1 ? t.month : t.months}
              <time dateTime={r.payoff}>{dateLabel(r.payoff, locale)}</time></div> : <p className="unpaid">{t[r.status]}</p>}
            <dl>
              <div><dt>{r.payoff ? t.totalInterest : t.partial}</dt>
                <dd>{r.months.length ? money(r.interest, s.currency, locale) : '–'}</dd></div>
              <div><dt>{t.first}</dt><dd>{first && r.first ? <>{first.name}
                <time dateTime={r.first.date}>{dateLabel(r.first.date, locale)}</time></> : '–'}</dd></div>
            </dl>
          </article>
        })}
      </section>
    </div>
    {hasMonths && <Calendar report={report}/>}
    <p className="notice">{t.notice}</p>
  </div>
}
