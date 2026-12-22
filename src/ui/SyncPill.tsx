import { AlertTriangle, Check, CloudOff, LogIn, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { useApp } from '../app'
import { ReauthSheet } from '../screens/Login'
import { cx } from './kit'

export function useSyncLabel() {
  const { syncState, outbox } = useApp()
  const n = outbox.length
  const pending = n ? `${n} pending` : ''
  switch (syncState.status) {
    case 'syncing': return { Icon: RefreshCw, text: n ? `Syncing ${n}` : 'Syncing', warn: false }
    case 'offline': return { Icon: CloudOff, text: ['Offline', pending].filter(Boolean).join(' · '), warn: false }
    case 'signin': return { Icon: LogIn, text: ['Sign in to sync', pending].filter(Boolean).join(' · '), warn: true }
    case 'error': return { Icon: AlertTriangle, text: ['Sync problem', pending].filter(Boolean).join(' · '), warn: true }
    default: return n ? { Icon: RefreshCw, text: pending, warn: false } : { Icon: Check, text: 'Synced', warn: false }
  }
}

/** Shows sync status and pending count. Tap to sync now. */
export function SyncPill({ className }: { className?: string }) {
  const { sync, syncState, user } = useApp()
  const { Icon, text, warn } = useSyncLabel()
  const [login, setLogin] = useState(false)
  return (
    <>
      <button
        type="button" aria-label={`${text}. Sync now`}
        onClick={() => (syncState.status === 'signin' ? setLogin(true) : void sync.sync())}
        className={cx('num inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold', warn ? 'bg-accent-soft text-accent-ink' : 'bg-card', className)}
      >
        <Icon size={16} aria-hidden className={cx(syncState.status === 'syncing' && 'motion-safe:animate-spin')} />
        {text}
      </button>
      {login && <ReauthSheet user={user} onClose={() => setLogin(false)} onDone={() => { setLogin(false); void sync.sync() }} />}
    </>
  )
}
