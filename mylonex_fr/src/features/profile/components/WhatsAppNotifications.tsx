import { useEffect, useRef, useState } from 'react'
import type { BuyerProfile } from '../types/profile.types'
import { saveWhatsAppPreference } from '../api/profileApi'
import { replaceRoute } from '../../../routes'
import { readablePhone } from './readable-phone'
import './whatsapp-notifications.css'


export default function WhatsAppNotifications({ profile }: { profile: BuyerProfile }) {
  const saved = profile.buyerProfile?.whatsappConsent ?? false
  const phone = profile.buyerProfile?.phone
  const [pending, setPending] = useState<boolean | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const lock = useRef(false)
  const on = pending ?? saved
  useEffect(() => {
    if (!message) return
    const timer = window.setTimeout(() => setMessage(''), 5000)
    return () => window.clearTimeout(timer)
  }, [message])

  async function toggle() {
    if (lock.current) return
    lock.current = true; setPending(!saved); setMessage(''); setError('')
    try {
      await saveWhatsAppPreference(!saved)
      setMessage(`WhatsApp updates are ${saved ? 'off' : 'on'}.`)
    } catch {
      setError('Your change could not be confirmed. Try again, or refresh to check the saved setting.')
    } finally { lock.current = false; setPending(null) }
  }
  function addNumber() {
    const field = document.querySelector<HTMLInputElement>('#profile-phone input[type="tel"]')
    if (field) field.focus()
    else replaceRoute('/buyer/profile/edit#profile-phone')
  }

  return <section className="card whatsapp-card" aria-labelledby="whatsapp-notifications-heading">
    <div className="whatsapp-row">
      <svg className="whatsapp-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3.5 20.5 4.8 16A8.5 8.5 0 1 1 8 19.2l-4.5 1.3Z" /><path d="M8.5 10.5h7M8.5 13.8h4.5" />
      </svg>
      <div className="whatsapp-text">
        <h2 id="whatsapp-notifications-heading">WhatsApp updates</h2>
        <p>{on ? 'On' : 'Off'}</p>
      </div>
      <button type="button" role="switch" className="whatsapp-switch" aria-checked={on} aria-labelledby="whatsapp-notifications-heading"
        aria-describedby="whatsapp-help" aria-busy={pending !== null} disabled={!phone && !saved} onClick={() => { void toggle() }}><span /></button>
    </div>
    <div className="whatsapp-number">
      {phone ? <p>Sent to your mobile number <strong className="whatsapp-phone">{readablePhone(phone)}</strong></p> : <>
        <p>Add your mobile number to get updates on WhatsApp.</p>
        <button type="button" className="btn-primary mt-3" onClick={addNumber}>Add mobile number</button>
      </>}
    </div>
    <div aria-live="polite">{message && <p role="status" className="whatsapp-note text-green-700">{message}</p>}{error && <p role="alert" className="whatsapp-note text-red-700">{error}</p>}</div>
    <p id="whatsapp-help" className="whatsapp-help">Inquiry confirmations and updates. You can turn this off at any time.</p>
  </section>
}
