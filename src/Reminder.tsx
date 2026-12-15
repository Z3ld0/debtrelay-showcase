import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { X } from '@phosphor-icons/react'
import {
  createReminderIcs,
  isReminder,
  localTimeZone,
  REMINDER_FILENAME,
  validateLocalDateTime,
} from './calendar'
import type { Reminder, ReminderDateTimeIssue } from './calendar'
import type { Debt, Locale } from './types'
import './reminder.css'

interface ReminderCopy {
  title: string
  debt: string
  date: string
  time: string
  zone: string
  zoneNote: string
  alarm: string
  alarmNote: string
  save: string
  saved: string
  download: string
  importNote: string
  privacyNote: string
  delete: string
  close: string
  errors: Record<ReminderDateTimeIssue, string>
  exportError: string
}

const copy: Record<Locale, ReminderCopy> = {
  'en-CA': {
    title: 'Reminder',
    debt: 'For this debt',
    date: 'Date',
    time: 'Time',
    zone: 'Time zone',
    zoneNote: 'The time is in this zone, even if you travel.',
    alarm: 'Add a calendar alert at the start',
    alarmNote: 'DebtRelay does not send notifications. The optional alert is handled by your calendar.',
    save: 'Save reminder',
    saved: 'Reminder saved in DebtRelay.',
    download: 'Download .ics',
    importNote: 'Add the downloaded file to your calendar. Editing or deleting the reminder in DebtRelay won’t change an event you’ve already imported.',
    privacyNote: 'The event has a neutral title. It omits the creditor’s name, the balance and the payment amount.',
    delete: 'Delete reminder',
    close: 'Close',
    errors: {
      required: 'Choose a date and time.',
      'invalid-date': 'Choose a valid date.',
      'invalid-time': 'Choose a valid time.',
      'invalid-zone': 'The time zone is not valid. Reopen this reminder to use your local time zone.',
      'nonexistent-time': 'That local time does not exist because of a clock change. Choose another time.',
    },
    exportError: 'The calendar file could not be created. Check the date, time and time zone.',
  },
  'es-MX': {
    title: 'Recordatorio',
    debt: 'Para esta deuda',
    date: 'Fecha',
    time: 'Hora',
    zone: 'Zona horaria',
    zoneNote: 'La hora corresponde a esta zona aunque viajes.',
    alarm: 'Agregar una alerta al inicio en el calendario',
    alarmNote: 'DebtRelay no envía notificaciones. El calendario administra la alerta opcional.',
    save: 'Guardar recordatorio',
    saved: 'Recordatorio guardado en DebtRelay.',
    download: 'Descargar .ics',
    importNote: 'Agrega el archivo descargado a tu calendario. Si editas o borras el recordatorio en DebtRelay, el evento que ya importaste no cambia.',
    privacyNote: 'El evento tiene un título neutro. Omite el nombre del acreedor, el saldo y el importe del pago.',
    delete: 'Eliminar recordatorio',
    close: 'Cerrar',
    errors: {
      required: 'Elige una fecha y una hora.',
      'invalid-date': 'Elige una fecha válida.',
      'invalid-time': 'Elige una hora válida.',
      'invalid-zone': 'La zona horaria no es válida. Vuelve a abrir el recordatorio para usar la zona local.',
      'nonexistent-time': 'Esa hora local no existe por un cambio de horario. Elige otra hora.',
    },
    exportError: 'No se pudo crear el archivo de calendario. Revisa la fecha, la hora y la zona horaria.',
  },
  'fr-CA': {
    title: 'Rappel',
    debt: 'Pour cette dette',
    date: 'Date',
    time: 'Heure',
    zone: 'Fuseau horaire',
    zoneNote: 'L’heure correspond à ce fuseau, même en voyage.',
    alarm: 'Ajouter une alerte au début de l’événement',
    alarmNote: 'DebtRelay n’envoie pas de notifications. Votre calendrier gère l’alerte facultative.',
    save: 'Enregistrer le rappel',
    saved: 'Rappel enregistré dans DebtRelay.',
    download: 'Télécharger .ics',
    importNote: 'Ajoutez le fichier téléchargé à votre calendrier. Si vous modifiez ou supprimez le rappel dans DebtRelay, l’événement déjà importé reste tel quel.',
    privacyNote: 'L’événement porte un titre neutre. Le nom du créancier, le solde et le montant du paiement n’y figurent pas.',
    delete: 'Supprimer le rappel',
    close: 'Fermer',
    errors: {
      required: 'Choisissez une date et une heure.',
      'invalid-date': 'Choisissez une date valide.',
      'invalid-time': 'Choisissez une heure valide.',
      'invalid-zone': 'Le fuseau horaire est invalide. Rouvrez le rappel pour utiliser votre fuseau local.',
      'nonexistent-time': 'Cette heure locale n’existe pas à cause d’un changement d’heure. Choisissez une autre heure.',
    },
    exportError: 'Le fichier calendrier n’a pas pu être créé. Vérifiez la date, l’heure et le fuseau horaire.',
  },
}

