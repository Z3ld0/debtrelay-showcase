import type { Locale } from './types'

export interface Reminder {
  id: string
  debtId: string
  date: string
  time: string
  zone: string
  alarm: boolean
}

export type ReminderDateTimeIssue =
  | 'required'
  | 'invalid-date'
  | 'invalid-time'
  | 'invalid-zone'
  | 'nonexistent-time'

export const REMINDER_FILENAME = 'debtrelay-reminder.ics'

const calendarCopy: Record<Locale, { summary: string; description: string; alarm: string }> = {
  'en-CA': {
    summary: 'Reminder',
    description: 'Open DebtRelay.',
    alarm: 'Reminder starts now.',
  },
  'es-MX': {
    summary: 'Recordatorio',
    description: 'Abre DebtRelay.',
    alarm: 'El recordatorio comienza ahora.',
  },
  'fr-CA': {
    summary: 'Rappel',
    description: 'Ouvrez DebtRelay.',
    alarm: 'Le rappel commence maintenant.',
  },
}

interface DateTimeParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

const formatterCache = new Map<string, Intl.DateTimeFormat>()
const hour = 60 * 60 * 1000

function formatterFor(zone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(zone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
      calendar: 'gregory',
      numberingSystem: 'latn',
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
    formatterCache.set(zone, formatter)
  }
  return formatter
}

function zonedParts(instant: Date, zone: string): DateTimeParts {
  const values = Object.fromEntries(
    formatterFor(zone).formatToParts(instant)
      .filter(part => part.type !== 'literal')
      .map(part => [part.type, Number(part.value)]),
  )
  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour,
    minute: values.minute,
    second: values.second,
  }
}

function utcMilliseconds(parts: DateTimeParts): number {
  const date = new Date(0)
  date.setUTCFullYear(parts.year, parts.month - 1, parts.day)
  date.setUTCHours(parts.hour, parts.minute, parts.second, 0)
  return date.getTime()
}

function sameLocalMinute(left: DateTimeParts, right: DateTimeParts): boolean {
  return left.year === right.year && left.month === right.month && left.day === right.day &&
    left.hour === right.hour && left.minute === right.minute && right.second === 0
}

function parseLocalInputs(date: string, time: string): { issue: ReminderDateTimeIssue | null; parts?: DateTimeParts } {
  if (!date || !time) return { issue: 'required' }
  const dateMatch = date.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!dateMatch) return { issue: 'invalid-date' }
  const timeMatch = time.match(/^(\d{2}):(\d{2})$/)
  if (!timeMatch) return { issue: 'invalid-time' }

  const parts: DateTimeParts = {
    year: Number(dateMatch[1]),
    month: Number(dateMatch[2]),
    day: Number(dateMatch[3]),
    hour: Number(timeMatch[1]),
    minute: Number(timeMatch[2]),
    second: 0,
  }
  if (parts.year < 1 || parts.month < 1 || parts.month > 12 || parts.day < 1 || parts.day > 31) {
    return { issue: 'invalid-date' }
  }
  if (parts.hour > 23 || parts.minute > 59) return { issue: 'invalid-time' }

  const calendarDate = new Date(0)
  calendarDate.setUTCFullYear(parts.year, parts.month - 1, parts.day)
  if (calendarDate.getUTCFullYear() !== parts.year || calendarDate.getUTCMonth() !== parts.month - 1 || calendarDate.getUTCDate() !== parts.day) {
    return { issue: 'invalid-date' }
  }
  return { issue: null, parts }
}

