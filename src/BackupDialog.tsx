import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent } from 'react'
import { CaretDown, DownloadSimple, LockKey, X } from '@phosphor-icons/react'
import { money } from './money'
import { copy, dateLabel } from './copy'
import { localizeScenario } from './useReport'
import { initialSelection, selectBackup, type Selection } from './backupSelection'
import { BackupError, decryptBackup, encryptBackup, type BackupData } from './backup'
import { backupCopy } from './backupCopy'
import type { Book } from './book'
import type { Locale } from './types'
import './backup.css'

type CopyKey = keyof typeof backupCopy['en-CA']
type ErrorKey = 'passwordRequired' | 'passwordMismatch' | 'fileRequired' | 'replaceError' | 'errorApp' | 'errorVersion' | 'errorFile' | 'errorPassword' | 'errorContent' | 'errorUnavailable' | 'errorReplace'
type Mode = 'create' | 'restore'

interface BackupDialogProps {
  book: Book
  locale: Locale
  saved: boolean
  onReplace: (next: Book) => boolean
  onClose: () => void
}

function t(locale: Locale, key: CopyKey, values?: Record<string, string | number>): string {
  let value: string = backupCopy[locale][key]
  for (const [name, replacement] of Object.entries(values ?? {})) value = value.replace(`{${name}}`, String(replacement))
  return value
}

function backupErrorKey(error: unknown): ErrorKey {
  if (!(error instanceof BackupError)) return 'errorApp'
  switch (error.code) {
    case 'app': return 'errorApp'
    case 'version': return 'errorVersion'
    case 'file': return 'errorFile'
    case 'password': return 'errorPassword'
    case 'content': return 'errorContent'
    case 'unavailable': return 'errorUnavailable'
  }
}

function localizedDate(value: string, locale: Locale) {
  return dateLabel(value, locale, 'day')
}

function countText(locale: Locale, singular: CopyKey, plural: CopyKey, count: number): string {
  return t(locale, count === 1 ? singular : plural, { count })
}

function ReviewDetails({data,locale}: {data:BackupData;locale:Locale}) {
  const {book,includeOriginal,includePlan} = data
  const labels = copy[locale]
  const s = localizeScenario(book.scenario,locale)
  const name = (id:string) => s.debts.find(debt=>debt.id===id)?.name
  const original = includeOriginal && book.original && localizeScenario(book.original.scenario,locale)
  const settings = (plan:typeof s) => <p>
    {labels.start} · {localizedDate(plan.start,locale)}<br/>
    {labels.until} · {localizedDate(plan.end,locale)}<br/>
    {labels.extra} · {money(plan.extra,plan.currency,locale)}<br/>
    {labels.threshold} · {money(plan.threshold,plan.currency,locale)}
  </p>
  return <div className="drbackup-breakdown">
    {includePlan ? <details>
      <summary>{t(locale,'activePlan')} · {s.currency}</summary>
      {settings(s)}
    </details> : <p>{t(locale,'noPlan')}</p>}
    {original && <details>
      <summary>{t(locale,'originalPlan')} · {original.currency}</summary>
      {settings(original)}
      {original.debts.map(d=><p key={d.id}>{d.name} · {money(d.balance,d.currency,locale)}</p>)}
    </details>}
    {Boolean(book.entries.length || book.reminders.length) && <details>
      <summary>{t(locale,'records')}</summary>
      {book.entries.map(e=><p key={e.id}>{t(locale,'payment')} · {name(e.debtId)} · {localizedDate(e.date,locale)} · {money(e.amount,s.currency,locale)}</p>)}
      {book.reminders.map(r=><p key={r.id}>{t(locale,'reminder')} · {name(r.debtId)} · {localizedDate(r.date,locale)} · {r.time} · {r.zone}</p>)}
    </details>}
  </div>
}