export interface ReminderDialogProps {
  debt: Debt
  locale: Locale
  reminder?: Reminder
  onSave: (item: Reminder) => void
  onDelete: () => void
  onClose: () => void
}

function newId(): string {
  const cryptoApi = globalThis.crypto
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID()
  if (!cryptoApi?.getRandomValues) throw new Error('Secure random values are unavailable')
  return [...cryptoApi.getRandomValues(new Uint8Array(16))].map(value => value.toString(16).padStart(2, '0')).join('')
}

export function ReminderDialog({ debt, locale, reminder, onSave, onDelete, onClose }: ReminderDialogProps) {
  const t = copy[locale]
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const [date, setDate] = useState(reminder?.date ?? '')
  const [time, setTime] = useState(reminder?.time ?? '')
  const zone = reminder?.zone ?? localTimeZone()
  const [alarm, setAlarm] = useState(reminder?.alarm ?? false)
  const [attempted, setAttempted] = useState(false)
  const [saved, setSaved] = useState(false)
  const [exportError, setExportError] = useState(false)
  const issue = validateLocalDateTime(date, time, zone)

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    titleRef.current?.focus({ preventScroll: true })
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [])

  function currentReminder(): Reminder | null {
    const item: Reminder = {
      id: reminder?.id ?? 'new-reminder',
      debtId: debt.id,
      date,
      time,
      zone,
      alarm,
    }
    return isReminder(item) ? item : null
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAttempted(true)
    const item = currentReminder()
    if (!item) return
    onSave({ ...item, id: reminder?.id ?? newId() })
    setSaved(true)
    setExportError(false)
  }

  function downloadCalendar() {
    setAttempted(true)
    setExportError(false)
    const item = currentReminder()
    if (!item) return

    try {
      const calendar = createReminderIcs(item, window.location.origin, import.meta.env.BASE_URL, locale)
      const objectUrl = URL.createObjectURL(new Blob([calendar], { type: 'text/calendar;charset=utf-8' }))
      const anchor = document.createElement('a')
      anchor.href = objectUrl
      anchor.download = REMINDER_FILENAME
      anchor.hidden = true
      document.body.append(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(objectUrl)
    } catch {
      setExportError(true)
    }
  }

  const error = attempted && issue ? t.errors[issue] : ''

  return (
    <dialog
      ref={dialogRef}
      className="modal reminder-modal"
      data-testid="reminder-dialog"
      aria-labelledby="reminder-title"
      aria-describedby="reminder-private-note"
      onCancel={event => { event.preventDefault(); onClose() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}
    >
      <div className="modal-inner reminder-inner">
        <div className="modal-head reminder-head">
          <div>
            <h2 id="reminder-title" ref={titleRef} tabIndex={-1}>{t.title}</h2>
            <p className="reminder-debt-label">{t.debt}</p>
            <p className="reminder-debt"><strong>{debt.name}</strong></p>
          </div>
          <button className="dismiss" type="button" aria-label={t.close} onClick={onClose}><X size={20} aria-hidden="true" /></button>
        </div>

        <form className="reminder-form" onSubmit={save} noValidate>
          <div className="reminder-fields">
            <label className="reminder-field" htmlFor="reminder-date">
              <span>{t.date}</span>
              <input
                id="reminder-date"
                data-testid="reminder-date"
                type="date"
                required
                value={date}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'reminder-error' : undefined}
                onChange={event => { setDate(event.target.value); setSaved(false); setExportError(false) }}
              />
            </label>
            <label className="reminder-field" htmlFor="reminder-time">
              <span>{t.time}</span>
              <input
                id="reminder-time"
                data-testid="reminder-time"
                type="time"
                step="60"
                required
                value={time}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'reminder-error' : undefined}
                onChange={event => { setTime(event.target.value); setSaved(false); setExportError(false) }}
              />
            </label>
          </div>

          <div className="reminder-zone">
            <span>{t.zone}</span>
            <code data-testid="reminder-zone">{zone}</code>
            <small>{t.zoneNote}</small>
          </div>

          {error && <p id="reminder-error" className="reminder-error" role="alert">{error}</p>}
          {exportError && <p className="reminder-error" role="alert">{t.exportError}</p>}
          {saved && <p className="reminder-saved" role="status">{t.saved}</p>}

          <label className="reminder-alarm">
            <input
              data-testid="reminder-alarm"
              type="checkbox"
              checked={alarm}
              onChange={event => { setAlarm(event.target.checked); setSaved(false) }}
            />
            <span>{t.alarm}<small>{t.alarmNote}</small></span>
          </label>

          <p id="reminder-private-note" className="reminder-note">{t.privacyNote}</p>
          <p className="reminder-note">{t.importNote}</p>

          <div className="reminder-actions">
            {reminder && <button className="reminder-delete" type="button" data-testid="reminder-delete" onClick={onDelete}>{t.delete}</button>}
            <button className="reminder-download" type="button" data-testid="reminder-download" onClick={downloadCalendar}>{t.download}</button>
            <button className="action primary reminder-save" type="submit" data-testid="reminder-save">{t.save}</button>
          </div>
        </form>
      </div>
    </dialog>
  )
}
