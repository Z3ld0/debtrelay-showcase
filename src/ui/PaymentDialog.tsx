import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { X } from '@phosphor-icons/react'
import { formatInput, parseMoney } from '../money'
import type { Entry, Ledger } from '../ledger'
import type { Debt, Locale } from '../types'
import './payments.css'

interface PaymentDialogProps {
  debt: Debt
  locale: Locale
  entry?: Entry
  start: string
  end: string
  onSave: (item: Entry) => Ledger['error']
  onClose: () => void
}

const text = {
  'en-CA': {
    title: 'Record a payment', editTitle: 'Edit payment', name: 'Payment for {name}', date: 'Payment date', amount: 'Amount',
    confirmedBalance: 'Creditor-confirmed balance after payment', optional: 'Optional', estimateTitle: 'Estimated balance',
    estimateHelp: 'We add interest once per month from the start of the plan, using the nominal annual rate divided by 12. We subtract only recorded payments. A confirmed balance replaces the estimate.',
    confirmedHelp: 'Leave blank for an estimate. Enter 0 if you paid off the debt.', dateRange: 'From {start} to {end}.', dateRangeUnbounded: 'From {start} onward.',
    save: 'Save payment', cancel: 'Cancel', close: 'Close',
    amountError: 'Enter an amount greater than zero.', balanceError: 'Enter a confirmed balance of zero or more.',
    dateError: 'Choose a date from the first day of the plan month through its end date.',
    duplicate: 'A payment for this amount and debt is already recorded on this date.', excess: 'The payment is greater than the remaining balance.',
    debt: 'This debt is no longer in the plan.', scenario: 'The plan changed. Review the payment and try again.',
  },
  'es-MX': {
    title: 'Registrar pago', editTitle: 'Editar pago', name: 'Pago de {name}', date: 'Fecha del pago', amount: 'Monto',
    confirmedBalance: 'Saldo confirmado por el acreedor después del pago', optional: 'Opcional', estimateTitle: 'Saldo estimado',
    estimateHelp: 'Desde el inicio del plan, sumamos intereses una vez al mes con la tasa anual nominal dividida entre 12. Restamos solo los pagos registrados. El saldo confirmado sustituye la estimación.',
    confirmedHelp: 'Déjalo vacío para ver una estimación. Escribe 0 si ya liquidaste la deuda.', dateRange: 'Del {start} al {end}.', dateRangeUnbounded: 'Desde {start} en adelante.',
    save: 'Guardar pago', cancel: 'Cancelar', close: 'Cerrar',
    amountError: 'Ingresa un monto mayor que cero.', balanceError: 'Ingresa un saldo confirmado de cero o más.',
    dateError: 'Elige una fecha desde el primer día del mes inicial hasta la fecha final del plan.',
    duplicate: 'Ya hay un pago por ese monto para esta deuda en esa fecha.', excess: 'El pago supera el saldo restante.',
    debt: 'Esta deuda ya no forma parte del plan.', scenario: 'El plan cambió. Revisa el pago e inténtalo de nuevo.',
  },
  'fr-CA': {
    title: 'Enregistrer un paiement', editTitle: 'Modifier le paiement', name: 'Paiement pour {name}', date: 'Date du paiement', amount: 'Montant',
    confirmedBalance: 'Solde confirmé par le créancier après le paiement', optional: 'Facultatif', estimateTitle: 'Solde estimé',
    estimateHelp: 'Depuis le début du plan, les intérêts sont ajoutés une fois par mois au taux annuel nominal divisé par 12. Seuls les paiements inscrits sont déduits. Le solde confirmé remplace l’estimation.',
    confirmedHelp: 'Laissez le champ vide pour obtenir une estimation. Entrez 0 si la dette est remboursée.', dateRange: 'Du {start} au {end}.', dateRangeUnbounded: 'À partir du {start}.',
    save: 'Enregistrer le paiement', cancel: 'Annuler', close: 'Fermer',
    amountError: 'Saisissez un montant supérieur à zéro.', balanceError: 'Saisissez un solde confirmé égal ou supérieur à zéro.',
    dateError: 'Choisissez une date entre le premier jour du mois initial et la date de fin du plan.',
    duplicate: 'Un paiement de ce montant pour cette dette est déjà enregistré à cette date.', excess: 'Le paiement dépasse le solde restant.',
    debt: 'Cette dette ne fait plus partie du plan.', scenario: 'Le plan a changé. Vérifiez le paiement et réessayez.',
  },
} satisfies Record<Locale, Record<string, string>>

type PaymentTextKey = keyof typeof text['en-CA']
function t(locale: Locale, key: PaymentTextKey, values?: Record<string, string>): string {
  let message: string = text[locale][key]
  for (const [name, value] of Object.entries(values ?? {})) message = message.replace(`{${name}}`, value)
  return message
}

function localDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function displayDate(value: string, locale: Locale): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return value
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00Z`))
}

export function PaymentDialog({ debt, locale, entry, start, end, onSave, onClose }: PaymentDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [itemId] = useState(() => entry?.id ?? crypto.randomUUID())
  const firstAllowedDate = /^\d{4}-\d{2}-\d{2}$/.test(start) ? `${start.slice(0, 7)}-01` : ''
  const today = localDate(new Date())
  const suggestedDate = firstAllowedDate && today < firstAllowedDate ? firstAllowedDate : today > end ? end : today
  const [date, setDate] = useState(entry?.date ?? suggestedDate)
  const [amountDraft, setAmountDraft] = useState(() => entry ? formatInput(entry.amount, debt.currency, locale) : '')
  const [confirmedDraft, setConfirmedDraft] = useState(() => entry?.confirmed === undefined ? '' : formatInput(entry.confirmed, debt.currency, locale))
  const [error, setError] = useState<Ledger['error']>(null)
  const previousLocale = useRef(locale)
  const amountLabelId = 'drui-payment-amount-label'
  const confirmedLabelId = 'drui-payment-confirmed-label'
  const estimateId = 'drui-payment-estimate'
  const validDateRange = Boolean(firstAllowedDate && end && firstAllowedDate <= end)
  const inRange = validDateRange && /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= firstAllowedDate && date <= end

  useLayoutEffect(() => {
    const previous = previousLocale.current
    if (previous !== locale) {
      const amount = parseMoney(amountDraft, debt.currency, previous)
      const confirmed = confirmedDraft.trim() ? parseMoney(confirmedDraft, debt.currency, previous) : null
      if (amount !== null) setAmountDraft(formatInput(amount, debt.currency, locale))
      if (confirmed !== null) setConfirmedDraft(formatInput(confirmed, debt.currency, locale))
    }
    previousLocale.current = locale
  }, [locale, debt.currency, amountDraft, confirmedDraft])

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
    return () => {
      if (dialog?.open) dialog.close()
    }
  }, [])

  const ledgerErrors: Record<Exclude<Ledger['error'], null>, string> = {
    duplicate: text[locale].duplicate,
    amount: text[locale].amountError,
    balance: text[locale].balanceError,
    date: text[locale].dateError,
    debt: text[locale].debt,
    excess: text[locale].excess,
    scenario: text[locale].scenario,
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    const amount = parseMoney(amountDraft, debt.currency, locale)
    if (!inRange) {
      setError('date')
      return
    }
    if (amount === null || amount <= 0n) {
      setError('amount')
      return
    }
    let confirmed: bigint | undefined
    if (confirmedDraft.trim()) {
      const parsed = parseMoney(confirmedDraft, debt.currency, locale)
      if (parsed === null || parsed < 0n) {
        setError('balance')
        return
      }
      confirmed = parsed
    }
    const item: Entry = {
      id: itemId,
      debtId: debt.id,
      date,
      amount,
      ...(confirmed === undefined ? {} : { confirmed }),
    }
    setError(onSave(item))
  }

  const dateRange = validDateRange
    ? end >= '9999-12-31'
      ? t(locale, 'dateRangeUnbounded', { start: displayDate(firstAllowedDate, locale) })
      : t(locale, 'dateRange', { start: displayDate(firstAllowedDate, locale), end: displayDate(end, locale) })
    : text[locale].dateError

  return (
    <dialog
      ref={dialogRef}
      className="drui-dialog drui-payment-dialog"
      data-testid="payment-dialog"
      aria-labelledby="drui-payment-title"
      onCancel={(event) => { event.preventDefault(); onClose() }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose() }}
    >
      <form className="drui-payment-form" autoComplete="off" onSubmit={submit} noValidate>
        <div className="drui-payment-head">
          <div>
            <h2 id="drui-payment-title">{t(locale, entry ? 'editTitle' : 'title')}</h2>
            <p>{t(locale, 'name', { name: debt.name })} <span aria-hidden="true">·</span> {debt.currency}</p>
          </div>
          <button className="drui-icon-button" type="button" onClick={onClose} aria-label={text[locale].close}><X size={19} aria-hidden="true" /></button>
        </div>

        <div className="drui-payment-fields">
          <label className="drui-payment-field">
            <span>{text[locale].date}</span>
            <input data-testid="payment-date" type="date" required value={date} min={firstAllowedDate || undefined} max={end || undefined} aria-invalid={error === 'date' || !validDateRange} aria-describedby="drui-payment-date-help" onChange={(event) => { setDate(event.target.value); setError(null) }} />
            <small id="drui-payment-date-help">{dateRange}</small>
          </label>

          <label className="drui-payment-field">
            <span id={amountLabelId}>{text[locale].amount} <span aria-hidden="true">({debt.currency})</span></span>
            <input data-testid="payment-amount" type="text" inputMode="decimal" required value={amountDraft} placeholder={formatInput(0n, debt.currency, locale)} aria-labelledby={amountLabelId} aria-invalid={error === 'amount' || error === 'duplicate' || error === 'excess'} onChange={(event) => { setAmountDraft(event.target.value); setError(null) }} />
          </label>

          <div className="drui-payment-estimate" id={estimateId}>
            <strong>{text[locale].estimateTitle}</strong>
            <p>{text[locale].estimateHelp}</p>
          </div>

          <label className="drui-payment-field">
            <span id={confirmedLabelId}>{text[locale].confirmedBalance} <em>{text[locale].optional}</em></span>
            <input data-testid="payment-confirmed" type="text" inputMode="decimal" value={confirmedDraft} placeholder={formatInput(0n, debt.currency, locale)} aria-labelledby={confirmedLabelId} aria-describedby="drui-payment-confirmed-help drui-payment-estimate" aria-invalid={error === 'balance'} onChange={(event) => { setConfirmedDraft(event.target.value); setError(null) }} />
            <small id="drui-payment-confirmed-help">{text[locale].confirmedHelp}</small>
          </label>
        </div>

        {error ? <p className="drui-payment-error" role="alert">{ledgerErrors[error]}</p> : null}

        <div className="drui-payment-actions">
          <button className="drui-button drui-button-secondary" type="button" onClick={onClose}>{text[locale].cancel}</button>
          <button className="drui-button drui-button-primary" type="submit" data-testid="payment-save">{text[locale].save}</button>
        </div>
      </form>
    </dialog>
  )
}
