import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowsClockwise, ArrowClockwise, ClockCounterClockwise, DownloadSimple, FileCsv, LockSimple, Trash, X, WifiSlash, Flask, PlayCircle, FileLock, ArrowRight } from '@phosphor-icons/react'
import { Header, Controls } from './ui/Controls'
import { Results } from './Results'
import { localizeScenario, project, useReport } from './useReport'
import { useBook } from './useBook'
import { convertedBook, newBook, withEntry, withScenario, type Book } from './book'
import { reconcile, type Entry } from './ledger'
import { ReminderDialog } from './Reminder'
import { PaymentDialog } from './ui/PaymentDialog'
import { History, PlanSummary } from './Records'
import { trackingCopy } from './trackingCopy'
import { Guide } from './Guide'
import { BackupDialog } from './BackupDialog'
import { WindfallDialog } from './WindfallDialog'
import { windfallCopy } from './windfallCopy'
import { guideCopy } from './guideCopy'
import { empty, example, preferred } from './scenario'
import { formatDecimal, published } from './money'
import { copy, dateLabel } from './copy'
import { download, type Report } from './export'
import { registerPwa, setManifest } from './pwa'
import { installUpdate, type Session } from './update'
import type { Conversion } from './types'

type Dialog = 'clear' | 'load' | 'export' | 'help' | 'install' | 'history'
type Editor = {kind:'payment'; debtId:string; entry?:Entry} | {kind:'reminder'; debtId:string}
interface Prompt extends Event { prompt(): Promise<unknown> }
const ios = /iPhone|iPod|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const standalone = window.matchMedia('(display-mode: standalone)').matches || Boolean((navigator as Navigator & {standalone?: boolean}).standalone)
const defaultLocale = preferred(navigator.languages || [navigator.language])
const backupLabels = {
  'en-CA': {open:'Backup', restored:'Backup restored.'},
  'es-MX': {open:'Respaldo', restored:'Se restauró el respaldo.'},
  'fr-CA': {open:'Sauvegarde', restored:'La sauvegarde a été restaurée.'},
}

