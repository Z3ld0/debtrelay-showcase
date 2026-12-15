import {useEffect, useState} from 'react'
import {newBook, readBook, serializeBook, storageKey, type Book} from './book'
import {empty, example} from './scenario'
import type {Session} from './update'

export function useBook(restored?: Session & Partial<Book> | null) {
  const [data, setData] = useState(() => {
    const local = readBook()
    const initial = local.book ?? (restored === null ? newBook(empty('CAD'),false) : newBook(example('CAD'),true))
    const book:Book = restored ? {
      scenario:restored.scenario, demo:restored.demo, conversions:restored.conversions,
      original:restored.original,entries:restored.entries ?? [],reminders:restored.reminders ?? [],
    } : initial
    return { book, saved:Boolean(local.book), failed:local.failed }
  })
  const {book,saved} = data
  const [issue,setIssue] = useState<'storageError'|'elsewhere'|null>(data.failed ? 'storageError' : null)

  useEffect(() => {
    function changed(event:StorageEvent) {
      if (saved && (event.key === storageKey || event.key === null)) {
        setData(state => ({...state,saved:false}))
        setIssue('elsewhere')
      }
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  },[saved])

  function save(enable:boolean, next = book) {
    try {
      if (enable) localStorage.setItem(storageKey,serializeBook(next))
      else localStorage.removeItem(storageKey)
      setData(state => ({...state,saved:enable}))
      setIssue(null)
      return true
    } catch {
      setIssue('storageError')
      return false
    }
  }

  // Only explicit changes in a tab that has opted in may write a copy.
  function commit(next:Book, reset=false) {
    if (reset && (saved || issue === 'storageError')) save(false)
    else if (saved) save(true,next)
    setData(state => ({...state,book:next}))
  }

  // Restore is all-or-nothing. A failed opt-in storage write must also
  // leave the open plan intact. Never import a device preference.
  function replace(next:Book): boolean {
    if (saved && !save(true,next)) return false
    setData(state => ({...state,book:next}))
    return true
  }
  return {book,commit,replace,saved,save,issue}
}
