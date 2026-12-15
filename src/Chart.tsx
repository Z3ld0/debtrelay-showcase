import { useId, useMemo, useState, type CSSProperties } from 'react'
import './chart-guide.css'
import { copy, dateLabel } from './copy'
import { digits, money } from './money'
import type { Report } from './export'
import type { Result, Strategy } from './types'

const dash = { snowball: undefined, avalanche: '9 6', hybrid: '1 6' }

interface Guide {
  baseline: Report
  highlight: Strategy
  description: string
  reference: string
}

interface ChartLine {
  r: Result
  first: number
  last: number
  values: bigint[]
  sampled: bigint[]
}

function valuesFor(results: Result[], total: bigint, interest: boolean): bigint[][] {
  return results.map((result) => {
    let accrued = 0n
    const values = [interest ? 0n : total]
    for (const month of result.months) {
      if (interest) for (const row of month.rows) accrued += row.interest
      values.push(interest ? accrued : month.balance)
    }
    return values
  })
}

export function Swatch({strategy}: {strategy: Strategy}) {
  return <svg aria-hidden="true" width="32" height="12" className={strategy}>
    <path d="M2 6H30" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeDasharray={dash[strategy]} />
  </svg>
}

function curve(values: bigint[], max: bigint, months: number, end: number) {
  // Keep the same number of points while animating a changed term. Collapse
  // trailing points onto the payoff date instead of extending a line at zero.
  return values.map((v, i) => {
    const x = months ? Math.min(i, end) * 1000 / months : 0
    const y = Number((max - v) * 1000000n / max) / 1000
    return (i ? 'L' : 'M') + x.toFixed(3) + ' ' + y
  }).join('')
}

