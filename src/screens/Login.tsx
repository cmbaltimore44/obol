import { useState } from 'react'
import { saveUser, type User } from '../app'
import { configured, forgetSession, supabase } from '../sync/supabase'
import { Button, Field, Sheet } from '../ui/kit'

function LoginForm({ expect, onDone }: { expect?: User; onDone: (u: User) => void }) {
  const [email, setEmail] = useState(expect?.email ?? '')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit() {
    setBusy(true)
    setError(null)
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (error || !data.user) {
      setError(
        !navigator.onLine || error?.name === 'AuthRetryableFetchError'
          ? "Can't reach the server. You need a connection to sign in."
          : error?.message ?? 'Could not sign in',
      )
    } else if (expect && data.user.id !== expect.id) {
      await forgetSession()
      setError(`This device holds data for ${expect.email}. Sign in with that account to sync it.`)
    } else {
      const user = { id: data.user.id, email: data.user.email ?? email }
      saveUser(user)
      onDone(user)
    }
    setBusy(false)
  }
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <Field label="Email" type="email" autoComplete="username" autoCapitalize="none" required value={email} onChange={(e) => setEmail(e.target.value)} />
      <Field label="Password" type="password" autoComplete="current-password" required value={password} error={error} onChange={(e) => setPassword(e.target.value)} />
      <Button type="submit" className="w-full" disabled={busy || !configured}>{busy ? 'Signing in…' : 'Sign in'}</Button>
    </form>
  )
}

export function Login({ onDone }: { onDone: (u: User) => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-10">
      <img src="/favicon.svg" alt="" className="mb-6 size-16" />
      <h1 className="text-4xl font-bold tracking-tight">Obol</h1>
      <p className="mt-1 mb-8 text-lg text-muted">Know what's left this week.</p>
      {!configured && (
        <p role="alert" className="mb-5 rounded-2xl bg-accent-soft p-4 text-accent-ink">
          Supabase isn't connected yet. Add your project URL and publishable key to <code>.env</code>, then restart.
        </p>
      )}
      <LoginForm onDone={onDone} />
    </main>
  )
}

export function ReauthSheet({ user, onClose, onDone }: { user: User; onClose: () => void; onDone: () => void }) {
  return (
    <Sheet title="Sign in to sync" onClose={onClose}>
      <p className="mb-4 text-muted">Your login expired. Everything on this device is still here.</p>
      <LoginForm expect={user} onDone={onDone} />
    </Sheet>
  )
}
