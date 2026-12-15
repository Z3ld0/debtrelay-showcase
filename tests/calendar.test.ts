import { describe, expect, it } from 'vitest'
import {
  createReminderIcs,
  isReminder,
  REMINDER_FILENAME,
  resolveLocalDateTime,
  validateLocalDateTime,
} from '../src/calendar'
import type { Reminder } from '../src/calendar'
import type { Locale } from '../src/types'

const baseReminder: Reminder = {
  id: 'reminder-id-42',
  debtId: 'private-card-name-2345.67',
  date: '2025-01-15',
  time: '12:30',
  zone: 'America/Toronto',
  alarm: true,
}

describe('reminder validation and local time conversion', () => {
  it('accepts a valid saved reminder shape', () => {
    expect(isReminder(baseReminder)).toBe(true)
    expect(isReminder({ ...baseReminder, alarm: false })).toBe(true)
  })

  it('rejects malformed or incomplete stored values', () => {
    expect(isReminder(null)).toBe(false)
    expect(isReminder([])).toBe(false)
    expect(isReminder({ ...baseReminder, id: '' })).toBe(false)
    expect(isReminder({ ...baseReminder, debtId: '' })).toBe(false)
    expect(isReminder({ ...baseReminder, alarm: 1 })).toBe(false)
    expect(isReminder({ ...baseReminder, date: '2025-02-30' })).toBe(false)
    expect(isReminder({ ...baseReminder, time: '24:00' })).toBe(false)
    expect(isReminder({ ...baseReminder, zone: 'Nowhere/Unknown' })).toBe(false)
  })

  it('rejects a spring-forward time that does not exist', () => {
    expect(validateLocalDateTime('2025-03-09', '02:30', 'America/New_York')).toBe('nonexistent-time')
    expect(resolveLocalDateTime('2025-03-09', '02:30', 'America/New_York')).toBeNull()
    expect(isReminder({ ...baseReminder, date: '2025-03-09', time: '02:30', zone: 'America/New_York' })).toBe(false)
  })

  it('resolves a spring-forward time after the clock change', () => {
    expect(resolveLocalDateTime('2025-03-09', '03:30', 'America/New_York')?.toISOString()).toBe('2025-03-09T07:30:00.000Z')
  })

  it('chooses the earlier instant for a repeated fall-back time', () => {
    expect(resolveLocalDateTime('2025-11-02', '01:30', 'America/New_York')?.toISOString()).toBe('2025-11-02T05:30:00.000Z')
  })

  it('rejects missing fields and malformed times with distinct issues', () => {
    expect(validateLocalDateTime('', '09:00', 'UTC')).toBe('required')
    expect(validateLocalDateTime('2025-01-01', '9:00', 'UTC')).toBe('invalid-time')
    expect(validateLocalDateTime('2025-01-01', '09:00', '')).toBe('invalid-zone')
  })
})

describe('private calendar export', () => {
  it('creates a generic calendar event without debt identifiers or amounts', () => {
    const ics = createReminderIcs(baseReminder, 'https://example.test', '/tools/debtrelay/?discard=1#private', 'en-CA', new Date('2025-01-01T00:00:00.000Z'))
    expect(ics).toContain('SUMMARY:Reminder\r\n')
    expect(ics).toContain('DESCRIPTION:Open DebtRelay.\r\n')
    expect(ics).toContain('DTSTART:20250115T173000Z\r\n')
    expect(ics).toContain('URL:https://example.test/tools/debtrelay/\r\n')
    expect(ics).toContain('CLASS:PRIVATE\r\n')
    expect(ics).not.toContain('METHOD:')
    expect(ics).not.toContain('private-card-name-2345.67')
    expect(ics).not.toContain('2345.67')
    expect(ics).not.toContain('reminder-id-42')
    expect(ics).not.toContain('?')
    expect(ics).not.toContain('#')
    expect(ics).toMatch(/UID:[0-9a-f-]{36}@debtrelay\.invalid\r\n/)
    expect(ics).toMatch(/(?:^|\r\n)BEGIN:VALARM\r\n/)
    expect(ics).toContain('DESCRIPTION:Reminder starts now.\r\n')
    expect(ics).toContain('TRIGGER;RELATED=START:PT0S\r\n')
    expect(ics).toMatch(/\r\n$/)
    expect(ics.replace(/\r\n/g, '')).not.toContain('\n')
    expect(REMINDER_FILENAME).toBe('debtrelay-reminder.ics')
  })

  it('omits the alarm component when the user did not enable it', () => {
    const ics = createReminderIcs({ ...baseReminder, alarm: false }, 'https://example.test', '/app/', 'en-CA', new Date('2025-01-01T00:00:00.000Z'))
    expect(ics).not.toContain('BEGIN:VALARM')
    expect(ics).not.toContain('TRIGGER:')
  })

  it('rejects cross-origin base paths and invalid reminders', () => {
    expect(() => createReminderIcs(baseReminder, 'https://example.test', 'https://other.test/app/', 'en-CA')).toThrow('this origin')
    expect(() => createReminderIcs({ ...baseReminder, time: '02:30', date: '2025-03-09', zone: 'America/New_York' }, 'https://example.test', '/app/', 'en-CA')).toThrow('invalid reminder')
  })

  it.each([
    ['en-CA', 'Reminder', 'Open DebtRelay.', 'Reminder starts now.'],
    ['es-MX', 'Recordatorio', 'Abre DebtRelay.', 'El recordatorio comienza ahora.'],
    ['fr-CA', 'Rappel', 'Ouvrez DebtRelay.', 'Le rappel commence maintenant.'],
  ] as const)('localizes all user-visible calendar text for %s', (locale, summary, description, alarm) => {
    const ics = createReminderIcs(baseReminder, 'https://example.test', '/app/', locale as Locale)
    expect(ics).toContain(`SUMMARY:${summary}\r\n`)
    expect(ics).toContain(`DESCRIPTION:${description}\r\n`)
    expect(ics).toContain(`DESCRIPTION:${alarm}\r\n`)
    expect(ics).toContain('CLASS:PRIVATE\r\n')
    expect(ics).not.toContain('METHOD:PUBLISH')
  })
})
