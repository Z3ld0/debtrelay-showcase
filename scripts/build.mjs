import { build } from 'vite'

const args = process.argv.slice(2)
const index = args.findIndex(value => value === '--base' || value.startsWith('--base='))
if (index >= 0) {
  const base = args[index] === '--base' ? args[index + 1] : args[index].slice('--base='.length)
  if (!base) throw new Error('Missing --base path')
  process.env.DEBTRELAY_BASE = base
}
const base = process.env.DEBTRELAY_BASE
if (base && (!base.startsWith('/') || /[?#\\]|\/\//.test(base) || new URL(base, 'https://localhost').pathname !== base)) {
  throw new Error('Use a root-relative path, e.g. /herramientas/debtrelay/')
}
if (base && !base.endsWith('/')) process.env.DEBTRELAY_BASE += '/'
await build()
await import('./pwa.mjs')
