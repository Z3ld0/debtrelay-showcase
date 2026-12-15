import { isReminder } from './calendar'
import { parseBook, type Book } from './book'
import { empty } from './scenario'
import { reconcile } from './ledger'
import { codes } from './money'
import { isValidISODate, simulate } from './engine'

export type BackupData = {
  book: Book
  includePlan: boolean
  includeOriginal: boolean
}

export type BackupErrorCode = 'app' | 'version' | 'file' | 'password' | 'content' | 'unavailable'

const APP_ID = 'DebtRelay'
const FORMAT_ID = 'DebtRelayBackup'
const VERSION = 1
const CIPHER = 'AES-GCM-256'
const KDF = 'PBKDF2-SHA256'
const ITERATIONS = 600_000
const SALT_BYTES = 16
const IV_BYTES = 12
const TAG_BYTES = 16
type ByteArray = Uint8Array<ArrayBuffer>
const textEncoder = new TextEncoder()

const messages: Record<BackupErrorCode, string> = {
  app: 'This file is not a DebtRelay backup.',
  version: 'This DebtRelay backup version is not supported.',
  file: 'The backup file is invalid.',
  password: 'The password is incorrect or could not be used.',
  content: 'The backup contents are invalid.',
  unavailable: 'Secure cryptography is unavailable.',
}

export class BackupError extends Error {
  readonly code: BackupErrorCode

  constructor(code: BackupErrorCode) {
    super(messages[code])
    this.name = 'BackupError'
    this.code = code
  }
}

interface Header {
  app: typeof APP_ID
  format: typeof FORMAT_ID
  version: typeof VERSION
  cipher: typeof CIPHER
  kdf: typeof KDF
  iterations: typeof ITERATIONS
  salt: string
  iv: string
}

interface FileEnvelope extends Header {
  ciphertext: string
}

interface RawBackupData {
  book: Record<string, unknown>
  includePlan: boolean
  includeOriginal: boolean
}

function fail(code: BackupErrorCode): never {
  throw new BackupError(code)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasExactKeys(value: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []): boolean {
  const ownKeys = Reflect.ownKeys(value)
  if (ownKeys.some(key => typeof key !== 'string')) return false
  const keys = ownKeys as string[]
  return required.every(key => Object.hasOwn(value, key)) &&
    keys.every(key => required.includes(key) || optional.includes(key))
}

function isNonemptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isDecimalInteger(value: unknown): value is string {
  return typeof value === 'string' && /^(?:0|[1-9]\d*)$/.test(value)
}

function isRate(value: unknown): value is string {
  return typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value)
}

function validateRawScenario(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value) || !hasExactKeys(value, ['currency', 'debts', 'extra', 'threshold', 'start', 'end'])) return false
  if (typeof value.currency !== 'string' || !codes.includes(value.currency)) return false
  if (!isDecimalInteger(value.extra) || !isDecimalInteger(value.threshold)) return false
  if (typeof value.start !== 'string' || typeof value.end !== 'string' ||
      !isValidISODate(value.start) || !isValidISODate(value.end) || value.end < value.start) return false
  if (!Array.isArray(value.debts)) return false

  const ids = new Set<string>()
  for (const debt of value.debts) {
    if (!isRecord(debt) || !hasExactKeys(debt, ['id', 'name', 'currency', 'balance', 'apr', 'minimum'], ['example'])) return false
    const example = debt.example === undefined ? undefined : debt.example
    if (!isNonemptyString(debt.id) || ids.has(debt.id) || typeof debt.name !== 'string') return false
    ids.add(debt.id)
    if (debt.currency !== value.currency || !isDecimalInteger(debt.balance) || !isDecimalInteger(debt.minimum)) return false
    if (typeof debt.apr !== 'string' || !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(debt.apr)) return false
    if (example !== undefined && !['card', 'car', 'loan', 'store'].includes(String(example))) return false
    if (!debt.name.trim() && example === undefined) return false
  }
  return true
}

