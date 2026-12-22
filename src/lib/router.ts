import { useSyncExternalStore } from 'react'

const read = () => window.location.hash.replace(/^#/, '') || '/'
const subscribe = (fn: () => void) => {
  window.addEventListener('hashchange', fn)
  return () => window.removeEventListener('hashchange', fn)
}
export const useRoute = () => useSyncExternalStore(subscribe, read).split('/').filter(Boolean)
export const go = (path: string) => { window.location.hash = path }
/** Leave a full-screen form without keeping it in history. */
export const replace = (path: string) => window.location.replace(`#${path}`)
