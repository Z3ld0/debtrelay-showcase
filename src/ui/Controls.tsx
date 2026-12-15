import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type ChangeEvent, type RefObject } from 'react'
import {
  ArrowLeft,
  ArrowsLeftRight,
  Bell,
  CarProfile,
  CaretDown,
  CreditCard,
  DeviceMobile,
  HandCoins,
  Plus,
  Question,
  Storefront,
  Trash,
  Wallet,
  X,
} from '@phosphor-icons/react'
import { codes, currencyName, digits, formatDecimal, formatInput, money, parseDecimal, parseMoney } from '../money'
import type { Conversion, ControlsProps, Debt, HeaderProps, Locale } from '../types'
import './controls.css'

const copy = {
  'en-CA': {
    language: 'Language', localeOptions: 'EN is English (Canada), ES is Spanish (Mexico), and FR is French (Canada).', currency: 'Scenario currency', help: 'Help', install: 'Install app', installed: 'Installed',
    chooseCurrency: 'Choose a currency', searchCurrency: 'Search by name or code', noCurrencies: 'No currencies found.',
    cancel: 'Cancel', apply: 'Apply currency', selectCurrency: 'Use currency', conversionError: 'The conversion could make a positive amount round to zero. Choose another rate or currency.',
    currencyChanged: 'Currency could not be changed. Check the conversion details and try again.',
    startScenario: 'Start a new {code} scenario', keepAmounts: 'Starting another scenario clears all debts, amounts, payments, and reminders. No conversion is applied.',
    convertAmounts: 'Convert all amounts to {code}', exchangeRate: 'Exchange rate', rateDate: 'Rate date', rateSource: 'Rate source',
    ratePlaceholder: 'For example, 1.36', sourcePlaceholder: 'For example, Bank of Canada',
    rateDirection: '1 {from} = {rate} {to}', conversionNote: 'Balances, minimums, extra payment, threshold, recorded payments, and balances will be converted and rounded to {digits} decimal places. The original projection keeps its currency.',
    currencyRequired: 'Choose a currency first.', rateRequired: 'Enter a rate greater than zero.', dateRequired: 'Enter the rate date.', sourceRequired: 'Enter the rate source.',
    debts: 'Your debts', addDebt: 'Add debt', editDebt: 'Edit {name}', balance: 'Balance', initialBalance: 'Starting balance', balanceEditNote: 'This field changes the starting balance, not the current balance at cut-off.', cutoffBalance: 'Balance at cut-off', totalCutoffBalance: 'Total at cut-off', estimated: 'estimated', confirmed: 'confirmed', annualRate: 'Nominal annual rate', minimum: 'Monthly minimum',
    recordPayment: 'Record payment', recordPaymentFor: 'Record payment for {name}', recordReminder: 'Remind me about the due date', editReminder: 'Edit due-date reminder', recordReminderFor: 'Remind me about the due date for {name}', editReminderFor: 'Edit due-date reminder for {name}',
    debtName: 'Debt name', namePlaceholder: 'For example, credit card', debtCurrency: 'Currency for this debt',
    amountPlaceholder: '0.00', ratePlaceholderDebt: '0.00', saveDebt: 'Save debt', addDebtAction: 'Add debt', deleteDebt: 'Delete debt',
    cancelDelete: 'Keep debt', confirmDelete: 'Delete this debt?', confirmDeleteHelp: 'This debt will be removed from the current scenario.', confirmDeleteTrackedHelp: 'Any payment records or reminder linked to this debt will also be deleted.',
    nameRequired: 'Enter a name.', balanceRequired: 'A new debt needs a balance greater than zero.', rateRequiredDebt: 'Enter a valid annual rate of zero or more.', minimumRequired: 'Enter a valid minimum of zero or more.',
    currencyInstruction: 'To use a different currency, change the scenario currency in the header first.',
    totalBalance: 'Total balance', extra: 'Extra each month', extraHelp: 'Added to the monthly minimums.', monthlyBudget: 'Monthly budget',
    hybridThreshold: 'Hybrid threshold', thresholdHelp: 'Target one debt below this amount first.', startDate: 'Start date', advanced: 'More settings',
    endDate: 'Calculation end date', endHelp: 'Optional limit for the simulation.', endBeforeStart: 'Enter valid dates, with the end date on or after the start date.',
    extraInvalid: 'Enter a valid amount of zero or more.', thresholdInvalid: 'Enter a valid amount of zero or more.',
    close: 'Close', newDebtLabel: 'New debt', monthlyExtra: 'Extra payment per month', sliderHelp: 'Adjust the extra monthly payment', emptyDebts: 'No debts added yet.',
    minimumShort: 'min', annualShort: 'annual', settings: 'Dates and hybrid threshold',
  },
  'es-MX': {
    language: 'Idioma', localeOptions: 'EN es inglés (Canadá), ES es español (México) y FR es francés (Canadá).', currency: 'Moneda del escenario', help: 'Ayuda', install: 'Instalar app', installed: 'Instalada',
    chooseCurrency: 'Elige una moneda', searchCurrency: 'Busca por nombre o código', noCurrencies: 'No se encontraron monedas.',
    cancel: 'Cancelar', apply: 'Aplicar moneda', selectCurrency: 'Usar moneda', conversionError: 'La conversión podría redondear un monto positivo a cero. Elige otro tipo de cambio o moneda.',
    currencyChanged: 'No se pudo cambiar la moneda. Revisa los datos de conversión e inténtalo de nuevo.',
    startScenario: 'Iniciar un escenario en {code}', keepAmounts: 'Al iniciar otro escenario se eliminan deudas, montos, pagos y recordatorios. No se convierten.',
    convertAmounts: 'Convertir todos los montos a {code}', exchangeRate: 'Tipo de cambio', rateDate: 'Fecha del tipo de cambio', rateSource: 'Fuente del tipo de cambio',
    ratePlaceholder: 'Por ejemplo, 17.20', sourcePlaceholder: 'Por ejemplo, Banco de México',
    rateDirection: '1 {from} = {rate} {to}', conversionNote: 'Se convertirán y redondearán a {digits} decimales los saldos, mínimos, pago extra, umbral, pagos y saldos registrados. La proyección original conserva su moneda.',
    currencyRequired: 'Primero elige una moneda.', rateRequired: 'Ingresa un tipo de cambio mayor que cero.', dateRequired: 'Ingresa la fecha del tipo de cambio.', sourceRequired: 'Ingresa la fuente del tipo de cambio.',
    debts: 'Tus deudas', addDebt: 'Agregar deuda', editDebt: 'Editar {name}', balance: 'Saldo', initialBalance: 'Saldo inicial', balanceEditNote: 'Este campo cambia el saldo inicial, no el saldo actual al corte.', cutoffBalance: 'Saldo al corte', totalCutoffBalance: 'Total al corte', estimated: 'estimado', confirmed: 'confirmado', annualRate: 'Tasa nominal anual', minimum: 'Pago mínimo mensual',
    recordPayment: 'Registrar pago', recordPaymentFor: 'Registrar pago de {name}', recordReminder: 'Recordar vencimiento', editReminder: 'Editar recordatorio', recordReminderFor: 'Recordar vencimiento de {name}', editReminderFor: 'Editar recordatorio de {name}',
    debtName: 'Nombre de la deuda', namePlaceholder: 'Por ejemplo, tarjeta de crédito', debtCurrency: 'Moneda de esta deuda',
    amountPlaceholder: '0.00', ratePlaceholderDebt: '0.00', saveDebt: 'Guardar deuda', addDebtAction: 'Agregar deuda', deleteDebt: 'Eliminar deuda',
    cancelDelete: 'Conservar deuda', confirmDelete: '¿Eliminar esta deuda?', confirmDeleteHelp: 'La deuda se quitará del escenario actual.', confirmDeleteTrackedHelp: 'También se eliminarán los pagos y el recordatorio que tenga asociados.',
    nameRequired: 'Ingresa un nombre.', balanceRequired: 'Una deuda nueva debe tener un saldo mayor que cero.', rateRequiredDebt: 'Ingresa una tasa anual válida de cero o más.', minimumRequired: 'Ingresa un pago mínimo válido de cero o más.',
    currencyInstruction: 'Para usar otra moneda, cambia primero la moneda del escenario en el encabezado.',
    totalBalance: 'Saldo total', extra: 'Pago extra mensual', extraHelp: 'Se suma a los pagos mínimos mensuales.', monthlyBudget: 'Presupuesto mensual',
    hybridThreshold: 'Umbral híbrido', thresholdHelp: 'Prioriza una deuda por debajo de este monto.', startDate: 'Fecha de inicio', advanced: 'Más opciones',
    endDate: 'Fecha final del cálculo', endHelp: 'Límite opcional para la simulación.', endBeforeStart: 'Ingresa fechas válidas y una fecha final igual o posterior a la inicial.',
    extraInvalid: 'Ingresa un monto válido de cero o más.', thresholdInvalid: 'Ingresa un monto válido de cero o más.',
    close: 'Cerrar', newDebtLabel: 'Nueva deuda', monthlyExtra: 'Pago extra mensual', sliderHelp: 'Ajustar el pago extra mensual', emptyDebts: 'Aún no agregas deudas.',
    minimumShort: 'mín.', annualShort: 'anual', settings: 'Fechas y umbral híbrido',
  },
  'fr-CA': {
    language: 'Langue', localeOptions: 'EN correspond à l’anglais (Canada), ES à l’espagnol (Mexique) et FR au français (Canada).', currency: 'Devise du scénario', help: 'Aide', install: 'Installer l’application', installed: 'Installée',
    chooseCurrency: 'Choisir une devise', searchCurrency: 'Rechercher par nom ou code', noCurrencies: 'Aucune devise trouvée.',
    cancel: 'Annuler', apply: 'Appliquer la devise', selectCurrency: 'Utiliser cette devise', conversionError: 'La conversion pourrait arrondir un montant positif à zéro. Choisissez un autre taux ou une autre devise.',
    currencyChanged: 'La devise n’a pas pu être changée. Vérifiez les détails de conversion et réessayez.',
    startScenario: 'Créer un scénario en {code}', keepAmounts: 'Un nouveau scénario efface les dettes, valeurs, paiements et rappels. Aucune conversion n’est faite.',
    convertAmounts: 'Convertir tous les montants en {code}', exchangeRate: 'Taux de change', rateDate: 'Date du taux', rateSource: 'Source du taux',
    ratePlaceholder: 'Par exemple, 1,36', sourcePlaceholder: 'Par exemple, Banque du Canada',
    rateDirection: '1 {from} = {rate} {to}', conversionNote: 'Les soldes, minimums, paiement supplémentaire, seuil, paiements et soldes consignés seront convertis et arrondis à {digits} décimales. La projection d’origine conserve sa devise.',
    currencyRequired: 'Choisissez d’abord une devise.', rateRequired: 'Saisissez un taux supérieur à zéro.', dateRequired: 'Saisissez la date du taux.', sourceRequired: 'Saisissez la source du taux.',
    debts: 'Vos dettes', addDebt: 'Ajouter une dette', editDebt: 'Modifier {name}', balance: 'Solde', initialBalance: 'Solde de départ', balanceEditNote: 'Ce champ modifie le solde de départ, pas le solde actuel à la date de relevé.', cutoffBalance: 'Solde à la date de relevé', totalCutoffBalance: 'Total à la date de relevé', estimated: 'estimé', confirmed: 'confirmé', annualRate: 'Taux nominal annuel', minimum: 'Paiement minimum mensuel',
    recordPayment: 'Enregistrer un paiement', recordPaymentFor: 'Enregistrer un paiement pour {name}', recordReminder: 'Rappel d’échéance', editReminder: 'Modifier le rappel', recordReminderFor: 'Rappel d’échéance pour {name}', editReminderFor: 'Modifier le rappel pour {name}',
    debtName: 'Nom de la dette', namePlaceholder: 'Par exemple, carte de crédit', debtCurrency: 'Devise de cette dette',
    amountPlaceholder: '0,00', ratePlaceholderDebt: '0,00', saveDebt: 'Enregistrer la dette', addDebtAction: 'Ajouter la dette', deleteDebt: 'Supprimer la dette',
    cancelDelete: 'Conserver la dette', confirmDelete: 'Supprimer cette dette?', confirmDeleteHelp: 'Cette dette sera retirée du scénario actuel.', confirmDeleteTrackedHelp: 'Les paiements et le rappel associés à cette dette seront aussi supprimés.',
    nameRequired: 'Saisissez un nom.', balanceRequired: 'Une nouvelle dette doit avoir un solde supérieur à zéro.', rateRequiredDebt: 'Saisissez un taux annuel valide de zéro ou plus.', minimumRequired: 'Saisissez un minimum valide de zéro ou plus.',
    currencyInstruction: 'Pour utiliser une autre devise, changez d’abord la devise du scénario dans l’en-tête.',
    totalBalance: 'Solde total', extra: 'Supplément mensuel', extraHelp: 'S’ajoute aux paiements minimums mensuels.', monthlyBudget: 'Budget mensuel',
    hybridThreshold: 'Seuil hybride', thresholdHelp: 'Priorité à une dette dont le solde est inférieur à ce montant.', startDate: 'Date de début', advanced: 'Plus de réglages',
    endDate: 'Date de fin du calcul', endHelp: 'Limite facultative de la simulation.', endBeforeStart: 'Saisissez des dates valides et une date de fin égale ou postérieure à la date de début.',
    extraInvalid: 'Saisissez un montant valide de zéro ou plus.', thresholdInvalid: 'Saisissez un montant valide de zéro ou plus.',
    close: 'Fermer', newDebtLabel: 'Nouvelle dette', monthlyExtra: 'Paiement supplémentaire par mois', sliderHelp: 'Régler le paiement supplémentaire mensuel', emptyDebts: 'Aucune dette pour le moment.',
    minimumShort: 'min.', annualShort: 'par an', settings: 'Dates et seuil de la méthode hybride',
  },
} satisfies Record<Locale, Record<string, string>>

