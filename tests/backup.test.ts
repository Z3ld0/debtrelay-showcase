import {describe, expect, it} from 'vitest'
import {decryptBackup, encryptBackup, type BackupData, type BackupErrorCode} from '../src/backup'
import {serializeBook, type Book} from '../src/book'
import {empty} from '../src/scenario'
import type {Debt, Scenario} from '../src/types'

const password = 'clave de prueba · 48'

function debt(overrides: Partial<Debt> = {}): Debt {
  return {
    id: 'account-1',
    name: 'Private account name',
    currency: 'CAD',
    balance: 240_000n,
    apr: '12.9',
    minimum: 5_000n,
    ...overrides,
  }
}

function scenario(overrides: Partial<Scenario> = {}): Scenario {
  return {
    currency: 'CAD',
    debts: [debt()],
    extra: 1_000n,
    threshold: 2_000n,
    start: '2025-01-15',
    end: '2025-12-15',
    ...overrides,
  }
}

function book(overrides: Partial<Book> = {}): Book {
  return {
    scenario: scenario(),
    demo: false,
    conversions: [],
    entries: [],
    reminders: [{
      id: 'private-reminder-id',
      debtId: 'account-1',
      date: '2025-02-01',
      time: '09:30',
      zone: 'America/Toronto',
      alarm: true,
    }],
    ...overrides,
  }
}

function backup(value: Partial<BackupData> = {}): BackupData {
  return {
    book: book(),
    includePlan: true,
    includeOriginal: false,
    ...value,
  }
}

function expectCode(error: unknown, code: BackupErrorCode): void {
  expect(error).toMatchObject({name: 'BackupError', code})
  expect(error).not.toHaveProperty('book')
}

async function sealRawBackup(data: unknown, keyPhrase: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
  const header = {
    app: 'DebtRelay',
    format: 'DebtRelayBackup',
    version: 1,
    cipher: 'AES-GCM-256',
    kdf: 'PBKDF2-SHA256',
    iterations: 600_000,
    salt: encode(salt),
    iv: encode(iv),
  }
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(keyPhrase), 'PBKDF2', false, ['deriveKey'])
  const key = await crypto.subtle.deriveKey(
    {name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000},
    material,
    {name: 'AES-GCM', length: 256},
    false,
    ['encrypt'],
  )
  const ciphertext = await crypto.subtle.encrypt(
    {name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(JSON.stringify(header)), tagLength: 128},
    key,
    new TextEncoder().encode(JSON.stringify(data)),
  )
  return JSON.stringify({...header, ciphertext: encode(new Uint8Array(ciphertext))})
}