export function Chart({report, guide}: {report: Report, guide?: Guide}) {
  const chartId = useId()
  const titleId = `${chartId}-title`
  const descriptionId = `${chartId}-description`
  const areaId = `${chartId}-area`
  const {results, locale, scenario: s} = report
  const t = copy[locale]
  const [interest, setInterest] = useState(false)
  const [cursor, setCursor] = useState<number | null>(null)
  const [hidden, setHidden] = useState<Strategy[]>([])
  const showInterest = guide ? false : interest
  const baseline = guide?.baseline
  const allResults = baseline ? [...results, ...baseline.results] : results
  const longest = allResults.reduce((a, b) => b.months.length > a.months.length ? b : a)
  const n = longest.months.length
  const total = s.debts.reduce((sum, d) => sum + d.balance, 0n)
  const rawValues = useMemo(() => valuesFor(results, total, showInterest), [results, total, showInterest])
  const reference = s.extra > 0n && baseline && guide
    ? baseline.results.find(r => r.strategy === guide.highlight) : undefined
  const baselineValues = useMemo(() => reference ? valuesFor([reference], total, false)[0] : undefined, [reference, total])
  const data = useMemo<ChartLine[]>(() => results.map((r, i) => {
    const values = rawValues[i] ?? [showInterest ? 0n : total]
    const afterPayoff = showInterest ? values[values.length - 1] ?? 0n : 0n
    const sampled = r.payoff && values.length <= n
      ? [...values, ...Array<bigint>(n + 1 - values.length).fill(afterPayoff)]
      : values
    const first = r.first ? r.months.findIndex((m) => m.date === r.first?.date) + 1 : 0
    return {r, first, last: r.payoff ? r.months.length : 0, values, sampled}
  }), [results, rawValues, showInterest, total, n])

  const scaleValues = useMemo(() => [
    ...data.map((line) => line.values),
    baselineValues ?? [],
  ], [data, baselineValues])
  const peak = useMemo(() => scaleValues.reduce((top, values) =>
    values.reduce((max, amount) => amount > max ? amount : max, top), 0n), [scaleValues])
  const scale = 10n ** BigInt(digits(s.currency))
  const base = 10n ** BigInt(Math.max(0, peak.toString().length - 2))
  const step = ((peak + 3n * base - 1n) / (3n * base) || 1n) * base
  const max = 3n * step
  const axisFormatter = new Intl.NumberFormat(locale, {
    notation: max >= 10000n * scale ? 'compact' : 'standard',
    maximumFractionDigits: digits(s.currency), compactDisplay: 'short',
  })
  const pathData = useMemo(() => data.map(({values, sampled}) =>
    curve(baseline ? sampled : values, max, n, values.length - 1)), [data, max, n, baseline])
  const referencePath = useMemo(() => baselineValues && curve(baselineValues, max, n, n), [baselineValues, max, n])

  if (!n) return null
  const x = (i: number) => i * 100 / n + '%'
  const y = (v: bigint) => Number((max - v) * 1000000n / max) / 10000 + '%'
  const label = (index: number) => index ? dateLabel(longest.months[index - 1]!.date, locale, 'short') : t.start
  const pos = Math.min(cursor ?? 0, n)
  const ticks = Array.from(new Set([0, Math.round(n / 4), Math.round(n / 2), Math.round(3 * n / 4), n]))
  const valuesAt = data.filter((line) => (guide || !hidden.includes(line.r.strategy)) && pos < line.sampled.length)
  const referenceValue = guide && baselineValues ? money(baselineValues[pos] ?? 0n, s.currency, locale) : null
  const described = [label(pos), ...valuesAt.map(({r, sampled}) => t[r.strategy] + ' ' + money(sampled[pos] ?? 0n, s.currency, locale)),
    ...(referenceValue && guide ? [guide.reference + ' ' + referenceValue] : [])].join(', ')
  const chartDescription = guide?.description ?? `${showInterest ? t.accumulated : t.balance}. ${t.chartAlt}`

  return <section className={'plot' + (guide ? ' guide-chart' : '')} aria-labelledby={titleId} aria-describedby={descriptionId}>
    <div className="plot-heading">
      <h2 id={titleId}>{t.chart} <span>{s.currency}</span></h2>
      {!guide && <div className="switch">
        <button aria-pressed={!showInterest} onClick={() => setInterest(false)}>{t.balance}</button>
        <button title={t.accumulated} aria-pressed={showInterest} onClick={() => setInterest(true)}>{t.interest}</button>
      </div>}
    </div>
    <p className="sr" id={descriptionId}>{chartDescription}</p>
    <div className="plot-frame">
      <div className="plot-inner">
        <div aria-hidden="true" className="grid-lines">{[3, 2, 1, 0].map((i) =>
          <div key={i}><span>{axisFormatter.format(Number(BigInt(i) * step) / Number(scale))}</span></div>
        )}</div>
        <svg className="lines" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={areaId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#185cff" stopOpacity=".29" />
              <stop offset="100%" stopColor="#185cff" stopOpacity=".018" />
            </linearGradient>
          </defs>
          {referencePath && <path d={referencePath} stroke="#abb2bf" strokeWidth="2"
            vectorEffect="non-scaling-stroke" fill="none" />}
          {data.map(({r}, i) => {
            if (!guide && hidden.includes(r.strategy)) return null
            const muted = Boolean(guide?.highlight && guide.highlight !== r.strategy)
            return <g key={r.strategy} className={muted ? 'guide-muted' : undefined}>
              {(guide ? !muted : i === 0) && <path d={pathData[i] + 'V1000H0Z'} fill={`url(#${areaId})`} />}
              <path className={r.strategy} d={pathData[i]} stroke="currentColor"
                strokeWidth={guide?.highlight === r.strategy ? 4 : i === 0 ? 3.6 : 2.8}
                vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round"
                strokeDasharray={dash[r.strategy]} fill="none" />
              <title>{t[r.strategy]} · {r.months.length} {t.months}</title>
            </g>
          })}
        </svg>
        {data.map(({r, first, last, values}, i) => {
          if (!guide && hidden.includes(r.strategy)) return null
          const muted = Boolean(guide?.highlight && guide.highlight !== r.strategy)
          const coincident = data.slice(0, i).filter((other) =>
            (guide || !hidden.includes(other.r.strategy)) && other.first === first && other.values[first] === values[first]).length
          return <div key={r.strategy} className={`${r.strategy}${muted ? ' guide-muted' : ''}`} aria-hidden="true">
            <>
              {first > 0 && <span className={'milestone' + (coincident ? ' ring' : '')}
                style={{ left: x(first), top: y(values[first] ?? 0n), width: 12 + 8 * coincident, height: 12 + 8 * coincident }} />}
              {r.payoff && <span className="endpoint" style={{ left: x(last), top: y(values[last] ?? 0n) }} />}
            </>
          </div>
        })}
        {ticks.map((i) => <span className="x-label" aria-hidden="true" key={i} style={{left: x(i)}}>{label(i)}</span>)}
        <input className="scrub" type="range" min={0} max={n} value={pos}
          style={{touchAction:'pan-y'}}
          aria-label={t.scrub} aria-describedby={descriptionId} aria-valuetext={described}
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect()
            setCursor(Math.max(0, Math.min(n, Math.round((e.clientX - rect.left) * n / rect.width))))
          }}
          onChange={(e) => setCursor(Number(e.target.value))}
          onPointerLeave={(e) => { if (e.pointerType === 'mouse') setCursor(null) }}
          onFocus={() => setCursor(pos)} onBlur={() => setCursor(null)}
          onKeyDown={(e) => { if (e.key === 'Escape') setCursor(null) }} />
        {cursor !== null && <div className="tracker" style={{left: x(pos), '--center': 50 - pos * 100 / n} as CSSProperties} aria-hidden="true">
          {valuesAt.map(({r, sampled}) => <span key={r.strategy} className={'endpoint ' + r.strategy} style={{top: y(sampled[pos] ?? 0n)}} />)}
          <div className={'tip ' + (pos > n / 2 ? 'before' : '')}>
            <strong>{pos ? dateLabel(longest.months[pos - 1]!.date, locale, 'day') : t.start}</strong>
            {valuesAt.map(({r, first, sampled}) => <div key={r.strategy}>
              <span className={r.strategy}>{t[r.strategy]}</span> <b>{money(sampled[pos] ?? 0n, s.currency, locale)}</b>
              {pos > 0 && first === pos && <small>{t.firstMarker} · {s.debts.find((d) => d.id === r.first?.id)?.name}</small>}
            </div>)}
            {referenceValue && guide && <div><span>{guide.reference}</span><b>{referenceValue}</b></div>}
          </div>
        </div>}
      </div>
    </div>
    <div className={'legend' + (guide ? ' guide-legend' : '')}>
      {data.map(({r}) => {
        const muted = Boolean(guide?.highlight && guide.highlight !== r.strategy)
        return guide
          ? <span key={r.strategy} className={muted ? 'guide-muted' : undefined}><Swatch strategy={r.strategy} />{t[r.strategy]}</span>
          : <button type="button" key={r.strategy} aria-pressed={!hidden.includes(r.strategy)}
            onClick={() => setHidden((prev) => prev.includes(r.strategy) ? prev.filter((k) => k !== r.strategy) :
              prev.length === data.length - 1 ? [] : [...prev, r.strategy])}>
            <Swatch strategy={r.strategy} />{t[r.strategy]}
          </button>
      })}
      {guide && referencePath && <span className="guide-reference">{guide.reference}</span>}
      <span className="legend-note"><i />{t.firstMarker}</span>
    </div>
  </section>
}