function validateRawConversions(value: unknown, currency: string): value is Record<string, unknown>[] {
  if (!Array.isArray(value)) return false
  let previous: string | undefined
  for (const item of value) {
    if (!isRecord(item) || !hasExactKeys(item, ['from', 'to', 'rate', 'date', 'source'])) return false
    const {from, to, rate, date, source} = item
    if (typeof from !== 'string' || !codes.includes(from) || typeof to !== 'string' || !codes.includes(to)) return false
    if (previous !== undefined && from !== previous) return false
    if (!isRate(rate) || typeof date !== 'string' || !isValidISODate(date) || !isNonemptyString(source)) return false
    const [whole, fraction = ''] = rate.split('.')
    if (BigInt(`${whole}${fraction}`) === 0n) return false
    previous = to
  }
  return previous === undefined || previous === currency
}

function validateRawPlan(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value) || !hasExactKeys(value, ['scenario', 'conversions'])) return false
  const scenario = value.scenario
  if (!validateRawScenario(scenario) || !validateRawConversions(value.conversions, scenario.currency as string)) return false
  return true
}

function sameRawConversion(left: unknown, right: unknown): boolean {
  if (!isRecord(left) || !isRecord(right)) return false
  return left.from === right.from && left.to === right.to && left.rate === right.rate &&
    left.date === right.date && left.source === right.source
}

function sameRawScenario(left: unknown, right: unknown): boolean {
  if (!isRecord(left) || !isRecord(right)) return false
  const leftDebts = left.debts
  const rightDebts = right.debts
  if (left.currency !== right.currency || left.extra !== right.extra || left.threshold !== right.threshold ||
      left.start !== right.start || left.end !== right.end || !Array.isArray(leftDebts) || !Array.isArray(rightDebts) ||
      leftDebts.length !== rightDebts.length) return false
  return leftDebts.every((debt, index) => {
    const other: unknown = rightDebts[index]
    if (!isRecord(debt) || !isRecord(other)) return false
    return debt.id === other.id && debt.name === other.name && debt.currency === other.currency &&
      debt.balance === other.balance && debt.apr === other.apr && debt.minimum === other.minimum &&
      debt.example === other.example
  })
}

function sameRawPlan(left: unknown, scenario: unknown, conversions: unknown): boolean {
  if (!isRecord(left) || !Array.isArray(left.conversions) || !Array.isArray(conversions)) return false
  return sameRawScenario(left.scenario, scenario) && left.conversions.length === conversions.length &&
    left.conversions.every((item, index) => sameRawConversion(item, conversions[index]))
}

function validateRawBook(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value) || !hasExactKeys(value, ['scenario', 'demo', 'conversions', 'entries', 'reminders'], ['original'])) return false
  if (typeof value.demo !== 'boolean' || !Array.isArray(value.entries) || !Array.isArray(value.reminders)) return false
  const activePlan = {scenario: value.scenario, conversions: value.conversions}
  if (!validateRawPlan(activePlan)) return false
  if (!isRecord(value.scenario) || !Array.isArray(value.scenario.debts) || value.scenario.debts.length === 0) return false

  const debtIds = new Set<string>((value.scenario.debts as Record<string, unknown>[]).map(debt => String(debt.id)))
  const entryIds = new Set<string>()
  for (const entry of value.entries) {
    if (!isRecord(entry) || !hasExactKeys(entry, ['id', 'debtId', 'date', 'amount'], ['confirmed'])) return false
    if (!isNonemptyString(entry.id) || entryIds.has(entry.id) || !isNonemptyString(entry.debtId) || !debtIds.has(entry.debtId)) return false
    entryIds.add(entry.id)
    if (typeof entry.date !== 'string' || !isValidISODate(entry.date) || !isDecimalInteger(entry.amount) || BigInt(entry.amount) === 0n) return false
    if (Object.hasOwn(entry, 'confirmed') && !isDecimalInteger(entry.confirmed)) return false
  }

  const reminderIds = new Set<string>()
  const remindedDebts = new Set<string>()
  for (const reminder of value.reminders) {
    if (!isRecord(reminder) || !hasExactKeys(reminder, ['id', 'debtId', 'date', 'time', 'zone', 'alarm']) || !isReminder(reminder)) return false
    if (!debtIds.has(reminder.debtId) || reminderIds.has(reminder.id) || remindedDebts.has(reminder.debtId)) return false
    reminderIds.add(reminder.id)
    remindedDebts.add(reminder.debtId)
  }

  if (Object.hasOwn(value, 'original') && !validateRawPlan(value.original)) return false
  return true
}

