import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowClockwise, ArrowLeft, ArrowRight, CaretDown, Check, GlobeHemisphereWest, X } from '@phosphor-icons/react'
import { Chart, Swatch } from './Chart'
import { copy, dateLabel } from './copy'
import type { Report } from './export'
import { guideCopy } from './guideCopy'
import { currencyName, formatDecimal, money } from './money'
import { example } from './scenario'
import type { Locale, Result, Strategy } from './types'
import { ExtraPayment } from './ui/Controls'
import { useReport } from './useReport'
import './guide.css'

interface Props {
  locale: Locale
  currency: string
  trigger: HTMLButtonElement
  art: ReactNode
  onLocale: (locale: Locale) => void
  onExit: (useData: boolean) => void
}

function duration(r: Result, locale: Locale) {
  return r.months.length + ' ' + copy[locale][r.months.length === 1 ? 'month' : 'months']
}

function DebtList({report}: {report: Report}) {
  const {scenario: s, locale} = report
  const t = copy[locale]
  const g = guideCopy[locale]
  const format = (v: bigint) => money(v, s.currency, locale, false)
  return <div className="walk-debts">
    <div className="walk-row walk-head"><span>{t.debt}</span><span>{t.balance}</span><span>{g.minimum}</span></div>
    {s.debts.map(d => <div key={d.id} className="walk-row">
      <div><strong>{d.name}</strong><small>{formatDecimal(d.apr, locale)}{locale === 'fr-CA' ? ' %' : '%'}</small></div>
      <span>{format(d.balance)}</span><span>{format(d.minimum)}</span>
    </div>)}
    <div className="walk-total"><span>{g.total}</span><b>{money(s.debts.reduce((a,d) => a+d.balance,0n), s.currency, locale)}</b></div>
  </div>
}

function Payoff({report, current, base}: {report: Report, current: Result, base?: Result}) {
  const {scenario: s, locale} = report
  const t = copy[locale]
  const g = guideCopy[locale]
  const name = (r: Result) => s.debts.find(d => d.id === r.first?.id)?.name
  const first = (r: Result) => r.first && <>{name(r)}<small>{dateLabel(r.first.date, locale)}</small></>
  return <section className="walk-payoff" aria-live="polite" aria-atomic="true" aria-label={g.comparison}>
    <h3><Swatch strategy={current.strategy}/>{t[current.strategy]}<span>{base ? g.current : g.without}</span></h3>
    <div className="walk-metrics">
      <div>
        <span>{g.duration}</span>
        <strong><span data-testid="guide-months">{current.months.length}</span> {current.months.length === 1 ? t.month : t.months}</strong>
        {base && <small>{g.before} · {duration(base, locale)}</small>}
      </div>
      <div>
        <span>{g.interest}</span>
        <strong data-testid="guide-interest">{money(current.interest,s.currency,locale)}</strong>
        {base && <small>{g.before} · {money(base.interest,s.currency,locale)}</small>}
      </div>
      <div className="walk-first">
        <span>{g.first}</span>
        <strong data-testid="guide-first">{first(current)}</strong>
        {base && <small>{g.before} · {name(base)} · {base.first && dateLabel(base.first.date, locale)}</small>}
      </div>
    </div>
  </section>
}

function Choices({report, selected, onSelect}: {
  report: Report, selected: Strategy, onSelect: (strategy: Strategy) => void
}) {
  const {locale, results, scenario: s} = report
  const g = guideCopy[locale]
  const t = copy[locale]
  return <div className="walk-choices" role="group" aria-label={t.strategy}>
    {results.map(r => <button key={r.strategy} type="button" data-testid={'guide-' + r.strategy}
      aria-pressed={r.strategy === selected} onClick={() => onSelect(r.strategy)}>
      <Swatch strategy={r.strategy} />
      <span>
        <strong>{t[r.strategy]}</strong>
        <small>{duration(r, locale)} · {g.cost(money(r.interest, s.currency, locale))}</small>
        {r.first && <small>{g.paidFirst(s.debts.find(d => d.id === r.first?.id)!.name)}</small>}
      </span>
      {r.strategy === selected && <Check weight="bold" size={18} aria-hidden="true"/>}
    </button>)}
    <p aria-live="polite">{selected === 'hybrid' ? g.hybrid(money(s.threshold,s.currency,locale)) : g[selected]}</p>
  </div>
}