function resolveParts(date: string, time: string, zone: string): { issue: ReminderDateTimeIssue | null; milliseconds?: number } {
  const input = parseLocalInputs(date, time)
  if (input.issue || !input.parts) return { issue: input.issue }
  if (!zone) return { issue: 'invalid-zone' }

  try {
    formatterFor(zone)
  } catch {
    return { issue: 'invalid-zone' }
  }

  const desired = input.parts
  const localAsUtc = utcMilliseconds(desired)
  const offsets = new Set<number>()
  for (const distance of [-36, -18, 0, 18, 36]) {
    const sample = localAsUtc + distance * hour
    try {
      offsets.add(utcMilliseconds(zonedParts(new Date(sample), zone)) - sample)
    } catch {
      return { issue: 'invalid-zone' }
    }
  }

  const candidates = [...offsets]
    .map(offset => localAsUtc - offset)
    .filter(candidate => {
      try {
        return sameLocalMinute(zonedParts(new Date(candidate), zone), desired)
      } catch {
        return false
      }
    })
    .sort((left, right) => left - right)

  if (!candidates.length) return { issue: 'nonexistent-time' }
  return { issue: null, milliseconds: candidates[0] }
}

export function validateLocalDateTime(date: string, time: string, zone: string): ReminderDateTimeIssue | null {
  return resolveParts(date, time, zone).issue
}

export function resolveLocalDateTime(date: string, time: string, zone: string): Date | null {
  const resolution = resolveParts(date, time, zone)
  return resolution.issue || resolution.milliseconds === undefined ? null : new Date(resolution.milliseconds)
}

export function localTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

export function isReminder(value: unknown): value is Reminder {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const reminder = value as Partial<Reminder>
  if (typeof reminder.id !== 'string' || !reminder.id.trim()) return false
  if (typeof reminder.debtId !== 'string' || !reminder.debtId.trim()) return false
  if (typeof reminder.date !== 'string' || typeof reminder.time !== 'string' || typeof reminder.zone !== 'string') return false
  if (typeof reminder.alarm !== 'boolean') return false
  return validateLocalDateTime(reminder.date, reminder.time, reminder.zone) === null
}

function randomUid(): string {
  const cryptoApi = globalThis.crypto
  if (cryptoApi?.randomUUID) return `${cryptoApi.randomUUID()}@debtrelay.invalid`
  if (!cryptoApi?.getRandomValues) throw new Error('Secure random values are unavailable')

  const bytes = cryptoApi.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('')
  const uuid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  return `${uuid}@debtrelay.invalid`
}

function escapeText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;')
}

function foldLine(value: string): string {
  let output = ''
  let bytes = 0
  for (const character of value) {
    const size = new TextEncoder().encode(character).length
    if (bytes + size > 75) {
      output += '\r\n '
      bytes = 1
    }
    output += character
    bytes += size
  }
  return output
}

function formatUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
}

function calendarUrl(origin: string, base: string): string {
  const site = new URL(origin)
  if (!['http:', 'https:'].includes(site.protocol)) throw new TypeError('Reminder URL must use HTTP or HTTPS')
  const baseUrl = new URL(base, site.origin)
  if (baseUrl.origin !== site.origin) throw new TypeError('Reminder URL must stay on this origin')
  return `${site.origin}${baseUrl.pathname}`
}

export function createReminderIcs(
  reminder: Reminder,
  origin: string,
  base: string,
  locale: Locale = 'en-CA',
  now = new Date(),
): string {
  if (!isReminder(reminder)) throw new TypeError('Cannot export an invalid reminder')
  if (!Number.isFinite(now.getTime())) throw new TypeError('Invalid calendar timestamp')
  const start = resolveLocalDateTime(reminder.date, reminder.time, reminder.zone)
  if (!start) throw new TypeError('Reminder local time does not exist')
  const text = calendarCopy[locale] ?? calendarCopy['en-CA']

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//DebtRelay//Reminder//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${randomUid()}`,
    `DTSTAMP:${formatUtc(now)}`,
    `DTSTART:${formatUtc(start)}`,
    'CLASS:PRIVATE',
    `SUMMARY:${escapeText(text.summary)}`,
    `DESCRIPTION:${escapeText(text.description)}`,
    `URL:${calendarUrl(origin, base)}`,
  ]

  if (reminder.alarm) {
    lines.push(
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeText(text.alarm)}`,
      'TRIGGER;RELATED=START:PT0S',
      'END:VALARM',
    )
  }

  lines.push('END:VEVENT', 'END:VCALENDAR')
  return `${lines.map(foldLine).join('\r\n')}\r\n`
}
