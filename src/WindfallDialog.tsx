import {useLayoutEffect, useMemo, useRef, useState} from 'react'
import {X} from '@phosphor-icons/react'
import {Swatch} from './Chart'
import {copy, dateLabel} from './copy'
import {trackingCopy} from './trackingCopy'
import {windfallCopy} from './windfallCopy'
import {formatInput, money, parseMoney} from './money'
import {today} from './scenario'
import {compareWindfall} from './windfall'
import type {Report} from './export'
import type {Result, Strategy} from './types'
import './windfall.css'

interface Props {
  report: Report
  original: boolean
  onClose: () => void
}

export function WindfallDialog({report, original, onClose}: Props) {
  const {scenario: s, locale, tracking} = report
  const t = copy[locale]
  const labels = trackingCopy[locale]
  const w = windfallCopy[locale]
  const modal = useRef<HTMLDialogElement>(null)
  const [strategy,setStrategy] = useState<Strategy>('snowball')
  const [amount,setAmount] = useState('')
  const start = tracking?.cutoff ?? s.start
  const [date,setDate] = useState(() => {
    const now = today()
    return now < start ? start : now > s.end ? s.end : now
  })
  const [submitted,setSubmitted] = useState(false)
  const value = parseMoney(amount,s.currency,locale) ?? 0n
  const comparison = useMemo(() => submitted ? compareWindfall(report,strategy,value,date) : null,
    [report,strategy,value,date,submitted])
  const budget = s.debts.reduce((sum,d) => sum + d.minimum,s.extra)
  const display = (value:bigint) => money(value,s.currency,locale)
  const day = (iso:string) => dateLabel(iso,locale,'day')
  const name = (id:string) => s.debts.find(d => d.id === id)?.name || t.debt

  useLayoutEffect(() => {
    const dialog = modal.current!
    dialog.showModal()
    return () => dialog.close()
  },[])

  function first(r:Result) {
    return <div><dt>{t.first}</dt>
      <dd>{r.first ? <>{name(r.first.id)}<small>{day(r.first.date)}</small></> : '—'}</dd>
    </div>
  }

  return <dialog className="modal windfall" data-testid="windfall-dialog" ref={modal}
    aria-labelledby="windfall-title" onCancel={onClose}>
    <div className="modal-inner">
      <div className="modal-head">
        <div>
          <h2 id="windfall-title">{w.title}</h2>
          {comparison?.error === null && <span className="windfall-context">{display(value)} · {day(date)} · {t[strategy]}</span>}
        </div>
        <button className="dismiss" aria-label={t.close} onClick={onClose}><X size={20}/></button>
      </div>
      <div className="windfall-plan" data-testid="windfall-plan">
        {original ? labels.original : tracking ? labels.adjusted + ' · ' + day(tracking.cutoff) : w.current}
        <span>{w.budget} <b>{display(budget)}</b></span>
      </div>
      <p>{w.preview}</p>
      <form noValidate autoComplete="off" onSubmit={e => {e.preventDefault(); setSubmitted(true)}}>
        <div className="windfall-fields">
          <label>{w.amountLabel} · {s.currency}
            <input data-testid="windfall-amount" inputMode="decimal" value={amount} autoFocus
              placeholder={formatInput(0n,s.currency,locale)} aria-invalid={comparison?.error === 'amount'}
              onChange={e => {setAmount(e.target.value); setSubmitted(false)}}/>
          </label>
          <label>{t.date}
            <input data-testid="windfall-date" type="date" min={start} max={s.end} value={date}
              aria-invalid={comparison?.error === 'date'}
              onChange={e => {setDate(e.target.value); setSubmitted(false)}}/>
          </label>
          <button className="action primary" data-testid="windfall-compare">{w.compare}</button>
        </div>
        <div className="switch" role="group" aria-label={t.strategy}>
          {report.results.map(({strategy:key}) =>
            <button type="button" key={key} data-testid={'windfall-' + key} aria-pressed={key === strategy}
              onClick={() => setStrategy(key)}><Swatch strategy={key}/>{t[key]}</button>)}
        </div>
      </form>
      <p className="windfall-method">{w.assumption}</p>
      {comparison?.error && <p role="alert" data-testid="windfall-error">{w[comparison.error]}</p>}
      <div aria-live="polite" aria-atomic="true">
        {comparison?.error === null && <div className="windfall-results" data-testid="windfall-results">
          <section className="windfall-base" data-testid="windfall-base">
            <h3>{w.base}</h3>
            <dl>
              <div><dt>{comparison.base.payoff ? t.totalInterest : t.partial}</dt><dd>{display(comparison.base.interest)}</dd></div>
              <div><dt>{t.payoff}</dt><dd>{comparison.base.payoff ? day(comparison.base.payoff) : '—'}</dd></div>
              {first(comparison.base)}
            </dl>
            {!comparison.base.payoff && <p>{t[comparison.base.status]}</p>}
          </section>
          {comparison.choices.length === 0 && <p data-testid="windfall-empty">{w.empty}</p>}
          {comparison.choices.map(({debtId,applied,leftover,result,interestSaved,monthsSaved}) =>
            <section key={debtId} className="windfall-option" data-testid="windfall-choice">
              <div>
                <h3>{name(debtId)}</h3>
                <small>{w.applied} · {display(applied)}</small>
                {leftover > 0n && <small className="windfall-left" data-testid="windfall-leftover">{w.leftover} · {display(leftover)}</small>}
              </div>
              <dl>
                <div><dt>{interestSaved !== null && interestSaved < 0n ? w.more : w.interestSaved}</dt>
                  <dd data-testid="windfall-interest">{interestSaved === null ? '—' : display(interestSaved < 0n ? -interestSaved : interestSaved)}
                    <small>{result.payoff ? t.totalInterest : t.partial} · {display(result.interest)}</small>
                  </dd>
                </div>
                <div><dt>{monthsSaved !== null && monthsSaved < 0 ? w.later : w.monthsSaved}</dt>
                  <dd data-testid="windfall-months">{monthsSaved === null ? '—' : Math.abs(monthsSaved)}
                    {result.payoff && <small>{t.payoff} · {day(result.payoff)}</small>}
                  </dd>
                </div>
                {first(result)}
              </dl>
              {!result.payoff && <p>{t[result.status]}</p>}
            </section>)}
          {comparison.choices.some(c => c.monthsSaved === null) && <p>{w.partial}</p>}
          {!!comparison.choices.length && <p>{w.note} {t.notice}</p>}
        </div>}
      </div>
    </div>
  </dialog>
}
