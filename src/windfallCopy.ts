import type { Locale } from './types'

const en = {
  title: 'Which debt should get this extra payment?',
  current: 'Current plan', budget: 'Monthly budget', amountLabel: 'Amount', compare: 'Compare',
  preview: 'This one-time payment won’t be recorded. Your monthly budget and minimum payments stay the same.',
  assumption: 'We assume the lender reduces the balance on the date you enter, after any regular payment that day. Interest is calculated monthly, with no daily adjustment. Any excess is left unallocated.',
  base: 'Without the one-time payment', applied: 'Applied', leftover: 'Left over',
  interestSaved: 'Interest saved', monthsSaved: 'Months saved', more: 'Additional interest', later: 'Additional months',
  empty: 'There’s no balance left on that date after scheduled payments. Try an earlier date if available.',
  amount: 'Enter a positive amount in the format shown.', date: 'Choose a date within the plan, on or after the start or cut-off date.',
  plan: 'Check the balances, dates and minimum payments in this plan.',
  partial: 'Savings are shown only when both plans have a payoff date.',
  note: 'Each option applies the payment to just one debt. Months saved are the difference between the two final payment months.',
}
type Text = typeof en
export const windfallCopy: Record<Locale, Text> = {
  'en-CA': en,
  'es-MX': {
    title: '¿A qué deuda mando este extra?',
    current: 'Plan actual', budget: 'Presupuesto mensual', amountLabel: 'Monto', compare: 'Comparar',
    preview: 'Este pago único no se registra en tu historial. Tu presupuesto mensual y los pagos mínimos se mantienen.',
    assumption: 'Suponemos que el acreedor reduce el saldo en la fecha elegida, después del pago habitual si coincide ese día. El interés se calcula por mes, sin ajustes diarios. El sobrante no se aplica a otra deuda.',
    base: 'Sin el pago único', applied: 'Aplicado', leftover: 'Sobrante',
    interestSaved: 'Interés ahorrado', monthsSaved: 'Meses ahorrados', more: 'Interés adicional', later: 'Meses adicionales',
    empty: 'En esa fecha ya no queda saldo después de los pagos programados. Prueba una fecha anterior si el plan lo permite.',
    amount: 'Ingresa un monto mayor que cero con el formato indicado.', date: 'Elige una fecha dentro del plan, a partir del inicio o del corte.',
    plan: 'Revisa los saldos, las fechas y los pagos mínimos del plan.',
    partial: 'Solo mostramos el ahorro si ambos planes tienen fecha de liquidación.',
    note: 'Cada opción aplica el extra a una sola deuda. Para calcular los meses ahorrados comparamos el mes del último pago con y sin el extra.',
  },
  'fr-CA': {
    title: 'À quelle dette consacrer ce montant?',
    current: 'Plan actuel', budget: 'Budget mensuel', amountLabel: 'Montant', compare: 'Comparer',
    preview: 'Ce versement unique ne sera pas enregistré. Le budget mensuel et les paiements minimums restent les mêmes.',
    assumption: 'On suppose que le créancier réduit le solde à la date choisie, après le paiement habituel s’il tombe le même jour. Les intérêts sont calculés chaque mois, sans ajustement quotidien. Le surplus reste disponible.',
    base: 'Sans versement unique', applied: 'Montant appliqué', leftover: 'Surplus',
    interestSaved: 'Intérêts économisés', monthsSaved: 'Mois gagnés', more: 'Intérêts en plus', later: 'Mois de plus',
    empty: 'À cette date, les paiements prévus auront déjà réglé toutes les dettes. Choisissez une date antérieure si le plan le permet.',
    amount: 'Entrez un montant positif dans le format indiqué.', date: 'Choisissez une date comprise entre le début du plan ou la date de référence et la fin du plan.',
    plan: 'Vérifiez les soldes, les dates et les paiements minimums du plan.',
    partial: 'Les économies s’affichent seulement si les deux plans ont une date de remboursement final.',
    note: 'Chaque option vise une seule dette. Pour calculer les mois gagnés, on compare le mois du dernier paiement avec et sans ce versement.',
  },
}
