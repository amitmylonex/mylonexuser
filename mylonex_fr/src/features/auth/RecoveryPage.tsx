import { useEffect, useRef, useState, type FormEvent } from 'react'
import { saveRecoveredPassword, verifyRecovery } from '../../shared/session/auth'

// Cache the one-use verification promise across React StrictMode effect replay.
let verification: { token: string; promise: ReturnType<typeof verifyRecovery> } | undefined
export default function RecoveryPage() {
  const [ready, setReady] = useState(false), [error, setError] = useState(''), [busy, setBusy] = useState(false), [done, setDone] = useState(false), [show, setShow] = useState(false)
  const lock = useRef(false)
  useEffect(() => {
    let active = true
    const url = new URL(window.location.href), token = url.searchParams.get('token_hash')
    if (!token || url.searchParams.get('type') !== 'recovery') { setError('Open the password recovery link sent by Admin.'); return }
    if (verification?.token !== token) verification = { token, promise: verifyRecovery(token) }
    verification.promise.then(({ data, error }) => {
      if (!active) return
      window.history.replaceState(null, '', '/auth/reset-password')
      if (error || !data.session) setError('This recovery link is invalid or expired. Ask Admin for a new link.')
      else setReady(true)
      verification = undefined
    }).catch(() => { if (active) setError('Could not verify the recovery link. Check your connection and reopen the link.') })
    return () => { active = false }
  }, [])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (lock.current || !ready) return
    const form = event.currentTarget, values = new FormData(form)
    if (values.get('newPassword') !== values.get('confirmPassword')) { setError('Passwords must match.'); return }
    lock.current = true; setBusy(true); setError('')
    try { await saveRecoveredPassword(String(values.get('newPassword'))); form.reset(); setDone(true) }
    catch (error) { setError((error as Error).message) }
    finally { lock.current = false; setBusy(false) }
  }
  return <main className="container-shell py-12"><section className="card mx-auto max-w-lg space-y-4 p-6"><h1 className="text-2xl font-semibold">Choose a new password</h1>
    {error && <p role="alert">{error}</p>}
    {!ready && !error && <p role="status">Verifying recovery link…</p>}
    {done ? <p role="status">Password saved. <a href="/auth/login" className="text-primary underline">Sign in with your new password</a>.</p> : ready && <form className="space-y-4" onSubmit={submit}>
      <p>Use 8–128 characters.</p>
      <label className="block">New password<input className="input w-full" name="newPassword" type={show ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={128} required disabled={busy} /></label>
      <label className="block">Confirm password<input className="input w-full" name="confirmPassword" type={show ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={128} required disabled={busy} /></label>
      <button type="button" className="btn-outline" aria-pressed={show} onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'} passwords</button>
      <label className="flex gap-2"><input type="checkbox" required disabled={busy} />Confirm new password</label>
      <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
    </form>}
    {!ready && error && <a href="/auth/login" className="text-primary underline">Back to sign in</a>}
  </section></main>
}
