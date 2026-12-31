import { useEffect, useRef } from 'react'
import PhoneInput from '../../../shared/components/PhoneInput'

/** The buyer's one mobile number: used for their account and for WhatsApp updates. */
export default function MobileNumberEditor({ value, country, error, onChange }: {
  value: string; country?: string; error?: string; onChange: (value: string, country: string) => void
}) {
  const field = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // "Add mobile number" on the WhatsApp card opens the form at this field.
    if (window.location.hash !== '#profile-phone') return
    field.current?.scrollIntoView({ block: 'center' })
    field.current?.querySelector<HTMLInputElement>('input[type="tel"]')?.focus({ preventScroll: true })
  }, [])
  return <div ref={field} id="profile-phone" className="profile-phone">
    <PhoneInput label="Mobile number" required={false} value={value} country={country} onChange={onChange} />
    {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
    <p className="mt-1 text-xs text-muted">Also used for your WhatsApp updates.</p>
  </div>
}
