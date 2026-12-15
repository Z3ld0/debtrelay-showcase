import type { Scenario, Locale, Conversion } from './types'

export interface Session {
  scenario: Scenario
  conversions: Conversion[]
  locale: Locale
  demo: boolean
}
const prefix = 'DebtRelay:reload:'

function message<T>(worker: ServiceWorker, data: object) {
  return new Promise<T>((resolve, reject) => {
    const {port1, port2} = new MessageChannel()
    const done = () => {
      port1.close()
      worker.removeEventListener('statechange', onState)
    }
    function fail() {
      done()
      reject(new Error('Update unavailable'))
    }
    function onState() { if (worker.state === 'redundant') fail() }
    worker.addEventListener('statechange', onState)
    port1.onmessage = event => { done(); resolve(event.data) }
    port1.onmessageerror = fail
    worker.postMessage(data, [port2])
  })
}

// Only a random one-use reference crosses navigation. The structured clone
// (including bigint) stays in worker memory, never in storage or a URL.
export async function restore(): Promise<Session | null | undefined> {
  if (!window.name.startsWith(prefix)) return
  const token = window.name.slice(prefix.length)
  window.name = ''
  const worker = navigator.serviceWorker?.controller
  if (!worker) return null
  return message<Session | null>(worker, {type: 'RESTORE', token}).catch(() => null)
}

export async function installUpdate(worker: ServiceWorker, state: Session) {
  const token = crypto.randomUUID()
  const accepted = await message<boolean>(worker, {type: 'SKIP_WAITING', state, token})
  if (!accepted) throw new Error('Update rejected')
  if (worker.state !== 'activated') {
    await new Promise<void>((resolve, reject) => {
      function check() {
        if (worker.state === 'activated' || worker.state === 'redundant') {
          worker.removeEventListener('statechange', check)
          if (worker.state === 'activated') resolve()
          else reject(new Error('Update replaced'))
        }
      }
      worker.addEventListener('statechange', check)
      check()
    })
  }
  window.name = prefix + token
  location.reload()
}