export function Guide({locale,currency,trigger,art,onExit,onLocale}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const [step, setStep] = useState(1)
  const [selected, setSelected] = useState<Strategy>('avalanche')
  const [extra, setExtra] = useState(0n)
  // Only the currency and locale enter this example. Its amounts and dates
  // are independent of the live scenario, which stays mounted behind the dialog.
  const sample = useMemo(() => example(currency), [currency])
  const start = useMemo(() => ({...sample, extra: 0n}), [sample])
  const adjusted = useMemo(() => ({...sample, extra}), [sample, extra])
  const baseline = useReport(start, locale)
  const changed = useReport(adjusted, locale)
  const report = step === 1 ? baseline : changed
  const active = step < 3 ? 'avalanche' : selected
  const result = report.results.find(r => r.strategy === active)!
  const base = baseline.results.find(r => r.strategy === active)!
  const g = guideCopy[locale]
  const asMoney = (value: bigint) => money(value, currency, locale)
  const budget = asMoney(sample.debts.reduce((sum,d) => sum + d.minimum, report.scenario.extra))
  const amountChosen = extra === sample.extra

  useLayoutEffect(() => {
    const surface = dialog.current!
    const {scrollX, scrollY} = window
    surface.showModal()
    return () => {
      surface.close()
      trigger.focus({preventScroll: true})
      window.scrollTo(scrollX, scrollY)
    }
  }, [trigger])

  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0
    title.current?.focus({preventScroll: true})
  }, [step])

  function restart() {
    setStep(1)
    setSelected('avalanche')
    setExtra(0n)
  }

  return <dialog ref={dialog} className="walk" data-testid="guide" data-step={step}
    aria-labelledby="walk-title" aria-describedby="walk-explanation"
    onCancel={e => {e.preventDefault(); onExit(false)}}>
    <div className="walk-top">
      {art}
      <span className="walk-brand"><img alt="" src={import.meta.env.BASE_URL + 'mark.svg'}/>DebtRelay</span>
      <span className="walk-sample" title={currencyName(currency, locale)}>{g.sample} · {currency}</span>
      <label className="walk-language">
        <GlobeHemisphereWest size={17} aria-hidden="true" />
        <span aria-hidden="true">{locale.slice(0,2).toUpperCase()}</span><CaretDown size={12} aria-hidden="true"/>
        <select name="guide-locale" aria-label={g.language} value={locale} onChange={e => onLocale(e.target.value as Locale)}>
          <option lang="en-CA" value="en-CA">English (Canada)</option>
          <option lang="es-MX" value="es-MX">Español (México)</option>
          <option lang="fr-CA" value="fr-CA">Français (Canada)</option>
        </select>
      </label>
      <button className="walk-close" data-testid="guide-close" onClick={() => onExit(false)} title={g.close} aria-label={g.close}><X size={20}/></button>
    </div>
    <div className="walk-body" ref={body}>
      <div className="walk-copy">
        <div className="walk-position">
          <span>{g.step(step)}</span>
          <span className="walk-progress" aria-hidden="true">{g.titles.map((label,i) => <i key={label} data-done={i < step}/>)}</span>
          {step > 1 && <button data-testid="guide-restart" onClick={restart}><ArrowClockwise size={16} aria-hidden="true"/>{g.restart}</button>}
        </div>
        <h2 tabIndex={-1} ref={title} id="walk-title"><span className="sr">{g.name} · {g.step(step)} · </span>{g.titles[step-1]}</h2>
        <p className="walk-instruction" id="walk-explanation">
          {step === 1 ? g.intro(budget) : step === 2 ? g.adjust : step === 3 ? g.choose(budget) :
            g.finish(budget, duration(result,locale), asMoney(result.interest))}
        </p>
        {step === 1 && <>
          <DebtList report={report}/>
          <p className="walk-hint">{g.private}</p>
        </>}
        {step === 2 && <div className="walk-adjust">
          <ExtraPayment locale={locale} scenario={report.scenario} guide onChange={s => setExtra(s.extra)} />
          <button className="walk-try" data-testid="guide-try" onClick={() => setExtra(amountChosen ? 0n : sample.extra)}>
            {amountChosen ? g.undo : g.try(asMoney(sample.extra))}
          </button>
        </div>}
        {step === 3 && <Choices report={report} selected={selected} onSelect={setSelected}/>}
        {step === 4 && <div className="walk-takeaway">
          <p>{g.assumption}</p>
          <p>{g.action}</p>
          <p className="walk-hint">{g.returned}</p>
        </div>}
      </div>
      <div className="walk-output">
        <Payoff report={report} current={result} base={report.scenario.extra ? base : undefined} />
        <Chart report={report} guide={{baseline, highlight: active, description: g.chart, reference: g.without}} />
      </div>
    </div>
    <div className="walk-actions">
      <button className="walk-skip" data-testid="guide-skip" onClick={() => onExit(false)}>{g.skip}</button>
      {step > 1 && <button className="action walk-back" data-testid="guide-back" aria-label={g.back} title={g.back} onClick={() => setStep(step - 1)}>
        <ArrowLeft aria-hidden="true"/><span>{g.back}</span>
      </button>}
      {step !== 4 ? <button className="action primary" data-testid="guide-next" onClick={() => setStep(step + 1)}>
        {g.next[step-1]}<ArrowRight aria-hidden="true"/>
      </button> : <button className="action primary" data-testid="guide-use" onClick={() => onExit(true)}>
        {g.use}<ArrowRight aria-hidden="true"/>
      </button>}
    </div>
  </dialog>
}