export function BackupDialog({ book, locale, saved, onReplace, onClose }: BackupDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const restoreFileRef = useRef<HTMLInputElement>(null)
  const previewHeadingRef = useRef<HTMLHeadingElement>(null)
  const closed = useRef(false)
  const operation = useRef(0)
  const busyRef = useRef(false)
  const [mode, setMode] = useState<Mode>('create')
  const [selection, setSelection] = useState<Selection>(() => initialSelection(book))
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [restoreFile, setRestoreFile] = useState<File | null>(null)
  const [restorePassword, setRestorePassword] = useState('')
  const [preview, setPreview] = useState<BackupData | null>(null)
  const [replaceConfirmed, setReplaceConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [messageKey, setMessageKey] = useState<CopyKey | null>(null)
  const [errorKey, setErrorKey] = useState<ErrorKey | null>(null)
  const localizedBookScenario = localizeScenario(book.scenario, locale)
  const allDebtsSelected = book.scenario.debts.length > 0 && book.scenario.debts.every((debt) => selection.debtIds.includes(debt.id))
  const originalAvailable = Boolean(book.original && selection.includePlan && allDebtsSelected)
  const currentDebtIds = new Set(book.scenario.debts.map((debt) => debt.id))
  const originalHasRemovedDebts = Boolean(book.original?.scenario.debts.some((debt) => !currentDebtIds.has(debt.id)))
  const originalCurrencyDiffers = Boolean(book.original && book.original.scenario.currency !== book.scenario.currency)
  const debtNames = new Map(localizedBookScenario.debts.map((debt) => [debt.id, debt.name]))
  const debtsById = new Map(book.scenario.debts.map((debt) => [debt.id, debt]))
  const errorMessage = errorKey ? t(locale, errorKey) : ''

  useLayoutEffect(() => {
    closed.current = false
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
    return () => dialog?.close()
  }, [])

  useEffect(() => () => {
    closed.current = true
    operation.current += 1
    busyRef.current = false
  }, [])

  useEffect(() => {
    if (preview) previewHeadingRef.current?.focus()
  }, [preview])

  function requestClose() {
    if (closed.current) return
    closed.current = true
    operation.current += 1
    busyRef.current = false
    setPassword('')
    setConfirmPassword('')
    setRestorePassword('')
    onClose()
  }

  function changeMode(next: Mode) {
    if (busyRef.current || next === mode) return
    operation.current += 1
    setMode(next)
    setPassword('')
    setConfirmPassword('')
    setRestoreFile(null)
    if (restoreFileRef.current) restoreFileRef.current.value = ''
    setRestorePassword('')
    setPreview(null)
    setReplaceConfirmed(false)
    setMessageKey(null)
    setErrorKey(null)
  }

  function togglePlan(checked: boolean) {
    setSelection((current) => ({ ...current, includePlan: checked, includeOriginal: checked && current.includeOriginal }))
  }

  function toggleOriginal(checked: boolean) {
    if (!originalAvailable) return
    setSelection((current) => ({ ...current, includeOriginal: checked }))
  }

  function toggleDebt(debtId: string, checked: boolean) {
    const associatedEntries = book.entries.filter((entry) => entry.debtId === debtId).map((entry) => entry.id)
    const associatedReminders = book.reminders.filter((reminder) => reminder.debtId === debtId).map((reminder) => reminder.id)
    setSelection((current) => {
      const debtIds = checked
        ? [...new Set([...current.debtIds, debtId])]
        : current.debtIds.filter((id) => id !== debtId)
      const entryIds = checked
        ? [...new Set([...current.entryIds, ...associatedEntries])]
        : current.entryIds.filter((id) => !associatedEntries.includes(id))
      const reminderIds = checked
        ? [...new Set([...current.reminderIds, ...associatedReminders])]
        : current.reminderIds.filter((id) => !associatedReminders.includes(id))
      const allSelected = book.scenario.debts.length > 0 && book.scenario.debts.every((debt) => debtIds.includes(debt.id))
      return { ...current, debtIds, entryIds, reminderIds, includeOriginal: allSelected && current.includeOriginal }
    })
  }

  function toggleEntry(entryId: string, checked: boolean) {
    setSelection((current) => ({
      ...current,
      entryIds: checked
        ? [...new Set([...current.entryIds, entryId])]
        : current.entryIds.filter((id) => id !== entryId),
    }))
  }

  function toggleReminder(reminderId: string, checked: boolean) {
    setSelection((current) => ({
      ...current,
      reminderIds: checked
        ? [...new Set([...current.reminderIds, reminderId])]
        : current.reminderIds.filter((id) => id !== reminderId),
    }))
  }

  function downloadEncryptedFile(contents: string) {
    const blob = new Blob([contents], { type: 'application/octet-stream' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'debtrelay-backup.debtrelay'
    link.style.display = 'none'
    document.body.append(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function createBackup() {
    if (busyRef.current) return
    if (selection.debtIds.length === 0) return
    setErrorKey(null)
    setMessageKey(null)
    if (password === '') {
      setErrorKey('passwordRequired')
      return
    }
    if (password !== confirmPassword) {
      setErrorKey('passwordMismatch')
      return
    }
    const id = ++operation.current
    busyRef.current = true
    setBusy(true)
    try {
      const data = selectBackup(book, selection)
      const encrypted = await encryptBackup(data, password)
      if (closed.current || id !== operation.current) return
      downloadEncryptedFile(encrypted)
      setMessageKey('downloaded')
    } catch (error) {
      if (!closed.current && id === operation.current) setErrorKey(backupErrorKey(error))
    } finally {
      if (!closed.current && id === operation.current) {
        busyRef.current = false
        setBusy(false)
        setPassword('')
        setConfirmPassword('')
      }
    }
  }

  async function reviewBackup() {
    if (busyRef.current) return
    setErrorKey(null)
    setMessageKey(null)
    setPreview(null)
    setReplaceConfirmed(false)
    if (!restoreFile) {
      setErrorKey('fileRequired')
      return
    }
    if (restorePassword === '') {
      setErrorKey('passwordRequired')
      return
    }
    const file = restoreFile
    const key = restorePassword
    const id = ++operation.current
    busyRef.current = true
    setBusy(true)
    try {
      const encrypted = await file.text()
      if (closed.current || id !== operation.current) return
      const data = await decryptBackup(encrypted, key)
      if (closed.current || id !== operation.current) return
      setPreview(data)
      setRestorePassword('')
    } catch (error) {
      if (!closed.current && id === operation.current) setErrorKey(backupErrorKey(error))
    } finally {
      if (!closed.current && id === operation.current) {
        busyRef.current = false
        setBusy(false)
        setRestorePassword('')
      }
    }
  }

  function replaceCurrentData() {
    if (busyRef.current || !preview || !replaceConfirmed) return
    setErrorKey(null)
    busyRef.current = true
    setBusy(true)
    try {
      if (onReplace(preview.book)) {
        requestClose()
        return
      }
      setErrorKey('replaceError')
    } catch {
      setErrorKey('errorReplace')
    } finally {
      if (!closed.current) {
        busyRef.current = false
        setBusy(false)
      }
    }
  }

  function fileChanged(event: ChangeEvent<HTMLInputElement>) {
    setRestoreFile(event.target.files?.[0] ?? null)
    setRestorePassword('')
    setPreview(null)
    setReplaceConfirmed(false)
    setErrorKey(null)
    setMessageKey(null)
  }

  const previewScenario = preview ? localizeScenario(preview.book.scenario, locale) : null
  const previewPlanCount = preview ? Number(preview.includePlan) + Number(preview.includeOriginal && Boolean(preview.book.original)) : 0
  const previewHasRecordedPayments = Boolean(preview?.book.entries.length)

  return (
    <dialog
      ref={dialogRef}
      className="drbackup-dialog"
      data-testid="backup-dialog"
      aria-labelledby="drbackup-title"
      onCancel={(event) => { event.preventDefault(); requestClose() }}
      onClick={(event) => { if (event.target === event.currentTarget) requestClose() }}
    >
      <div className="drbackup-shell">
        <header className="drbackup-header">
          <div className="drbackup-heading">
            <h2 id="drbackup-title">{t(locale, 'title')}</h2>
            <p>{t(locale, 'intro')}</p>
          </div>
          <button className="drbackup-close" type="button" onClick={requestClose} aria-label={t(locale, 'close')}><X size={19} aria-hidden="true" /></button>
        </header>

        <nav className="drbackup-modes" aria-label={t(locale, 'title')}>
          <button type="button" data-testid="backup-create" aria-pressed={mode === 'create'} disabled={busy} onClick={() => changeMode('create')}>{t(locale, 'createMode')}</button>
          <button type="button" data-testid="backup-restore" aria-pressed={mode === 'restore'} disabled={busy} onClick={() => changeMode('restore')}>{t(locale, 'restoreMode')}</button>
        </nav>

        {mode === 'create' ? (
          <section className="drbackup-pane" aria-labelledby="drbackup-create-title">
            <h3 id="drbackup-create-title">{t(locale, 'createTitle')}</h3>
            <p className="drbackup-pane-intro">{t(locale, 'createHelp')}</p>
            {book.scenario.debts.length === 0 ? <p className="drbackup-note"><LockKey size={16} aria-hidden="true" />{t(locale, 'noDebts')}</p> : null}

            <div className="drbackup-section">
              <label className="drbackup-choice" htmlFor="drbackup-plan-check">
                <input id="drbackup-plan-check" data-testid="backup-plan" type="checkbox" checked={selection.includePlan} disabled={busy} onChange={(event) => togglePlan(event.target.checked)} />
                <span><strong>{t(locale, 'plan')}</strong><small>{t(locale, 'planHelp')}</small></span>
              </label>
              <label className="drbackup-choice" htmlFor="drbackup-original-check">
                <input id="drbackup-original-check" data-testid="backup-original" type="checkbox" checked={selection.includeOriginal && originalAvailable} disabled={busy || !originalAvailable} onChange={(event) => toggleOriginal(event.target.checked)} />
                <span><strong>{t(locale, 'original')}</strong><small>{book.original ? t(locale, 'originalHelp') : t(locale, 'originalUnavailable')}</small></span>
              </label>
              {selection.includeOriginal && originalAvailable && originalHasRemovedDebts ? <p className="drbackup-note">{t(locale, 'originalFullNote')}</p> : null}
              {selection.includeOriginal && originalAvailable && originalCurrencyDiffers && book.original ? <p className="drbackup-note">{t(locale, 'originalCurrencyNote', { currency: book.original.scenario.currency })}</p> : null}
            </div>

            <div className="drbackup-section">
              <div className="drbackup-section-head"><strong>{t(locale, 'debtSection')}</strong><small>{selection.debtIds.length} / {book.scenario.debts.length}</small></div>
              <p className="drbackup-pane-intro">{t(locale, 'dependencyHelp')}</p>
              {book.scenario.debts.length > 0 && selection.debtIds.length === 0 ? <p className="drbackup-empty">{t(locale, 'noneSelected')}</p> : null}
              <div className="drbackup-list drbackup-debt-list">
                {localizedBookScenario.debts.map((debt, index) => (
                  <label key={debt.id} className="drbackup-choice" htmlFor={`drbackup-debt-${index}`}>
                    <input id={`drbackup-debt-${index}`} data-testid="backup-debt" data-debt-id={debt.id} type="checkbox" checked={selection.debtIds.includes(debt.id)} disabled={busy} onChange={(event) => toggleDebt(debt.id, event.target.checked)} />
                    <span><strong>{debt.name}</strong><small>{money(debt.balance, debt.currency, locale)}</small></span>
                  </label>
                ))}
              </div>
            </div>

            <details className="drbackup-records">
              <summary>{t(locale, 'records')} <span>{book.entries.length + book.reminders.length}</span><CaretDown size={15} aria-hidden="true" /></summary>
              <div className="drbackup-record-list">
                <div className="drbackup-section-head"><strong>{t(locale, 'payment')}</strong><small>{book.entries.length}</small></div>
                {book.entries.map((entry, index) => {
                  const debt = debtsById.get(entry.debtId)
                  const enabled = Boolean(debt && selection.debtIds.includes(entry.debtId) && selection.includePlan)
                  return (
                    <label key={entry.id} className="drbackup-record-choice" htmlFor={`drbackup-entry-${index}`}>
                      <input id={`drbackup-entry-${index}`} data-testid="backup-entry" data-entry-id={entry.id} type="checkbox" checked={selection.entryIds.includes(entry.id) && enabled} disabled={busy || !enabled} onChange={(event) => toggleEntry(entry.id, event.target.checked)} />
                      <span><strong>{debtNames.get(entry.debtId) ?? entry.debtId}</strong><small>{localizedDate(entry.date, locale)} · {money(entry.amount, debt?.currency ?? book.scenario.currency, locale)}</small></span>
                    </label>
                  )
                })}
                {book.entries.length === 0 ? <p className="drbackup-empty">{t(locale, 'noPayments')}</p> : null}

                <div className="drbackup-section-head"><strong>{t(locale, 'reminder')}</strong><small>{book.reminders.length}</small></div>
                {book.reminders.map((reminder, index) => {
                  const enabled = book.scenario.debts.some((debt) => debt.id === reminder.debtId && selection.debtIds.includes(debt.id))
                  return (
                    <label key={reminder.id} className="drbackup-record-choice" htmlFor={`drbackup-reminder-${index}`}>
                      <input id={`drbackup-reminder-${index}`} data-testid="backup-reminder" data-reminder-id={reminder.id} type="checkbox" checked={selection.reminderIds.includes(reminder.id) && enabled} disabled={busy || !enabled} onChange={(event) => toggleReminder(reminder.id, event.target.checked)} />
                      <span><strong>{debtNames.get(reminder.debtId) ?? reminder.debtId}</strong><small>{localizedDate(reminder.date, locale)} · {reminder.time}</small></span>
                    </label>
                  )
                })}
                {book.reminders.length === 0 ? <p className="drbackup-empty">{t(locale, 'noReminders')}</p> : null}
              </div>
            </details>

            <div className="drbackup-fields">
              <label className="drbackup-field" htmlFor="drbackup-password"><span>{t(locale, 'password')}</span><input id="drbackup-password" data-testid="backup-password" type="password" autoComplete="off" value={password} disabled={busy} onChange={(event) => { setPassword(event.target.value); setErrorKey(null); setMessageKey(null) }} /></label>
              <label className="drbackup-field" htmlFor="drbackup-password-confirm"><span>{t(locale, 'confirmPassword')}</span><input id="drbackup-password-confirm" data-testid="backup-confirm-password" type="password" autoComplete="off" value={confirmPassword} disabled={busy} onChange={(event) => { setConfirmPassword(event.target.value); setErrorKey(null); setMessageKey(null) }} /></label>
              <p className="drbackup-note"><LockKey size={16} aria-hidden="true" />{t(locale, 'passwordRecovery')}</p>
            </div>

            {errorKey ? <p className="drbackup-error" role="alert">{errorMessage}</p> : null}
            {messageKey ? <p className="drbackup-success" role="status">{t(locale, messageKey)}</p> : null}
            <div className="drbackup-button-row">
              <button className="drbackup-button drbackup-button-primary" type="button" data-testid="backup-download" disabled={busy || selection.debtIds.length === 0} onClick={() => void createBackup()}>
                <DownloadSimple size={17} aria-hidden="true" />{busy ? t(locale, 'creating') : t(locale, 'createAction')}
              </button>
            </div>
          </section>
        ) : (
          <section className="drbackup-pane" aria-labelledby="drbackup-restore-title">
            <h3 id="drbackup-restore-title" className={preview ? 'sr' : undefined}>{t(locale, 'restoreTitle')}</h3>
            {!preview && <p className="drbackup-pane-intro">{t(locale, 'restoreHelp')}</p>}

            {!preview ? (
              <>
                <div className="drbackup-field">
                  <span>{t(locale, 'file')}</span>
                  <label className="drbackup-file-picker" htmlFor="drbackup-file">
                    <span className="drbackup-file-picker-title">{t(locale, 'chooseFile')}</span>
                    <span id="drbackup-file-name" className="drbackup-file-name">{restoreFile?.name ?? t(locale, 'noFileSelected')}</span>
                    <input ref={restoreFileRef} id="drbackup-file" className="drbackup-file-native" data-testid="restore-file" type="file" accept=".debtrelay" disabled={busy} aria-label={t(locale, 'chooseFile')} aria-describedby="drbackup-file-name" onChange={fileChanged} />
                  </label>
                </div>
                <label className="drbackup-field" htmlFor="drbackup-restore-password"><span>{t(locale, 'restorePassword')}</span><input id="drbackup-restore-password" data-testid="restore-password" type="password" autoComplete="off" value={restorePassword} disabled={busy} onChange={(event) => { setRestorePassword(event.target.value); setErrorKey(null) }} /></label>
              </>
            ) : (
              <p className="drbackup-selected-file"><span>{t(locale, 'file')}</span><strong>{restoreFile?.name ?? t(locale, 'noFileSelected')}</strong></p>
            )}

            {errorKey ? <p className="drbackup-error" role="alert">{errorMessage}</p> : null}

            {!preview ? (
              <div className="drbackup-button-row">
                <button className="drbackup-button" type="button" data-testid="restore-cancel" disabled={busy} onClick={requestClose}>{t(locale, 'cancel')}</button>
                <button className="drbackup-button drbackup-button-primary" type="button" data-testid="restore-review" disabled={busy} onClick={() => void reviewBackup()}>{busy ? t(locale, 'reviewing') : t(locale, 'reviewAction')}</button>
              </div>
            ) : (
              <div className="drbackup-preview" data-testid="restore-preview" aria-live="polite" aria-labelledby="drbackup-preview-title">
                <h3 id="drbackup-preview-title" ref={previewHeadingRef} tabIndex={-1}>{t(locale, 'previewTitle')}</h3>
                <div className="drbackup-counts">
                  <span>{countText(locale, 'debtOne', 'debtsMany', preview.book.scenario.debts.length)}</span>
                  <span>{countText(locale, 'planOne', 'plansMany', previewPlanCount)}</span>
                  <span>{countText(locale, 'paymentOne', 'paymentsMany', preview.book.entries.length)}</span>
                  <span>{countText(locale, 'reminderOne', 'remindersMany', preview.book.reminders.length)}</span>
                </div>
                <strong className="drbackup-plan-label">{t(locale, 'includedDebts')}</strong>
                {previewScenario && previewScenario.debts.length ? (
                  <ul className="drbackup-preview-debts">
                    {previewScenario.debts.map((debt) => <li key={debt.id}><span>{debt.name}</span><small>{money(debt.balance, debt.currency, locale)}</small></li>)}
                  </ul>
                ) : <p className="drbackup-empty">{t(locale, 'noDebts')}</p>}
                {previewHasRecordedPayments && !preview.includeOriginal ? <p className="drbackup-pane-intro">{t(locale, 'referencePlanNote')}</p> : null}
                <ReviewDetails data={preview} locale={locale}/>

                <div className="drbackup-replace-warning">
                  <strong>{t(locale, 'replaceWarning')}</strong>
                  {saved ? <small>{t(locale, 'savedWarning')}</small> : null}
                </div>
                <label className="drbackup-replace-check"><input type="checkbox" checked={replaceConfirmed} disabled={busy} onChange={(event) => { setReplaceConfirmed(event.target.checked); setErrorKey(null) }} /><span>{t(locale, 'confirmReplace')}</span></label>
                <div className="drbackup-button-row">
                  <button className="drbackup-button" type="button" data-testid="restore-cancel" disabled={busy} onClick={requestClose}>{t(locale, 'cancel')}</button>
                  <button className="drbackup-button drbackup-button-primary" type="button" data-testid="restore-confirm" disabled={busy || !replaceConfirmed} onClick={replaceCurrentData}>{t(locale, 'replaceAction')}</button>
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </dialog>
  )
}