type TranslationKey = keyof typeof copy['en-CA']
function t(locale: Locale, key: TranslationKey, values?: Record<string, string | number>): string {
  let value: string = copy[locale][key]
  for (const [name, replacement] of Object.entries(values ?? {})) value = value.replace(`{${name}}`, String(replacement))
  return value
}

function useDialog(open: boolean, ref: RefObject<HTMLDialogElement | null>, onClose: () => void) {
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open, ref])
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    dialog.addEventListener('close', onClose)
    return () => dialog.removeEventListener('close', onClose)
  }, [ref, onClose])
}

export function Header({ locale, scenario, onLocale, onCurrency, onHelp, onInstall, installed }: HeaderProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [currencyOpen, setCurrencyOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [targetCurrency, setTargetCurrency] = useState('')
  const [currencyMode, setCurrencyMode] = useState<'scenario' | 'convert'>('scenario')
  const [rate, setRate] = useState('')
  const [rateDate, setRateDate] = useState('')
  const [rateSource, setRateSource] = useState('')
  const [currencyError, setCurrencyError] = useState('')
  const previousLocale = useRef(locale)
  const hasData = scenario.debts.length > 0 || scenario.extra !== 0n || scenario.threshold !== 0n
  const closeCurrency = () => setCurrencyOpen(false)
  useDialog(currencyOpen, dialogRef, closeCurrency)

  useEffect(() => {
    if (previousLocale.current !== locale) {
      const parsed = parseDecimal(rate, previousLocale.current)
      if (parsed !== null) setRate(formatDecimal(parsed, locale))
    }
    previousLocale.current = locale
  }, [locale, rate])

  const currencies = codes.map((code) => ({ code, name: currencyName(code, locale) }))
    .filter(({ code, name }) => `${code} ${name}`.toLocaleLowerCase(locale).includes(search.trim().toLocaleLowerCase(locale)))

  function chooseCurrency(code: string) {
    setCurrencyError('')
    if (code === scenario.currency) {
      closeCurrency()
      return
    }
    if (!hasData) {
      const changed = onCurrency(code)
      if (changed) closeCurrency()
      else setCurrencyError(t(locale, 'currencyChanged'))
      return
    }
    setTargetCurrency(code)
    setCurrencyMode('scenario')
    setRate('')
    setRateDate('')
    setRateSource('')
  }

  function applyCurrency(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setCurrencyError('')
    if (!targetCurrency) {
      setCurrencyError(t(locale, 'currencyRequired'))
      return
    }
    let conversion: Conversion | undefined
    if (currencyMode === 'convert') {
      const parsedRate = parseDecimal(rate, locale)
      if (parsedRate === null || !parsedRate.split('.').some((part) => /[1-9]/.test(part))) {
        setCurrencyError(t(locale, 'rateRequired'))
        return
      }
      if (!rateDate) {
        setCurrencyError(t(locale, 'dateRequired'))
        return
      }
      if (!rateSource.trim()) {
        setCurrencyError(t(locale, 'sourceRequired'))
        return
      }
      conversion = { from: scenario.currency, to: targetCurrency, rate: parsedRate, date: rateDate, source: rateSource.trim() }
    }
    const changed = onCurrency(targetCurrency, conversion)
    if (changed) closeCurrency()
    else setCurrencyError(t(locale, 'conversionError'))
  }

  const localDigits = digits(targetCurrency || scenario.currency)
  const formattedRate = parseDecimal(rate, locale)
  const displayedRate = formattedRate === null ? rate : formatDecimal(formattedRate, locale)

  return (
    <>
      <div className="drui-header">
        <a className="drui-brand" href="#main" aria-label="DebtRelay">
          <img className="drui-brand-mark" src={`${import.meta.env.BASE_URL}mark.svg`} alt="" />
          <span>DebtRelay</span>
        </a>
        <div className="drui-header-actions">
          <label className="drui-sr-only" htmlFor="drui-locale">{t(locale, 'language')}</label>
          <span className="drui-sr-only" id="drui-locale-options">{t(locale, 'localeOptions')}</span>
          <span className="drui-language-wrap">
            <select id="drui-locale" name="locale" value={locale} onChange={(event) => onLocale(event.target.value as Locale)} aria-label={t(locale, 'language')} aria-describedby="drui-locale-options">
              <option value="en-CA">English (Canada)</option>
              <option value="es-MX">Español (México)</option>
              <option value="fr-CA">Français (Canada)</option>
            </select>
            <span className="drui-language-value" aria-hidden="true"><span className="drui-locale-full">{locale === 'en-CA' ? 'English (Canada)' : locale === 'es-MX' ? 'Español (México)' : 'Français (Canada)'}</span><span className="drui-locale-short">{locale.slice(0, 2).toUpperCase()}</span></span>
            <CaretDown size={14} aria-hidden="true" />
          </span>
          <button className="drui-header-button drui-currency-button" type="button" data-testid="currency" onClick={() => { setSearch(''); setTargetCurrency(''); setCurrencyError(''); setCurrencyOpen(true) }} aria-haspopup="dialog" aria-label={`${t(locale, 'currency')}: ${scenario.currency}`}>
            <span>{scenario.currency}</span><CaretDown size={14} aria-hidden="true" />
          </button>
          <button className="drui-header-button drui-header-text-button" type="button" onClick={onHelp} aria-label={t(locale, 'help')}><Question size={17} aria-hidden="true" /><span>{t(locale, 'help')}</span></button>
          <button className="drui-header-button drui-install-button" type="button" data-testid="install" onClick={onInstall} disabled={installed} aria-label={installed ? t(locale, 'installed') : t(locale, 'install')}>
            <DeviceMobile size={19} weight="regular" aria-hidden="true" />
            <span>{installed ? t(locale, 'installed') : t(locale, 'install')}</span>
          </button>
        </div>
      </div>

      <dialog ref={dialogRef} className="drui-dialog drui-currency-dialog" aria-labelledby="drui-currency-title" onCancel={(event) => { event.preventDefault(); closeCurrency() }} onClose={closeCurrency} onClick={(event) => { if (event.target === event.currentTarget) closeCurrency() }}>
        <div className="drui-dialog-head">
          {targetCurrency && hasData ? <button className="drui-icon-button drui-back-button" type="button" onClick={() => { setTargetCurrency(''); setCurrencyError('') }} aria-label={t(locale, 'chooseCurrency')}><ArrowLeft size={19} aria-hidden="true" /></button> : null}
          <div>
            <h2 id="drui-currency-title">{t(locale, 'chooseCurrency')}</h2>
            <p>{scenario.currency}</p>
          </div>
          <button className="drui-icon-button" type="button" onClick={closeCurrency} aria-label={t(locale, 'close')}><X size={19} aria-hidden="true" /></button>
        </div>
        {targetCurrency && hasData ? (
          <form className="drui-dialog-body" autoComplete="off" onSubmit={applyCurrency}>
            <fieldset className="drui-choice-group">
              <legend className="drui-sr-only">{t(locale, 'chooseCurrency')}</legend>
              <label className="drui-choice">
                <input type="radio" name="currency-mode" value="scenario" checked={currencyMode === 'scenario'} onChange={() => { setCurrencyMode('scenario'); setCurrencyError('') }} />
                <span><strong>{t(locale, 'startScenario', { code: targetCurrency })}</strong><small>{t(locale, 'keepAmounts')}</small></span>
              </label>
              <label className="drui-choice">
                <input type="radio" name="currency-mode" value="convert" checked={currencyMode === 'convert'} onChange={() => { setCurrencyMode('convert'); setCurrencyError('') }} />
                <span><strong>{t(locale, 'convertAmounts', { code: targetCurrency })}</strong><small>{t(locale, 'conversionNote', { digits: localDigits })}</small></span>
              </label>
            </fieldset>
            {currencyMode === 'convert' ? (
              <div className="drui-form-stack">
                <div className="drui-conversion-direction"><ArrowsLeftRight size={16} aria-hidden="true" /><span>{scenario.currency} → {targetCurrency}</span></div>
                <label className="drui-field"><span>{t(locale, 'exchangeRate')}</span><input autoFocus type="text" inputMode="decimal" value={rate} placeholder={t(locale, 'ratePlaceholder')} onChange={(event) => { setRate(event.target.value); setCurrencyError('') }} aria-describedby="drui-rate-direction" /></label>
                <p id="drui-rate-direction" className="drui-field-hint">{t(locale, 'rateDirection', { from: scenario.currency, rate: displayedRate || '…', to: targetCurrency })}</p>
                <label className="drui-field"><span>{t(locale, 'rateDate')}</span><input type="date" value={rateDate} onChange={(event) => { setRateDate(event.target.value); setCurrencyError('') }} /></label>
                <label className="drui-field"><span>{t(locale, 'rateSource')}</span><input type="text" value={rateSource} placeholder={t(locale, 'sourcePlaceholder')} onChange={(event) => { setRateSource(event.target.value); setCurrencyError('') }} /></label>
              </div>
            ) : null}
            {currencyError ? <p className="drui-error" role="alert">{currencyError}</p> : null}
            <div className="drui-dialog-actions"><button className="drui-button drui-button-secondary" type="button" onClick={closeCurrency}>{t(locale, 'cancel')}</button><button className="drui-button drui-button-primary" type="submit">{t(locale, 'apply')}</button></div>
          </form>
        ) : (
          <div className="drui-dialog-body">
            <label className="drui-search-field"><span className="drui-sr-only">{t(locale, 'searchCurrency')}</span><input autoFocus type="search" value={search} placeholder={t(locale, 'searchCurrency')} onChange={(event) => setSearch(event.target.value)} /></label>
            <div className="drui-currency-list" role="group" aria-label={t(locale, 'chooseCurrency')}>
              {currencies.map(({ code, name }) => <button key={code} className={`drui-currency-option${scenario.currency === code ? ' is-current' : ''}`} type="button" aria-pressed={scenario.currency === code} onClick={() => chooseCurrency(code)}><span>{name}</span><strong>{code}</strong></button>)}
              {currencies.length === 0 ? <p className="drui-empty">{t(locale, 'noCurrencies')}</p> : null}
            </div>
            {currencyError ? <p className="drui-error" role="alert">{currencyError}</p> : null}
          </div>
        )}
      </dialog>
    </>
  )
}

interface DebtDraft {
  id: string
  name: string
  currency: string
  balanceText: string
  aprText: string
  minimumText: string
  original?: Debt
}

function createDraft(locale: Locale, currency: string, debt?: Debt): DebtDraft {
  return {
    id: debt?.id ?? `debt-${crypto.randomUUID()}`,
    name: debt?.name ?? '',
    currency: debt?.currency ?? currency,
    balanceText: debt ? formatInput(debt.balance, debt.currency, locale) : '',
    aprText: debt ? formatDecimal(debt.apr, locale) : '',
    minimumText: debt ? formatInput(debt.minimum, debt.currency, locale) : '',
    original: debt,
  }
}

function DebtIcon({ debt }: { debt: Debt }) {
  const Icon = debt.example === 'card' ? CreditCard : debt.example === 'car' ? CarProfile : debt.example === 'loan' ? HandCoins : debt.example === 'store' ? Storefront : Wallet
  return <Icon size={19} weight="regular" aria-hidden="true" />
}

export function ExtraPayment({ locale, scenario, onChange, guide = false }: ControlsProps & { guide?: boolean }) {
  const text = copy[locale]
  const [extraDraft, setExtraDraft] = useState(() => formatInput(scenario.extra, scenario.currency, locale))
  const [extraInvalid, setExtraInvalid] = useState(false)
  const oldLocale = useRef(locale)
  const oldCurrency = useRef(scenario.currency)
  const oldExtra = useRef(scenario.extra)
  const ownExtra = useRef<bigint | null>(null)
  const prefix = guide ? 'guide-' : ''
  const inputId = `${prefix}drui-extra`
  const helpId = `${prefix}drui-extra-help`
  const errorId = `${prefix}drui-extra-error`

  useLayoutEffect(() => {
    const localeChanged = oldLocale.current !== locale
    const currencyChanged = oldCurrency.current !== scenario.currency
    const externalExtra = oldExtra.current !== scenario.extra && ownExtra.current !== scenario.extra
    if (externalExtra || currencyChanged || (localeChanged && !extraInvalid)) {
      setExtraDraft(formatInput(scenario.extra, scenario.currency, locale))
      setExtraInvalid(false)
    }
    oldLocale.current = locale
    oldCurrency.current = scenario.currency
    oldExtra.current = scenario.extra
    if (ownExtra.current === scenario.extra) ownExtra.current = null
  }, [locale, scenario.currency, scenario.extra, extraInvalid])

  const totalBalance = scenario.debts.reduce((total, debt) => total + debt.balance, 0n)
  const totalMinimum = scenario.debts.reduce((total, debt) => total + debt.minimum, 0n)
  const monthlyBudget = totalMinimum + scenario.extra
  const sliderMax = (totalBalance > scenario.extra ? totalBalance : scenario.extra) || 1n
  // The range uses native integer ticks and a quadratic curve for finer control
  // near zero. Financial amounts and keyboard increments stay in minor units.
  const safeMax = BigInt(Number.MAX_SAFE_INTEGER)
  const ticks = sliderMax > safeMax ? safeMax : sliderMax
  const sliderValue = Math.round(Math.sqrt(Number(scenario.extra * ticks * ticks / sliderMax)))

  function updateExtra(value: string) {
    setExtraDraft(value)
    const parsed = parseMoney(value, scenario.currency, locale)
    if (parsed !== null) {
      ownExtra.current = parsed
      setExtraInvalid(false)
      onChange({ ...scenario, extra: parsed })
    } else {
      setExtraInvalid(true)
    }
  }

  function sliderChange(event: ChangeEvent<HTMLInputElement>) {
    const tick = BigInt(event.target.value)
    let amount = sliderMax * tick * tick / (ticks * ticks)
    if (tick > 0n && amount === 0n) amount = 1n
    const parsed = amount < 0n ? 0n : amount
    ownExtra.current = parsed
    setExtraDraft(formatInput(parsed, scenario.currency, locale))
    setExtraInvalid(false)
    onChange({ ...scenario, extra: parsed })
  }

  const inputDescription = extraInvalid ? `${errorId} ${helpId}` : helpId

  return (
    <>
      <div className="drui-extra-block">
        <div className="drui-field-heading"><label htmlFor={inputId}>{text.extra}</label><input id={inputId} className="drui-amount-input" type="text" inputMode="decimal" data-testid={`${prefix}extra`} value={extraDraft} aria-invalid={extraInvalid} aria-describedby={inputDescription} onChange={(event) => updateExtra(event.target.value)} onBlur={() => { if (parseMoney(extraDraft, scenario.currency, locale) === null) { setExtraDraft(formatInput(scenario.extra, scenario.currency, locale)); setExtraInvalid(false) } }} /></div>
        <input className="drui-range" style={{'--fill': 100 * sliderValue / Number(ticks) + '%'} as CSSProperties} type="range" min="0" max={Number(ticks)} step="1" value={sliderValue} onChange={sliderChange}
          onKeyDown={event => {
            if (!['ArrowLeft','ArrowDown','ArrowUp','ArrowRight'].includes(event.key)) return
            event.preventDefault()
            const value = scenario.extra + (event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -1n : 1n)
            if (value >= 0n && value <= sliderMax) updateExtra(formatInput(value, scenario.currency, locale))
          }} disabled={!scenario.debts.length} aria-label={t(locale, 'sliderHelp')} aria-valuetext={money(scenario.extra, scenario.currency, locale)} />
        <p id={helpId} className="drui-field-hint">{text.extraHelp}</p>
        {extraInvalid ? <p id={errorId} className="drui-error" role="alert">{text.extraInvalid}</p> : null}
      </div>

      <div className="drui-budget-line"><span>{text.monthlyBudget}</span><strong>{money(monthlyBudget, scenario.currency, locale, false)} <small className="drui-currency-code">{scenario.currency}</small></strong></div>
    </>
  )
}

export function Controls({ locale, scenario, onChange, onPayment, onReminder, reminders, tracked, balances }: ControlsProps & {
  onPayment: (debt: Debt) => void
  onReminder: (debt: Debt) => void
  reminders: string[]
  tracked: string[]
  balances?: { debtId: string; balance: bigint; confirmed: boolean }[]
}) {
  const text = copy[locale]
  const [expanded, setExpanded] = useState(false)
  const [settings, setSettings] = useState(false)
  const debtDialogRef = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState<DebtDraft | null>(null)
  const [debtErrors, setDebtErrors] = useState<Record<string, string>>({})
  const [showDebtErrors, setShowDebtErrors] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [thresholdDraft, setThresholdDraft] = useState(() => formatInput(scenario.threshold, scenario.currency, locale))
  const [thresholdInvalid, setThresholdInvalid] = useState(false)
  const oldLocale = useRef(locale)
  const oldCurrency = useRef(scenario.currency)
  const oldThreshold = useRef(scenario.threshold)
  const ownThreshold = useRef<bigint | null>(null)

  useDialog(draft !== null, debtDialogRef, () => {
    setDraft(null)
    setDebtErrors({})
    setShowDebtErrors(false)
    setConfirmingDelete(false)
  })

  useLayoutEffect(() => {
    const localeChanged = oldLocale.current !== locale
    const currencyChanged = oldCurrency.current !== scenario.currency
    const externalThreshold = oldThreshold.current !== scenario.threshold && ownThreshold.current !== scenario.threshold
    if (localeChanged && draft) {
      const previous = oldLocale.current
      const parsedBalance = parseMoney(draft.balanceText, draft.currency, previous)
      const parsedMinimum = parseMoney(draft.minimumText, draft.currency, previous)
      const parsedApr = parseDecimal(draft.aprText, previous)
      setDraft((current) => current ? {
        ...current,
        balanceText: parsedBalance === null ? current.balanceText : formatInput(parsedBalance, current.currency, locale),
        minimumText: parsedMinimum === null ? current.minimumText : formatInput(parsedMinimum, current.currency, locale),
        aprText: parsedApr === null ? current.aprText : formatDecimal(parsedApr, locale),
      } : current)
    }
    if (externalThreshold || currencyChanged || (localeChanged && !thresholdInvalid)) {
      setThresholdDraft(formatInput(scenario.threshold, scenario.currency, locale))
      setThresholdInvalid(false)
    }
    oldLocale.current = locale
    oldCurrency.current = scenario.currency
    oldThreshold.current = scenario.threshold
    if (ownThreshold.current === scenario.threshold) ownThreshold.current = null
  }, [locale, scenario.currency, scenario.threshold, thresholdInvalid, draft])

  const balanceForDebt = (debt: Debt) => balances?.find((item) => item.debtId === debt.id)?.balance ?? debt.balance
  const totalBalance = scenario.debts.reduce((total, debt) => total + balanceForDebt(debt), 0n)
  const datesInvalid = !scenario.start || !scenario.end || scenario.end < scenario.start

  function updateThreshold(value: string) {
    setThresholdDraft(value)
    const parsed = parseMoney(value, scenario.currency, locale)
    if (parsed !== null) {
      ownThreshold.current = parsed
      setThresholdInvalid(false)
      onChange({ ...scenario, threshold: parsed })
    } else {
      setThresholdInvalid(true)
    }
  }

  function openAdd() {
    setDraft(createDraft(locale, scenario.currency))
    setDebtErrors({})
    setShowDebtErrors(false)
  }

  function openEdit(debt: Debt) {
    setDraft(createDraft(locale, scenario.currency, debt))
    setDebtErrors({})
    setShowDebtErrors(false)
  }

  function updateDebtField(field: keyof Omit<DebtDraft, 'original' | 'id' | 'currency'>, value: string) {
    setDraft((current) => current ? { ...current, [field]: value } : current)
    if (showDebtErrors) setDebtErrors((current) => ({ ...current, [field.replace('Text', '')]: '' }))
  }

  function validateDebt() {
    if (!draft) return false
    const errors: Record<string, string> = {}
    const balance = parseMoney(draft.balanceText, draft.currency, locale)
    const minimum = parseMoney(draft.minimumText, draft.currency, locale)
    const apr = parseDecimal(draft.aprText, locale)
    if (!draft.name.trim()) errors.name = t(locale, 'nameRequired')
    if (balance === null || balance <= 0n) errors.balance = t(locale, 'balanceRequired')
    if (apr === null) errors.apr = t(locale, 'rateRequiredDebt')
    if (minimum === null) errors.minimum = t(locale, 'minimumRequired')
    setDebtErrors(errors)
    setShowDebtErrors(true)
    if (Object.keys(errors).length) return false
    const debt: Debt = {
      id: draft.id,
      name: draft.name.trim(),
      currency: draft.currency,
      balance: balance!,
      apr: apr!,
      minimum: minimum!,
      ...(draft.original?.example && draft.name.trim() === draft.original.name ? { example: draft.original.example } : {}),
    }
    const debts = draft.original
      ? scenario.debts.map((item) => item.id === draft.id ? debt : item)
      : [...scenario.debts, debt]
    setExpanded(true)
    onChange({ ...scenario, debts })
    setDraft(null)
    return true
  }

  function submitDebt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    validateDebt()
  }

  function deleteDebt() {
    if (!draft?.original) return
    if (!confirmingDelete) {
      setConfirmingDelete(true)
      return
    }
    onChange({ ...scenario, debts: scenario.debts.filter((debt) => debt.id !== draft.id) })
    setDraft(null)
  }

  const inputError = (key: string, id: string) => showDebtErrors && debtErrors[key] ? <small id={id} className="drui-error">{debtErrors[key]}</small> : null

  return (
    <section className="drui-controls" aria-labelledby="drui-debts-title">
      <div className="drui-controls-head">
        <div>
          <h2 id="drui-debts-title"><span className="drui-static-title">{text.debts}</span>
            <button type="button" aria-expanded={expanded} aria-controls="drui-debts" className="drui-fold" onClick={() => setExpanded(!expanded)}>{text.debts} <CaretDown aria-hidden="true" size={16}/></button>
          </h2>
          <span className="drui-debt-count">{scenario.debts.length}</span>
        </div>
        <button className="drui-add-button" type="button" data-testid="add" onClick={openAdd} aria-label={text.addDebt}><Plus size={19} weight="bold" aria-hidden="true" /><span>{text.addDebt}</span></button>
      </div>

      <div className="drui-debt-list" id="drui-debts" data-expanded={expanded}>
        {scenario.debts.map((debt) => (
          <div key={debt.id} className="drui-debt-item">
            <button className="drui-debt-row" type="button" onClick={() => openEdit(debt)} title={t(locale, 'editDebt', { name: debt.name })}>
              <span className={`drui-debt-icon drui-debt-icon-${debt.example ?? 'default'}`}><DebtIcon debt={debt} /></span>
              <span className="drui-debt-copy"><strong>{debt.name}</strong><small>{formatDecimal(debt.apr, locale)}{locale === 'fr-CA' ? ' %' : '%'} {text.annualShort} <span aria-hidden="true">·</span> {text.minimumShort} {money(debt.minimum, debt.currency, locale, false)}</small></span>
              <span className="drui-debt-balance">
                {balances !== undefined ? <small className="drui-balance-label">{text.cutoffBalance}</small> : null}
                <span>{money(balanceForDebt(debt), debt.currency, locale, false)}<small className="drui-row-currency">{debt.currency}</small></span>
                {balances !== undefined ? <small className={`drui-balance-status${balances.find((item) => item.debtId === debt.id)?.confirmed ? ' is-confirmed' : ''}`}>{balances.find((item) => item.debtId === debt.id)?.confirmed ? text.confirmed : text.estimated}</small> : null}
              </span>
            </button>
            <div className="drui-debt-quick-actions">
              <button className="drui-debt-action" type="button" data-testid="record-payment" data-debt-id={debt.id} aria-label={t(locale, 'recordPaymentFor', { name: debt.name })} onClick={() => onPayment(debt)}>
                <HandCoins size={16} aria-hidden="true" /><span>{text.recordPayment}</span>
              </button>
              <button className="drui-debt-action" type="button" data-testid="due-reminder" data-debt-id={debt.id} aria-label={t(locale, reminders.includes(debt.id) ? 'editReminderFor' : 'recordReminderFor', { name: debt.name })} onClick={() => onReminder(debt)}>
                <Bell size={16} aria-hidden="true" /><span>{reminders.includes(debt.id) ? text.editReminder : text.recordReminder}</span>
              </button>
            </div>
          </div>
        ))}
        {scenario.debts.length === 0 ? <p className="drui-empty drui-no-debts">{text.emptyDebts}</p> : null}
      </div>

      <div className="drui-totals-block">
        <div className="drui-total-line"><span>{balances !== undefined ? text.totalCutoffBalance : text.totalBalance}</span><strong>{money(totalBalance, scenario.currency, locale, false)} <small className="drui-currency-code">{scenario.currency}</small></strong></div>
      </div>

      <ExtraPayment locale={locale} scenario={scenario} onChange={onChange} />

      <button className="drui-fold drui-settings" aria-expanded={settings} aria-controls="drui-settings" onClick={() => setSettings(!settings)}>{text.settings}<CaretDown size={16} aria-hidden="true"/></button>
      <div id="drui-settings" data-expanded={settings}>
      <div className="drui-date-field">
        <label htmlFor="drui-start-date">{text.startDate}</label>
        <input id="drui-start-date" type="date" required value={scenario.start} aria-invalid={datesInvalid} aria-describedby={datesInvalid ? 'drui-date-error' : undefined} onChange={(event) => onChange({ ...scenario, start: event.target.value })} />
        {datesInvalid ? <p id="drui-date-error" className="drui-error" role="alert">{text.endBeforeStart}</p> : null}
      </div>

      <div className="drui-threshold-block">
        <div className="drui-field-heading"><label htmlFor="drui-threshold">{text.hybridThreshold}</label><input id="drui-threshold" className="drui-amount-input" type="text" inputMode="decimal" data-testid="threshold" value={thresholdDraft} aria-invalid={thresholdInvalid} aria-describedby={thresholdInvalid ? 'drui-threshold-error drui-threshold-help' : 'drui-threshold-help'} onChange={(event) => updateThreshold(event.target.value)} onBlur={() => { if (parseMoney(thresholdDraft, scenario.currency, locale) === null) { setThresholdDraft(formatInput(scenario.threshold, scenario.currency, locale)); setThresholdInvalid(false) } }} /></div>
        <p id="drui-threshold-help" className="drui-field-hint">{text.thresholdHelp}</p>
        {thresholdInvalid ? <p id="drui-threshold-error" className="drui-error" role="alert">{text.thresholdInvalid}</p> : null}
      </div>

      <details className="drui-advanced">
        <summary>{text.advanced}<CaretDown size={16} aria-hidden="true" /></summary>
        <div className="drui-date-field">
          <label htmlFor="drui-end-date">{text.endDate}</label>
          <input id="drui-end-date" type="date" required value={scenario.end} aria-invalid={datesInvalid} aria-describedby={datesInvalid ? 'drui-date-error' : undefined} onChange={(event) => onChange({ ...scenario, end: event.target.value })} />
          <p className="drui-field-hint">{text.endHelp}</p>
        </div>
      </details>
      </div>

      <dialog ref={debtDialogRef} className="drui-dialog drui-debt-dialog" aria-labelledby="drui-debt-dialog-title" onCancel={(event) => { event.preventDefault(); setDraft(null) }} onClose={() => { setDraft(null); setShowDebtErrors(false); setDebtErrors({}); setConfirmingDelete(false) }} onClick={(event) => { if (event.target === event.currentTarget) setDraft(null) }}>
        {draft ? (
          <form className="drui-dialog-body" autoComplete="off" onSubmit={submitDebt} noValidate>
            <div className="drui-dialog-head">
              <div><h2 id="drui-debt-dialog-title">{draft.original ? t(locale, 'editDebt', { name: draft.original.name }) : text.newDebtLabel}</h2><p>{text.debtCurrency}: <strong>{draft.currency}</strong></p></div>
              <button className="drui-icon-button" type="button" onClick={() => setDraft(null)} aria-label={text.close}><X size={19} aria-hidden="true" /></button>
            </div>
            <div className="drui-form-stack">
              <label className="drui-field"><span>{text.debtName}</span><input autoFocus type="text" value={draft.name} placeholder={text.namePlaceholder} onChange={(event) => updateDebtField('name', event.target.value)} aria-invalid={Boolean(debtErrors.name)} aria-describedby={debtErrors.name ? 'drui-debt-name-error' : undefined} />{inputError('name', 'drui-debt-name-error')}</label>
              <label className="drui-field"><span>{balances !== undefined ? text.initialBalance : text.balance}</span><input type="text" inputMode="decimal" value={draft.balanceText} placeholder={formatInput(0n, draft.currency, locale)} onChange={(event) => updateDebtField('balanceText', event.target.value)} aria-invalid={Boolean(debtErrors.balance)} aria-describedby={debtErrors.balance ? 'drui-debt-balance-error' : undefined} />{inputError('balance', 'drui-debt-balance-error')}{balances !== undefined ? <small className="drui-field-hint">{text.balanceEditNote}</small> : null}</label>
              <label className="drui-field"><span>{text.annualRate}</span><span className="drui-suffix-input"><input type="text" inputMode="decimal" value={draft.aprText} placeholder={formatDecimal('0.00', locale)} onChange={(event) => updateDebtField('aprText', event.target.value)} aria-invalid={Boolean(debtErrors.apr)} aria-describedby={debtErrors.apr ? 'drui-debt-apr-error' : undefined} /><span aria-hidden="true">%</span></span>{inputError('apr', 'drui-debt-apr-error')}</label>
              <label className="drui-field"><span>{text.minimum}</span><input type="text" inputMode="decimal" value={draft.minimumText} placeholder={formatInput(0n, draft.currency, locale)} onChange={(event) => updateDebtField('minimumText', event.target.value)} aria-invalid={Boolean(debtErrors.minimum)} aria-describedby={debtErrors.minimum ? 'drui-debt-minimum-error' : undefined} />{inputError('minimum', 'drui-debt-minimum-error')}</label>
              <p className="drui-field-hint">{text.currencyInstruction}</p>
            </div>
            {confirmingDelete ? <div className="drui-delete-confirm" role="group" aria-label={text.confirmDelete}><strong>{text.confirmDelete}</strong><small>{tracked.includes(draft.id) ? text.confirmDeleteTrackedHelp : text.confirmDeleteHelp}</small><button className="drui-button drui-button-secondary" type="button" onClick={() => setConfirmingDelete(false)}>{text.cancelDelete}</button></div> : null}
            <div className="drui-dialog-actions drui-debt-actions">
              {draft.original ? <button className="drui-button drui-button-danger" type="button" onClick={deleteDebt}><Trash size={16} aria-hidden="true" />{confirmingDelete ? text.confirmDelete : text.deleteDebt}</button> : <span />}
              <button className="drui-button drui-button-primary" type="submit">{draft.original ? text.saveDebt : text.addDebtAction}</button>
            </div>
          </form>
        ) : null}
      </dialog>
    </section>
  )
}
