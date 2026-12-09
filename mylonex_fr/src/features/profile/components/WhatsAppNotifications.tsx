import { useRef, useState, type FormEvent } from 'react'
import type { BuyerProfile } from '../types/profile.types'
import { saveWhatsAppPreference } from '../api/profileApi'

export default function WhatsAppNotifications({ profile }: { profile: BuyerProfile }) {
  const saved = profile.buyerProfile?.whatsappConsent ?? false
  const phone = profile.buyerProfile?.phone
  const [draft, setDraft] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const lock = useRef(false)
  const checked = draft ?? saved, changed = checked !== saved
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (lock.current || !changed) return
    lock.current = true; setBusy(true); setMessage(''); setError('')
    try {
      await saveWhatsAppPreference(checked)
      setDraft(null); setMessage('Your WhatsApp notification preference has been saved.')
    } catch {
      setError('Your preference change could not be confirmed. Try again or refresh to check the saved setting.')
    } finally { lock.current = false; setBusy(false) }
  }
  return <section className="card p-6 sm:p-8" aria-labelledby="whatsapp-notifications-heading">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="whatsapp-notifications-heading" className="text-lg font-semibold">WhatsApp notifications</h2>
      <span className={`rounded-full px-3 py-1 text-xs font-semibold ${saved ? 'bg-green-50 text-green-700' : 'bg-slate-100 text-slate-600'}`}>Notifications {saved ? 'on' : 'off'}</span>
    </div>
    <p className="mt-3 text-sm text-muted">Destination mobile number</p>
    <p className="mt-1 break-words font-medium">{phone || 'No mobile number saved'}</p>
    <a className="mt-1 inline-block text-sm text-primary underline" href="/buyer/profile/edit#profile-phone">Edit mobile number</a>
    <form onSubmit={submit} className="mt-5 space-y-4">
      <label className="flex items-start gap-3 text-sm font-medium">
        <input className="mt-1 h-4 w-4 shrink-0 accent-primary" type="checkbox" checked={checked} disabled={busy}
          aria-describedby="whatsapp-preference-help" onChange={event => { setDraft(event.target.checked); setMessage(''); setError('') }} />
        <span>Send me inquiry confirmations and updates on WhatsApp.</span>
      </label>
      <p id="whatsapp-preference-help" className="text-xs text-muted">Uses your saved profile mobile number. You can turn this off at any time. New inquiry confirmations do not require Admin approval; previously skipped confirmations are not resent.</p>
      {!phone && <p className="text-sm text-amber-700">Add a mobile number to your profile before WhatsApp notifications can be delivered.</p>}
      {changed && <p className="text-xs text-muted">You have an unsaved preference change.</p>}
      <div aria-live="polite">{message && <p role="status" className="text-sm text-green-700">{message}</p>}{error && <p role="alert" className="text-sm text-red-700">{error}</p>}</div>
      <button type="submit" className="btn-primary" disabled={busy || !changed}>{busy ? 'Saving preference…' : 'Save WhatsApp preference'}</button>
    </form>
  </section>
}