function Signature() {
  const [year, setYear] = useState(() => new Date().getFullYear())
  useLayoutEffect(() => {
    // A standalone window can resume in January without loading a new page.
    const refresh = () => setYear(new Date().getFullYear())
    window.addEventListener('pageshow', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('pageshow', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  return <span className="signature" lang="en" translate="no">
    Made by <a href="https://www.ycojuc.dev/" target="_blank" rel="noopener noreferrer">Yediel Cojuc</a> · Z3ld0 · {year}
  </span>
}

// The thin filaments share the curves of the three paths in the app mark.
function RelayArt() {
  const id = useId()
  return <svg className="relay-art" viewBox="0 0 720 156" aria-hidden="true" preserveAspectRatio="none">
    <defs>
      <linearGradient id={id} x1="0" y1="0" x2="1" y2="0">
        <stop stopColor="#1358ff" stopOpacity="0"/><stop offset=".33" stopColor="#145dff" />
        <stop offset=".5" stopColor="#5ea6ff" /><stop offset=".62" stopColor="#645cff" /><stop offset=".77" stopColor="#e23c77" stopOpacity=".58" />
        <stop offset="1" stopColor="#170f88" stopOpacity="0"/>
      </linearGradient>
    </defs>
    <g fill="none" stroke={`url(#${id})`} strokeWidth=".85">
      {Array.from({length: 31}, (_, i) => <path key={i} opacity={.2 + i / 70}
        d={`M0 ${112 - i * 1.7} C180 ${142-i*3} 216 ${-8+i*4.4} 364 ${62+i*.4} S500 ${18+i*4.9} 720 ${64+i*1.6}`}/>)}
    </g>
  </svg>
}

export function App({restored}: {restored?: Session | null}) {
  const [locale, setLocale] = useState(restored?.locale ?? defaultLocale)
  const {book,commit,replace,saved,save,issue} = useBook(restored)
  const [tool,setTool] = useState<'backup'|'windfall'|null>(null)
  const [replaced,setReplaced] = useState(false)
  const {scenario:raw,conversions,demo,entries,reminders,original} = book
  const [editor,setEditor] = useState<Editor|null>(null)
  const [reference,setReference] = useState(false)
  const focusPlan = useRef(false)
  const [sessionId, setSessionId] = useState(0)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [guideTrigger, setGuideTrigger] = useState<HTMLButtonElement | null>(null)
  const [installed, setInstalled] = useState(standalone)
  const [ready, setReady] = useState(false)
  const [update, setUpdate] = useState<ServiceWorker>()
  const [updating, setUpdating] = useState(false)
  const [failure, setFailure] = useState<'lost' | 'retry' | null>(restored === null ? 'lost' : null)
  const prompt = useRef<Prompt | null>(null)
  const modal = useRef<HTMLDialogElement>(null)
  const t = copy[locale]
  const labels = trackingCopy[locale]
  const scenario = useMemo(() => localizeScenario(raw,locale),[raw,locale])
  const initial = useReport(original?.scenario ?? raw,locale,original?.conversions ?? conversions)
  const ledger = useMemo(() => entries.length ? reconcile(scenario,entries) : null,[scenario,entries])
  const displayOriginal = Boolean(original && (reference || ledger?.error))
  const current = useMemo<Report>(() => {
    if (!original || ledger?.error) return initial
    if (!ledger) return {scenario,locale,conversions,results:project(scenario)}
    return {scenario:ledger.scenario,locale,conversions,results:ledger.results,
      tracking:{entries,cutoff:ledger.cutoff,start:scenario.start,balances:ledger.balances}}
  },[original,ledger,initial,scenario,locale,conversions,entries])
  const report = displayOriginal ? initial : current
  const editedDebt = editor && scenario.debts.find(d => d.id === editor.debtId)
  const count = entries.length + reminders.length
  const hasHistory = Boolean(count || original)
  const history = () => setDialog('history')
  const storageWarning = issue && <p className="storage-error" role="alert">{labels[issue]}
    {issue === 'storageError' && <button onClick={() => save(false)}>{labels.removeCopy}</button>}
  </p>

  useEffect(() => {
    if (!editor && !dialog && focusPlan.current) {
      focusPlan.current = false
      const panel = document.querySelector<HTMLElement>('[data-testid=plan-summary]')
      panel?.focus({preventScroll:true})
      panel?.scrollIntoView({block:'nearest'})
    }
  },[editor,dialog])

  useLayoutEffect(() => {
    document.documentElement.lang = locale
    document.title = 'DebtRelay · ' + t.title
    document.querySelector('meta[name="description"]')?.setAttribute('content', t.title)
    setManifest(locale)
  }, [locale, t])

  useEffect(() => {
    function savePrompt(e: Event) { e.preventDefault(); prompt.current = e as Prompt }
    function done() { setInstalled(true); prompt.current = null }
    window.addEventListener('beforeinstallprompt', savePrompt)
    window.addEventListener('appinstalled', done)
    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      void registerPwa(setUpdate)
      void navigator.serviceWorker.ready.then(reg => {
        if (reg.scope === new URL(import.meta.env.BASE_URL, location.origin).href) setReady(true)
      })
    }
    return () => {
      window.removeEventListener('beforeinstallprompt', savePrompt)
      window.removeEventListener('appinstalled', done)
    }
  }, [])

  useEffect(() => {
    if (dialog) modal.current?.showModal()
    else modal.current?.close()
  }, [dialog])

  function applyBook(next:Book,reset=false) {
    setReplaced(false)
    commit(next,reset)
    setReference(false)
  }
  function restoreBook(next:Book) {
    if (!replace(next)) return false
    setSessionId(id => id + 1)
    setReference(false)
    setReplaced(true)
    return true
  }
  function record(entry:Entry) {
    const next = withEntry(book,entry)
    const {error} = reconcile(raw,next.entries)
    if (error) return error
    applyBook(next)
    focusPlan.current = true
    setEditor(null)
    setDialog(null)
    return null
  }
  function removeRecords(id?:string) {
    if (id) applyBook({...book,entries:entries.filter(e=>e.id!==id)})
    else applyBook({...book,entries:[],reminders:[],original:undefined})
  }
  function changeCurrency(code: string, fx?: Conversion): boolean {
    const next = fx ? convertedBook(book,fx) : newBook(empty(code),false)
    if (!next || next.scenario.currency !== code) return false
    applyBook(next)
    return true
  }
  function reset(useSample: boolean) {
    setSessionId(id => id + 1)
    applyBook(newBook(useSample ? example(scenario.currency) : empty(scenario.currency),useSample), true)
    setDialog(null)
  }
  function install() {
    if (prompt.current && !ios) {
      void prompt.current.prompt().catch(() => setDialog('install'))
      prompt.current = null
    } else setDialog('install')
  }
  async function reload() {
    if (!update) return
    setUpdating(true)
    setFailure(null)
    try {
      await installUpdate(update, {locale, ...book})
    } catch {
      setFailure('retry')
      setUpdating(false)
    }
  }

  const titles = {help: t.assumptions, export: t.export, install: t.install, clear: t.clearTitle, load: t.loadTitle, history:labels.title}
  return <>
    <a className="skip" href="#main">{t.skip}</a>
    <header className="top"><div className="wrap">
      <Header key={sessionId} locale={locale} scenario={scenario} onLocale={setLocale} onCurrency={changeCurrency}
        onHelp={() => setDialog('help')} onInstall={install} installed={installed} />
    </div></header>
    {(update || failure) && <aside className="update" role="status" data-testid="update">
      <ArrowsClockwise size={21}/><span>{failure ? t[failure] : t.update}</span>
      {update && <button className="action primary" data-testid="reload" disabled={updating} onClick={reload}>{updating ? t.updating : t.reload}</button>}
      {failure && !update && <button onClick={() => setFailure(null)} aria-label={t.close}><X/></button>}
    </aside>}
    <main className="wrap" id="main">
      <div className="intro">
        <RelayArt />
        <div className="intro-heading">
          <div className="title-row">
            <h1>{t.title}</h1>
            {demo && <span className="sample"><Flask size={15}/>{t.demo}</span>}
          </div>
          <div className="intro-links">
            <button className="guide-entry" data-testid="guide-start" aria-haspopup="dialog"
              onClick={event => setGuideTrigger(event.currentTarget)}>
              <PlayCircle size={19} weight="fill" aria-hidden="true"/>{guideCopy[locale].start}
            </button>
            <button className="history-link" aria-haspopup="dialog" data-testid="history" onClick={history}>
              <ClockCounterClockwise aria-hidden="true"/>{labels.history}
              {count > 0 && <span className="history-count">{count}</span>}
            </button>
          </div>
        </div>
        <div className="actions">
          {!demo && scenario.debts.length > 0 && <button className="action subtle" onClick={() => setDialog('load')}><ArrowClockwise/>{t.load}</button>}
          <button className="action subtle" data-testid="clear" aria-label={t.clear} title={t.clear} onClick={() => setDialog('clear')}><Trash/><span>{t.clear}</span></button>
          <button className="action subtle" data-testid="backup-open" aria-haspopup="dialog" onClick={() => setTool('backup')}>
            <FileLock aria-hidden="true"/>{backupLabels[locale].open}
          </button>
          <button className="action primary" data-testid="export" disabled={!report.scenario.debts.length} onClick={() => setDialog('export')}><FileCsv size={19} weight="bold"/>{t.export}</button>
        </div>
      </div>
      {replaced && <div className="restore-status" role="status" data-testid="restored">
        {backupLabels[locale].restored} · {scenario.currency} · {saved ? labels.saved : labels.session}
        <button className="dismiss" aria-label={t.close} onClick={() => setReplaced(false)}><X/></button>
      </div>}
      {dialog !== 'history' && storageWarning}
      {report.conversions.map((c, i) => <p key={i} className="conversion">
        {t.converted} · 1 {c.from} = {formatDecimal(c.rate, locale)} {c.to} · {dateLabel(c.date, locale, 'day')} · {c.source}
      </p>)}
      <div className="workspace">
        <Controls key={sessionId + scenario.currency} locale={locale} scenario={scenario}
          onChange={next => applyBook(withScenario(book,next))}
          onPayment={debt => setEditor({kind:'payment',debtId:debt.id})}
          onReminder={debt => setEditor({kind:'reminder',debtId:debt.id})}
          reminders={reminders.map(r=>r.debtId)} tracked={[...entries,...reminders].map(e=>e.debtId)}
          balances={ledger?.error === null ? ledger.balances : undefined}/>
        <div className="plan-column">
          {(hasHistory || saved) && <PlanSummary report={report} live={scenario} ledger={ledger}
            original={displayOriginal} hasOriginal={!!original} count={count} saved={saved}
            onHistory={history} onView={setReference}/>}
          {report.scenario.debts.length > 0 && <button className="windfall-link" aria-haspopup="dialog"
            data-testid="windfall-open" onClick={() => setTool('windfall')}>
            <svg viewBox="0 0 38 30" width="38" height="30" fill="none" strokeWidth="2.4" aria-hidden="true">
              <path d="M2 15H10C21 15 17 4 29 4H36" stroke="#548aff"/>
              <path d="M10 15H36" stroke="#5bd7fc" strokeDasharray="6 3"/>
              <path d="M10 15C21 15 17 26 29 26H36" stroke="#b590ff" strokeDasharray="1 4" strokeLinecap="round"/>
              <circle cx="6" cy="15" r="4" fill="#86adff"/>
            </svg>
            {windfallCopy[locale].title}<ArrowRight size={19} aria-hidden="true"/>
          </button>}
          <Results key={sessionId + (displayOriginal ? 'original' : 'current')} report={report}
            onDemo={() => hasHistory || saved ? setDialog('load') : reset(true)} />
        </div>
      </div>
    </main>
    <footer className="wrap"><Signature/>
      <button onClick={() => setDialog('help')}><LockSimple size={16}/>{t.assumptions}</button>
      <span><WifiSlash size={16}/>{ready ? t.offline : t.onlineOnly}</span>
    </footer>
    <dialog className="modal" ref={modal} aria-labelledby="modal-title" onCancel={() => setDialog(null)}
      onClick={e => { if (e.target === modal.current) setDialog(null) }}>
      {dialog && <div className="modal-inner">
        <div className="modal-head"><h2 id="modal-title">{titles[dialog]}</h2>
          <button className="dismiss" aria-label={t.close} onClick={() => setDialog(null)}><X size={20}/></button>
        </div>
        {dialog === 'help' && <>
          <button className="guide-entry" data-testid="guide-replay" aria-haspopup="dialog"
            onClick={event => setGuideTrigger(event.currentTarget)}>
            <PlayCircle size={20} weight="fill" aria-hidden="true"/>{guideCopy[locale].replay}
          </button>
          {t.rules.map(text => <p key={text}>{text}</p>)}
          <p>{labels.assumptions}</p><p>{labels.budget}</p>
          <p>{t.notice}</p><p>{t.privacy}</p><p>{t.catalogue} · SIX ISO 4217 · {published}</p>
        </>}
        {dialog === 'history' && <>
          {storageWarning}
          <History locale={locale} book={{...book,scenario}} saved={saved} onSave={save}
            onDelete={removeRecords} onEdit={entry=>setEditor({kind:'payment',debtId:entry.debtId,entry})}
            onReminder={debtId=>setEditor({kind:'reminder',debtId})}/>
        </>}
        {dialog === 'install' && <div data-testid="install-guide" data-platform={ios ? 'ios' : 'other'}>
          <p>{ios ? t.ios : t.other}</p><p>{ready ? t.offline : t.onlineOnly}</p>
        </div>}
        {dialog === 'export' && <>
          {original && <p>{displayOriginal ? labels.original : labels.adjusted}
            {report.tracking && <> · {labels.asOf} {dateLabel(report.tracking.cutoff,locale,'day')}</>}</p>}
          {(['comparison', 'schedule'] as const).map(k => <button key={k} className="download" data-testid={k}
            onClick={() => download(k, report)}><FileCsv size={24}/>{t[k]} <small>CSV</small><DownloadSimple size={19}/></button>)}
          <p>{t.exportHint} {report.tracking && labels.exported}</p>
        </>}
        {(dialog === 'clear' || dialog === 'load') && <>
          <p>{dialog === 'clear' ? t.clearText : t.loadText}</p>
          {(hasHistory || saved) && <p>{labels.clear}</p>}
          <div className="confirm">
            <button className="action" onClick={() => setDialog(null)}>{t.cancel}</button>
            <button className="action primary" data-testid="confirm" onClick={() => reset(dialog === 'load')}>{t[dialog]}</button>
          </div>
        </>}
      </div>}
    </dialog>
    {editor?.kind === 'payment' && editedDebt && <PaymentDialog debt={editedDebt} locale={locale}
      entry={editor.entry} start={scenario.start} end={scenario.end} onSave={record} onClose={()=>setEditor(null)}/>}
    {editor?.kind === 'reminder' && editedDebt && <ReminderDialog debt={editedDebt} locale={locale}
      reminder={reminders.find(r=>r.debtId===editor.debtId)} onClose={()=>setEditor(null)}
      onSave={item=>commit({...book,reminders:[...reminders.filter(r=>r.debtId!==editor.debtId),item]})}
      onDelete={()=>{
        commit({...book,reminders:reminders.filter(r=>r.debtId!==editor.debtId)})
        setEditor(null)
      }}/>}
    {tool === 'backup' && <BackupDialog book={book} locale={locale} saved={saved}
      onReplace={restoreBook} onClose={() => setTool(null)}/>}
    {tool === 'windfall' && <WindfallDialog report={report} original={displayOriginal} onClose={() => setTool(null)}/>}
    {guideTrigger && <Guide currency={scenario.currency} locale={locale} onLocale={setLocale}
      trigger={guideTrigger} art={<RelayArt/>} onExit={useData => {
        setGuideTrigger(null)
        if (useData) setDialog(null)
      }} />}
  </>
}
