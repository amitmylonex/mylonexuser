import { useRef, useState, type FormEvent } from 'react'
import { portalRequest, usePortalData } from '../../shared/session/rfq-api'
import DataState from '../../shared/components/DataState'

type Profile = { email: string; fullName: string | null; supplierProfile: { companyName: string; status: string; phone: string | null; city: string | null; dispatchLocation: string | null; whatsappConsent: boolean } }
export default function SupplierAccount() {
  const { data, error, loading, refresh } = usePortalData<Profile>('/supplier/profile')
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [failure, setFailure] = useState('')
  const [show, setShow] = useState(false), lock = useRef(false)
  async function save(event: FormEvent<HTMLFormElement>, password = false) {
    event.preventDefault()
    if (lock.current) return
    const form = event.currentTarget, values = new FormData(form)
    if (password && values.get('newPassword') !== values.get('confirmPassword')) { setFailure('Passwords must match.'); return }
    lock.current = true; setBusy(true); setMessage(''); setFailure('')
    try {
      const result = password ? await portalRequest<{ message: string }>('/supplier/password', Object.fromEntries(values)) :
        await portalRequest<{ message: string }>('/supplier/profile', {
          fullName: values.get('fullName'), phone: values.get('phone') || null, city: values.get('city') || null,
          dispatchLocation: values.get('dispatchLocation') || null, whatsappConsent: values.get('whatsappConsent') === 'on',
        }, undefined, 'PATCH')
      setMessage(result.message); if (password) form.reset(); else refresh()
    } catch (error) { setFailure((error as Error).message) }
    finally { lock.current = false; setBusy(false) }
  }
  return <div className="space-y-6"><h1 className="text-2xl font-semibold">Supplier account</h1>
    <DataState data={data} error={error} loading={loading} retry={refresh} />
    {message && <p role="status" className="card p-4">{message}</p>}{failure && <p role="alert">{failure}</p>}
    {data && <div className="grid gap-6 lg:grid-cols-2">
      <form key={JSON.stringify(data)} onSubmit={event => save(event)} className="card space-y-4 p-5"><h2 className="text-lg font-semibold">Profile details</h2>
        <p>{data.supplierProfile.companyName} · {data.supplierProfile.status}</p><p className="break-all">Login email: {data.email}</p>
        <label className="block">Contact name<input className="input w-full" name="fullName" defaultValue={data.fullName || ''} required minLength={2} maxLength={200} /></label>
        <label className="block">Mobile number<input className="input w-full" name="phone" type="tel" placeholder="+919876543210" defaultValue={data.supplierProfile.phone ? (data.supplierProfile.phone.startsWith('+') ? data.supplierProfile.phone : '+' + (data.supplierProfile.phone.replace(/\D/g, '').length === 10 ? '91' : '') + data.supplierProfile.phone.replace(/\D/g, '')) : ''} /></label>
        <label className="block">City<input className="input w-full" name="city" maxLength={200} defaultValue={data.supplierProfile.city || ''} /></label>
        <label className="block">Dispatch location<input className="input w-full" name="dispatchLocation" maxLength={200} defaultValue={data.supplierProfile.dispatchLocation || ''} /></label>
        <label className="flex gap-2"><input name="whatsappConsent" type="checkbox" defaultChecked={data.supplierProfile.whatsappConsent} />I agree to receive WhatsApp RFQ updates. Only Admin-forwarded inquiries are eligible.</label>
        <p className="text-sm text-muted">Admin manages your company identity, login email and approval status.</p>
        <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button>
      </form>
      <form onSubmit={event => save(event, true)} className="card space-y-4 p-5"><h2 className="text-lg font-semibold">Account security</h2>
        <p className="text-sm">Use 8–128 characters. Admin can also set a new password or send a recovery link from your supplier record.</p>
        <label className="block">Current password<input className="input w-full" name="currentPassword" type="password" autoComplete="current-password" required maxLength={128} /></label>
        <label className="block">New password<input className="input w-full" name="newPassword" type={show ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={128} required /></label>
        <label className="block">Confirm password<input className="input w-full" name="confirmPassword" type={show ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={128} required /></label>
        <button type="button" className="btn-outline" aria-pressed={show} onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'} new passwords</button>
        <label className="flex gap-2"><input type="checkbox" required />I confirm this password change.</label>
        <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
      </form>
    </div>}
  </div>
}
