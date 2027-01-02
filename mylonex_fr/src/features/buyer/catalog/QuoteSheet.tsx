import { useRef, useState, type FormEvent } from 'react'
import PhoneInput from '../../../shared/components/PhoneInput'
import { submissionPhone } from '../../../shared/components/phone-number'
import { portalRequest } from '../../../shared/session/rfq-api'
import { metres } from '../inquiries/inquiry-view'
import FabricCloth from './FabricCloth'
import { fabricSpecs, productionLabel, shadeColour, type Fabric } from './types'

export default function QuoteSheet({ fabric, shadeId, phone: savedPhone = '', onClose }: { fabric: Fabric; shadeId?: string; phone?: string; onClose: () => void }) {
  const submitting = useRef(false)
  const touched = useRef(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [chosen, setChosen] = useState(() => shadeId ? [shadeId] : fabric.shades.length === 1 ? [fabric.shades[0].id] : [])
  const [quantity, setQuantity] = useState('')
  const [phone, setPhone] = useState<{ value: string; country?: string }>({ value: savedPhone })
  const shades = fabric.shades.filter(shade => chosen.includes(shade.id))
  const minimum = fabric.minimumOrderQuantity
  const total = Number(quantity) * Math.max(shades.length, 1)
  const close = () => { if (!submitting.current) onClose() }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (submitting.current) return
    const form = new FormData(event.currentTarget)
    const contactPhone = submissionPhone(phone.value, phone.country)
    if (fabric.shades.length && !shades.length) { setMessage('Choose at least one shade.'); return }
    if (!contactPhone) { setMessage('Enter a valid contact phone number.'); return }
    submitting.current = true
    setBusy(true); setMessage('')
    try {
      const payload = {
        selectedPath: 'production', fabricId: fabric.id, quantity: Number(quantity),
        deliveryPincode: form.get('pincode'), contactPhone, buyerMessage: form.get('message'),
        ...(shades.length ? { selectedShadeIds: shades.map(shade => shade.id) } : {}),
      }
      const storageKey = 'mylonex-quick-rfq:' + fabric.id
      const fingerprint = JSON.stringify(payload)
      const stored = sessionStorage.getItem(storageKey)
      const prior = stored ? JSON.parse(stored) as { fingerprint: string; key: string } : null
      const key = prior?.fingerprint === fingerprint ? prior.key : crypto.randomUUID()
      // Persist before sending so a lost response or page reload can safely replay.
      sessionStorage.setItem(storageKey, JSON.stringify({ fingerprint, key }))
      const result = await portalRequest<{ id: string }>('/buyer/inquiries/from-fabric', { ...payload, idempotencyKey: key })
      window.location.assign('/buyer/inquiries/' + result.id)
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not submit the inquiry.') }
    finally { submitting.current = false; setBusy(false) }
  }

  return <dialog ref={node => { if (node && !node.open) node.showModal() }} className="fab-sheet" aria-labelledby="quote-heading"
    onCancel={event => { event.preventDefault(); close() }} onClick={event => { if (event.target === event.currentTarget && !touched.current) close() }}>
    <div className="fab-sheet-cloth">
      <FabricCloth fabric={fabric} shades={shades} cell={16} />
      <button type="button" className="fab-close" onClick={close} aria-label="Close" disabled={busy}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
    </div>
    <form onSubmit={submit} onChange={() => { touched.current = true }}>
      <header><h2 id="quote-heading">{fabric.fabricName}</h2>
        <p>{[fabric.compositionText !== fabric.fabricName && fabric.compositionText, ...fabricSpecs(fabric), productionLabel(fabric.productionCycle)].filter(Boolean).join(', ')}</p>
        <p>Made by {fabric.supplier.companyName}</p></header>
      <fieldset disabled={busy}>
        {fabric.shades.length > 0 && <div role="group" aria-labelledby="shade-label"><p id="shade-label" className="fab-field">Shades{fabric.shades.length > 1 && <small>Pick one or more</small>}</p>
          <div className="fab-chips">{fabric.shades.map(shade => <label key={shade.id} style={{ '--dye': shadeColour(shade) } as React.CSSProperties}>
            <input type="checkbox" checked={chosen.includes(shade.id)} onChange={event => setChosen(event.target.checked ? [...chosen, shade.id] : chosen.filter(id => id !== shade.id))} />
            <i className="fab-dot" />{shade.name}{shade.millCode && <small>{shade.millCode}</small>}</label>)}</div></div>}
        <div><label className="fab-field" htmlFor="quote-metres">{fabric.shades.length > 1 ? 'Metres per shade' : 'Metres'}<small>Minimum {metres(minimum)}</small></label>
          <div className="fab-metres"><input id="quote-metres" className="input" type="number" inputMode="numeric" min={minimum} max={100000000} step={1} required value={quantity} onChange={event => setQuantity(event.target.value)} />
            {[1, 2, 5].map(times => <button key={times} type="button" aria-pressed={Number(quantity) === minimum * times} onClick={() => { touched.current = true; setQuantity(String(minimum * times)) }}>{metres(minimum * times)}</button>)}</div></div>
        <div><label className="fab-field" htmlFor="quote-pincode">Delivery pincode</label><input id="quote-pincode" className="input" name="pincode" autoComplete="postal-code" minLength={3} maxLength={12} required /></div>
        <PhoneInput value={phone.value} country={phone.country} onChange={(value, country) => { touched.current = true; setPhone({ value, country }) }} />
        <div><label className="fab-field" htmlFor="quote-note">Note<small>Optional</small></label><textarea id="quote-note" className="input" name="message" rows={2} maxLength={500} placeholder="Finish, end use, when you need it" /></div>
      </fieldset>
      <footer>
        {message && <p role="alert">{message}</p>}
        <p aria-live="polite">{total > 0 ? <><strong>{metres(total)}</strong>{shades.length > 1 && ` across ${shades.length} shades`}</> : 'No payment now. You get a quote first.'}</p>
        <button className="inq-button inq-button-blue" disabled={busy}>{busy ? 'Sending…' : 'Request quote'}</button>
      </footer>
    </form>
  </dialog>
}