function validateRawData(value: unknown): value is RawBackupData {
  if (!isRecord(value) || !hasExactKeys(value, ['book', 'includePlan', 'includeOriginal'])) return false
  if (typeof value.includePlan !== 'boolean' || typeof value.includeOriginal !== 'boolean' || !validateRawBook(value.book)) return false

  const book = value.book
  const scenario = book.scenario as Record<string, unknown>
  const entries = book.entries as unknown[]
  const conversions = book.conversions as unknown[]
  const hasOriginal = Object.hasOwn(book, 'original')

  if (!value.includePlan) {
    if (value.includeOriginal || entries.length !== 0 || hasOriginal || conversions.length !== 0 ||
        scenario.extra !== '0' || scenario.threshold !== '0') return false
    return true
  }

  if (value.includeOriginal && !hasOriginal) return false
  if (!value.includeOriginal) {
    if (entries.length > 0) {
      if (!hasOriginal || !sameRawPlan(book.original, book.scenario, conversions)) return false
    } else if (hasOriginal) return false
  }
  if (hasOriginal) {
    const original = book.original as Record<string, unknown>
    const originalScenario = original.scenario as Record<string, unknown>
    const currentScenario = book.scenario as Record<string, unknown>
    const activeConversions = conversions as Record<string, unknown>[]
    const originalConversions = original.conversions as Record<string, unknown>[]
    if (originalConversions.length > activeConversions.length || originalConversions.some((item, index) =>
      !sameRawConversion(item, activeConversions[index]))) return false
    const followingConversions = activeConversions.slice(originalConversions.length)
    if (followingConversions.length) {
      if (followingConversions[0]?.from !== originalScenario.currency) return false
    } else if (originalScenario.currency !== currentScenario.currency) return false
  }
  return (scenario.debts as unknown[]).length > 0
}

function validateParsedData(data: BackupData): void {
  const {book, includePlan} = data
  if (!book.scenario.debts.length) fail('content')
  const validPlan = (plan: Pick<Book, 'scenario' | 'conversions'>) => {
    const result = simulate({...plan.scenario, end: plan.scenario.start}, 'snowball')
    return result.status !== 'invalid' && result.status !== 'mixed' && result.status !== 'budget'
  }
  if (includePlan && book.entries.length) {
    const ledger = reconcile(book.scenario, book.entries)
    if (ledger.error !== null) fail('content')
  } else if (!validPlan(book)) fail('content')
  if (book.original && !validPlan(book.original)) fail('content')
}

// Check the same on-disk schema on both sides of the encryption boundary.
function parsePayload(text: string): BackupData {
  try {
    const raw: unknown = JSON.parse(text)
    if (!validateRawData(raw)) fail('content')
    const book = parseBook(JSON.stringify(raw.book))
    const data: BackupData = {book, includePlan: raw.includePlan, includeOriginal: raw.includeOriginal}
    validateParsedData(data)
    return data
  } catch (error) {
    if (error instanceof BackupError) throw error
    fail('content')
  }
}

function bytesToBase64(bytes: ByteArray): string {
  const chunkSize = 0x8000
  let binary = ''
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize))
  }
  return btoa(binary)
}

function base64ToBytes(value: unknown): ByteArray | null {
  if (typeof value !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) return null
  try {
    const binary = atob(value)
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
    return bytesToBase64(bytes) === value ? bytes : null
  } catch {
    return null
  }
}

function headerBytes(header: Header): ByteArray {
  return textEncoder.encode(JSON.stringify({
    app: header.app,
    format: header.format,
    version: header.version,
    cipher: header.cipher,
    kdf: header.kdf,
    iterations: header.iterations,
    salt: header.salt,
    iv: header.iv,
  }))
}