describe('encrypted DebtRelay backups', () => {
  it('round-trips a validated book without exposing financial or selection data', async () => {
    const source = backup()
    const file = await encryptBackup(source, password)
    const envelope = JSON.parse(file) as Record<string, unknown>

    expect(envelope).toMatchObject({
      app: 'DebtRelay',
      format: 'DebtRelayBackup',
      version: 1,
      cipher: 'AES-GCM-256',
      kdf: 'PBKDF2-SHA256',
      iterations: 600_000,
    })
    expect(atob(String(envelope.salt))).toHaveLength(16)
    expect(atob(String(envelope.iv))).toHaveLength(12)
    expect(file).not.toContain('Private account name')
    expect(file).not.toContain('240000')
    expect(file).not.toContain('private-reminder-id')
    expect(file).not.toContain('includePlan')
    expect(await decryptBackup(file, password)).toEqual(source)
  })

  it('uses fresh random salt and IV for every export', async () => {
    const first = JSON.parse(await encryptBackup(backup(), password)) as Record<string, unknown>
    const second = JSON.parse(await encryptBackup(backup(), password)) as Record<string, unknown>
    expect(first.salt).not.toBe(second.salt)
    expect(first.iv).not.toBe(second.iv)
    expect(first.ciphertext).not.toBe(second.ciphertext)
  })

  it('rejects an incorrect password without exposing backup data', async () => {
    const file = await encryptBackup(backup(), password)
    try {
      await decryptBackup(file, 'clave incorrecta')
      throw new Error('Expected decryption to fail')
    } catch (error) {
      expectCode(error, 'password')
      expect((error as Error).message).not.toContain('Private account name')
      expect((error as Error).message).not.toContain(password)
    }
  })

  it('rejects altered authenticated ciphertext and header values', async () => {
    const file = await encryptBackup(backup(), password)
    const encrypted = JSON.parse(file) as Record<string, unknown>
    const bytes = Uint8Array.from(atob(String(encrypted.ciphertext)), character => character.charCodeAt(0))
    bytes[0] = (bytes[0] ?? 0) ^ 1
    encrypted.ciphertext = btoa(String.fromCharCode(...bytes))
    try {
      await decryptBackup(JSON.stringify(encrypted), password)
      throw new Error('Expected altered ciphertext to fail')
    } catch (error) {
      expectCode(error, 'password')
    }

    const changedHeader = JSON.parse(file) as Record<string, unknown>
    changedHeader.iv = btoa(String.fromCharCode(...new Uint8Array(12)))
    try {
      await decryptBackup(JSON.stringify(changedHeader), password)
      throw new Error('Expected altered header to fail')
    } catch (error) {
      expectCode(error, 'password')
    }
  })

  it('distinguishes a foreign app, unsupported version and invalid envelope', async () => {
    const file = await encryptBackup(backup(), password)
    const foreign = JSON.parse(file) as Record<string, unknown>
    foreign.app = 'AnotherApp'
    await expect(decryptBackup(JSON.stringify(foreign), password)).rejects.toMatchObject({code: 'app'})

    const unsupported = JSON.parse(file) as Record<string, unknown>
    unsupported.version = 2
    await expect(decryptBackup(JSON.stringify(unsupported), password)).rejects.toMatchObject({code: 'version'})

    await expect(decryptBackup('not JSON', password)).rejects.toMatchObject({code: 'file'})
    const alteredRounds = JSON.parse(file) as Record<string, unknown>
    alteredRounds.iterations = 1
    await expect(decryptBackup(JSON.stringify(alteredRounds), password)).rejects.toMatchObject({code: 'file'})
  })
})

