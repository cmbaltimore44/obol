import '@fontsource-variable/figtree'
import { ChartNoAxesColumn, House, List, Plus, Settings as Gear } from 'lucide-react'
import { Component, lazy, StrictMode, Suspense, useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { AppProvider, loadUser, useApp } from './app'
import './index.css'
import { useRoute } from './lib/router'
import { Activity } from './screens/Activity'
import { EditEntry, EntryForm } from './screens/EntryForm'
import { Home } from './screens/Home'
import { Login } from './screens/Login'
import { SettingsScreen } from './screens/Settings'
import { Setup } from './screens/Setup'
import { Button, cx, ToastProvider } from './ui/kit'
import { SyncPill } from './ui/SyncPill'

const loadCharts = () => import('./screens/Charts')
const Charts = lazy(loadCharts)
// Fetch it now, so Charts opens even if the connection drops before the offline copy is ready.
setTimeout(() => void loadCharts().catch(() => undefined), 0)

function Nav({ at }: { at: string }) {
  const link = (path: string, label: string, Icon: typeof House) => (
    <a href={`#/${path}`} aria-current={at === path ? 'page' : undefined}
      className={cx('flex min-h-14 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium', at === path ? 'text-white' : 'text-white/65')}>
      <Icon size={21} aria-hidden strokeWidth={at === path ? 2.5 : 2} />{label}
    </a>
  )
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 px-4">
      <div className="mx-auto flex max-w-sm items-center rounded-full bg-coal px-2 shadow-[0_12px_32px_rgb(20_20_19/0.28)]">
        {link('', 'Home', House)}
        {link('activity', 'Activity', List)}
        <a href="#/add" aria-label="Add" className="mx-1 -my-2 grid size-16 shrink-0 place-items-center rounded-full bg-accent text-white ring-4 ring-canvas transition active:scale-95">
          <Plus size={30} aria-hidden strokeWidth={2.5} />
        </a>
        {link('charts', 'Charts', ChartNoAxesColumn)}
        {link('settings', 'Settings', Gear)}
      </div>
    </nav>
  )
}

function Screens() {
  const { settings, lastSync } = useApp()
  const [page = '', a, b] = useRoute()
  // Braces matter: newer browsers return a promise here, which React would try to call as cleanup.
  useEffect(() => { window.scrollTo(0, 0) }, [page, a])

  // Settings arrive first. Wait for one full sync, or categories and Cash could be missing.
  if (!settings || !lastSync)
    return (
      <main className="grid min-h-dvh place-content-center justify-items-center gap-4 px-6 text-center">
        <p className="text-lg font-semibold">Getting your account ready</p>
        <p className="max-w-xs text-muted">This needs a connection the first time. After that, Obol works offline.</p>
        <SyncPill />
      </main>
    )
  if (!settings.setup_done) return <Setup />
  if (page === 'add') return <EntryForm key={a ?? 'new'} mode={a === 'atm' ? 'atm' : 'expense'} />
  if (page === 'edit' && a && b) return <EditEntry kind={a} id={b} />
  return (
    <>
      <main className="mx-auto max-w-md px-5 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
        {page === 'activity' ? <Activity /> : page === 'charts' ? <Suspense fallback={null}><Charts /></Suspense> : page === 'settings' ? <SettingsScreen sub={a} /> : <Home />}
      </main>
      <Nav at={['activity', 'charts', 'settings'].includes(page) ? page : ''} />
    </>
  )
}

/** Is anything half-typed that a reload would lose? */
const midEntry = () =>
  /^#\/(add|edit)/.test(window.location.hash) ||
  document.querySelector('dialog[open]') !== null ||
  /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '')

/** Waits for a tap, so an update can't interrupt an entry, including one in another tab. */
function UpdatePrompt() {
  const [reload, setReload] = useState(false)
  const { needRefresh: [ready, setReady], updateServiceWorker } = useRegisterSW({ onNeedReload: () => setReload(true) })
  const [page] = useRoute()
  useEffect(() => {
    // The library misses updates in the session that first installed the app, so watch directly.
    const sw = navigator.serviceWorker
    if (!sw) return
    let hadWorker = Boolean(sw.controller)
    const changed = () => {
      if (hadWorker) setReload(true)
      hadWorker = true
    }
    sw.addEventListener('controllerchange', changed)
    return () => sw.removeEventListener('controllerchange', changed)
  }, [])
  useEffect(() => {
    if (!reload) return
    const attempt = () => { if (!midEntry()) window.location.reload() }
    attempt()
    const t = setInterval(attempt, 500)
    return () => clearInterval(t)
  }, [reload])
  if (!ready || page === 'add' || page === 'edit') return null
  return (
    <div role="status" className="fixed inset-x-4 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-sm items-center justify-between gap-2 rounded-card bg-card p-3 pl-5 shadow-lg">
      <span className="font-medium">Update ready</span>
      <span className="flex gap-1">
        <button type="button" className="min-h-11 px-3 text-muted" onClick={() => setReady(false)}>Later</button>
        <Button className="min-h-11" onClick={() => void updateServiceWorker(true)}>Update</Button>
      </span>
    </div>
  )
}

class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="grid min-h-dvh place-content-center gap-4 px-6 text-center">
        <p className="text-lg font-semibold">Something went wrong</p>
        <p className="text-muted">Your entries are still saved on this device.</p>
        <Button onClick={() => { window.location.hash = '/'; window.location.reload() }}>Reload</Button>
      </main>
    )
  }
}

function App() {
  const [user, setUser] = useState(loadUser)
  if (!user) return <Login onDone={setUser} />
  return <AppProvider user={user} loading={null}><Screens /></AppProvider>
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary><ToastProvider><App /><UpdatePrompt /></ToastProvider></ErrorBoundary>
  </StrictMode>,
)