function cryptoApi(): Crypto {
  const api = globalThis.crypto
  if (!api?.subtle || typeof api.getRandomValues !== 'function') fail('unavailable')
  return api
}

async function deriveKey(api: Crypto, password: string, salt: ByteArray, usage: KeyUsage[]): Promise<CryptoKey> {
  try {
    const material = await api.subtle.importKey('raw', textEncoder.encode(password), 'PBKDF2', false, ['deriveKey'])
    return await api.subtle.deriveKey(
      {name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS},
      material,
      {name: 'AES-GCM', length: 256},
      false,
      usage,
    )
  } catch {
    fail('unavailable')
  }
}

function parseEnvelope(text: unknown): {header: Header; iv: ByteArray; salt: ByteArray; ciphertext: ByteArray} {
  if (typeof text !== 'string') fail('file')
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    fail('file')
  }
  if (!isRecord(parsed)) fail('file')
  if (typeof parsed.app !== 'string') fail('file')
  if (parsed.app !== APP_ID) fail('app')
  if (typeof parsed.version !== 'number') fail('file')
  if (parsed.version !== VERSION) fail('version')
  if (!hasExactKeys(parsed, ['app', 'format', 'version', 'cipher', 'kdf', 'iterations', 'salt', 'iv', 'ciphertext'])) fail('file')
  if (parsed.format !== FORMAT_ID || parsed.cipher !== CIPHER || parsed.kdf !== KDF || parsed.iterations !== ITERATIONS) fail('file')

  const salt = base64ToBytes(parsed.salt)
  const iv = base64ToBytes(parsed.iv)
  const ciphertext = base64ToBytes(parsed.ciphertext)
  if (!salt || salt.length !== SALT_BYTES || !iv || iv.length !== IV_BYTES ||
      !ciphertext || ciphertext.length < TAG_BYTES) fail('file')

  const header = parsed as unknown as Header
  return {header, salt, iv, ciphertext}
}

export async function encryptBackup(data: BackupData, password: string): Promise<string> {
  if (typeof password !== 'string' || password.length === 0) fail('password')
  const plaintext = JSON.stringify(data, (_, value) => typeof value === 'bigint' ? String(value) : value)
  parsePayload(plaintext)
  const api = cryptoApi()
  const salt = api.getRandomValues(new Uint8Array(SALT_BYTES))
  const iv = api.getRandomValues(new Uint8Array(IV_BYTES))
  const header: Header = {
    app: APP_ID,
    format: FORMAT_ID,
    version: VERSION,
    cipher: CIPHER,
    kdf: KDF,
    iterations: ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
  }
  const aad = headerBytes(header)
  const key = await deriveKey(api, password, salt, ['encrypt'])
  let ciphertext: ByteArray
  try {
    ciphertext = new Uint8Array(await api.subtle.encrypt(
      {name: 'AES-GCM', iv, additionalData: aad, tagLength: 128},
      key,
      textEncoder.encode(plaintext),
    ))
  } catch {
    fail('unavailable')
  }
  const envelope: FileEnvelope = {
    ...header,
    ciphertext: bytesToBase64(ciphertext),
  }
  return JSON.stringify(envelope)
}

export async function decryptBackup(text: string, password: string): Promise<BackupData> {
  if (typeof password !== 'string' || password.length === 0) fail('password')
  const {header, salt, iv, ciphertext} = parseEnvelope(text)
  const api = cryptoApi()
  const aad = headerBytes(header)

  const key = await deriveKey(api, password, salt, ['decrypt'])
  let plaintext: ArrayBuffer
  try {
    plaintext = await api.subtle.decrypt(
      {name: 'AES-GCM', iv, additionalData: aad, tagLength: 128},
      key,
      ciphertext,
    )
  } catch {
    fail('password')
  }

  let textPayload: string
  try {
    textPayload = new TextDecoder('utf-8', {fatal: true}).decode(plaintext)
  } catch {
    fail('content')
  }
  const data = parsePayload(textPayload)
  if (!data.includePlan) {
    // Opening a debts-only backup next year must not start interest on the export date.
    const {currency,debts} = data.book.scenario
    data.book.scenario = {...empty(currency),debts}
  }
  return data
}