describe('backup content validation', () => {
  it('accepts an unnamed built-in example but rejects an unnamed user debt', async () => {
    const exampleBook = book({scenario: scenario({debts: [debt({name: '', example: 'card'})]})})
    await expect(encryptBackup(backup({book: exampleBook}), password)).resolves.toBeTruthy()

    const unnamedBook = book({scenario: scenario({debts: [debt({name: ''})]})})
    await expect(encryptBackup(backup({book: unnamedBook}), password)).rejects.toMatchObject({code: 'content'})
  })

  it('rejects duplicate or malformed debt identifiers, unsupported keys and currencies', async () => {
    const duplicateBook = book({scenario: scenario({debts: [debt(), debt({name: 'Second'})]})})
    await expect(encryptBackup(backup({book: duplicateBook}), password)).rejects.toMatchObject({code: 'content'})

    const extraPropertyBook = book({scenario: {...scenario(), privateField: 'unexpected'} as Scenario})
    await expect(encryptBackup(backup({book: extraPropertyBook}), password)).rejects.toMatchObject({code: 'content'})

    const invalidCurrencyBook = book({scenario: scenario({currency: 'XXX', debts: [debt({currency: 'XXX'})]})})
    await expect(encryptBackup(backup({book: invalidCurrencyBook}), password)).rejects.toMatchObject({code: 'content'})
  })

  it('validates decrypted content after successful authentication', async () => {
    const invalid = book({scenario: scenario({debts: [debt({name: ''})]})})
    const raw = {book: JSON.parse(serializeBook(invalid)), includePlan: true, includeOriginal: false}
    const file = await sealRawBackup(raw, password)
    await expect(decryptBackup(file, password)).rejects.toMatchObject({name: 'BackupError', code: 'content'})
  })

  it('validates payment chronology through reconcile and requires a compatible original snapshot', async () => {
    const source = book()
    source.entries = [{id: 'payment-1', debtId: 'account-1', date: '2024-12-31', amount: 100n}]
    source.original = {scenario: structuredClone(source.scenario), conversions: []}
    await expect(encryptBackup(backup({book: source}), password)).rejects.toMatchObject({code: 'content'})

    source.entries[0] = {...source.entries[0]!, date: '2025-01-15'}
    await expect(encryptBackup(backup({book: source}), password)).resolves.toBeTruthy()

    const missingSnapshot = book({entries: [{id: 'payment-2', debtId: 'account-1', date: '2025-02-01', amount: 100n}]})
    await expect(encryptBackup(backup({book: missingSnapshot}), password)).rejects.toMatchObject({code: 'content'})
  })

  it('requires reminder references and valid local date-times', async () => {
    const invalidZone = book({reminders: [{
      id: 'reminder', debtId: 'account-1', date: '2025-02-01', time: '09:30', zone: 'Mars/Olympus', alarm: true,
    }]})
    await expect(encryptBackup(backup({book: invalidZone}), password)).rejects.toMatchObject({code: 'content'})

    const missingDebt = book({reminders: [{
      id: 'reminder', debtId: 'missing', date: '2025-02-01', time: '09:30', zone: 'UTC', alarm: true,
    }]})
    await expect(encryptBackup(backup({book: missingDebt}), password)).rejects.toMatchObject({code: 'content'})
  })

  it('requires a snapshot when selected and validates conversion chain and currencies', async () => {
    await expect(encryptBackup(backup({includeOriginal: true}), password)).rejects.toMatchObject({code: 'content'})

    const current = scenario({
      currency: 'MXN',
      debts: [debt({currency: 'MXN', balance: 4_128_000n, minimum: 86_000n})],
      extra: 17_200n,
      threshold: 34_400n,
    })
    const original = scenario()
    const converted = book({
      scenario: current,
      conversions: [{from: 'CAD', to: 'MXN', rate: '17.2', date: '2025-01-15', source: 'Rate source'}],
      original: {scenario: original, conversions: []},
    })
    const data = backup({book: converted, includeOriginal: true})
    expect(await decryptBackup(await encryptBackup(data, password), password)).toEqual(data)
    const missingRate = {...data,book:{...converted,conversions:[]}}
    await expect(encryptBackup(missingRate,password)).rejects.toMatchObject({code:'content'})

    const brokenChain = book({
      scenario: current,
      conversions: [{from: 'USD', to: 'CAD', rate: '1.35', date: '2025-01-15', source: 'Rate source'}],
    })
    await expect(encryptBackup(backup({book: brokenChain}), password)).rejects.toMatchObject({code: 'content'})
  })

  it('resets dates on import when settings are omitted and rejects unexpected settings', async () => {
    const source = book({
      scenario: scenario({extra: 0n, threshold: 0n}),
    })
    const noPlan = backup({book: source, includePlan: false, includeOriginal: false})
    const restored = await decryptBackup(await encryptBackup(noPlan, password), password)
    expect(restored.book.scenario).toEqual({...empty('CAD'),debts:source.scenario.debts})

    const hasSettings = book({scenario: scenario({extra: 1n, threshold: 0n})})
    await expect(encryptBackup(backup({book: hasSettings, includePlan: false}), password)).rejects.toMatchObject({code: 'content'})
  })

  it('requires a non-empty password', async () => {
    await expect(encryptBackup(backup(), '')).rejects.toMatchObject({name: 'BackupError', code: 'password'})
    await expect(decryptBackup('{}', '')).rejects.toMatchObject({name: 'BackupError', code: 'password'})
  })
})
