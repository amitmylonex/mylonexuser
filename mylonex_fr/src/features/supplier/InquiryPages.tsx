import FabricLoader from '../../shared/components/FabricLoader'
import { PortalBadge, PortalBanner, PortalEmpty, PortalFact } from '../../shared/components/PortalPanels'
import type { SupplierTotals } from './SupplierDashboard'
import DataState from '../../shared/components/DataState'
import { useRef, useState, type FormEvent } from 'react'
import { portalRequest, usePortalData, type Inquiry, type Quote } from '../../shared/session/rfq-api'

type Match = { id: string; status: string; quoteDeadlineAt?: string | null; supplierRejectionReason?: string | null; forwardedAt?: string | null; communicationRequest: Inquiry; response: Quote | null }

export function SupplierInquiries({ id }: { id?: string }) {
  return id ? <SupplierInquiry id={id} /> : <SupplierList />
}

function SupplierList() {
  const [q, setQ] = useState(''), [status, setStatus] = useState('all'), [page, setPage] = useState(1)
  const { data, error, loading, refresh } = usePortalData<{ items: Match[]; totals: SupplierTotals; page: number; totalPages: number; filteredTotal: number }>('/supplier/inquiries?' + new URLSearchParams({ q, status, page: String(page) }))
  return <div className="space-y-6">
    <PortalBanner label="Supplier Portal" title="Inquiries" description="Review incoming fabric requirements and track your quotes." />
    <p className="rounded-2xl border border-[#c7d2fe] bg-[#eef2ff] px-5 py-4 text-sm text-[#344054]">
      Buyer contact details are kept private. MyloNex reviews quotes before releasing them to buyers.
    </p>
    <h2 className="text-lg font-semibold">Production RFQs</h2>
    <div className="flex flex-wrap gap-3"><label>Search RFQs<input className="input" type="search" maxLength={200} value={q} onChange={e => { setQ(e.target.value); setPage(1) }} /></label>
      <label>Response status<select className="input" value={status} onChange={e => { setStatus(e.target.value); setPage(1) }}>{[['all', 'All'], ['awaiting', 'Awaiting response'], ['quoted', 'Quoted'], ['declined', 'Declined']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></div>
    <DataState data={data} error={error} loading={loading} retry={refresh} skeleton="table" />
    {!loading && !error && data?.items.length === 0 && <PortalEmpty title={q || status !== 'all' ? 'No matching RFQs' : 'No production RFQs yet'} description="Only inquiries explicitly forwarded by Admin appear here. Pending matches are kept private." />}
    {data && <div className="flex flex-wrap items-center gap-3 text-sm"><span>{data.filteredTotal} RFQs · Page {data.page} of {data.totalPages}</span><button className="btn-outline" disabled={loading || page <= 1} onClick={() => setPage(page - 1)}>Previous</button><button className="btn-outline" disabled={loading || page >= data.totalPages} onClick={() => setPage(page + 1)}>Next</button></div>}
    {!!data?.items.length && <div className="overflow-hidden rounded-2xl border border-[#e4e7ec] bg-white shadow-sm">
      <div aria-hidden="true" className="hidden grid-cols-[1fr_3fr_2fr_auto] gap-4 bg-[#f9fafb] px-5 py-3 text-xs font-semibold uppercase tracking-wide text-[#667085] sm:grid">
        <span>Received</span><span>Requirement</span><span>Status</span><span>View</span>
      </div>
      <ul className="divide-y divide-[#edf1f6]">{data.items.map(match => <li key={match.id}>
        <a className="grid gap-2 px-5 py-3.5 text-sm hover:bg-[#f9fafb] sm:grid-cols-[1fr_3fr_2fr_auto] sm:items-center sm:gap-4"
          href={'/supplier/inquiries/' + match.id}>
          <time className="text-[#667085]">{match.forwardedAt ? new Date(match.forwardedAt).toLocaleDateString('en-IN') : '—'}</time>
          <span><strong>{match.communicationRequest.fabricName}</strong><br /><span className="text-xs text-[#667085]">{match.communicationRequest.rfqNumber}</span></span>
          <span><QuoteBadge status={match.status === 'REJECTED_BY_SUPPLIER' ? match.status : match.response?.status} /></span><span className="font-semibold text-primary">View</span>
        </a>
      </li>)}</ul>
    </div>}
  </div>
}

function QuoteBadge({ status }: { status?: string }) {
  switch (status) {
    case 'REJECTED_BY_SUPPLIER': return <PortalBadge tone="red">Declined</PortalBadge>
    case 'PENDING_ADMIN_REVIEW': return <PortalBadge tone="amber">Quote Pending</PortalBadge>
    case 'APPROVED_FOR_REQUESTER': return <PortalBadge tone="green">Quote Released</PortalBadge>
    case 'ACCEPTED_BY_BUYER': return <PortalBadge tone="green">Accepted by Buyer</PortalBadge>
    case 'REJECTED_BY_ADMIN': return <PortalBadge tone="red">Quote Returned for Revision</PortalBadge>
    default: return <PortalBadge tone="amber">Needs Response</PortalBadge>
  }
}

function SupplierInquiry({ id }: { id: string }) {
  const { data, error, loading, refresh } = usePortalData<Match>('/supplier/inquiries/' + id)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [submitted, setSubmitted] = useState(false)
  const [declining, setDeclining] = useState(false), [reason, setReason] = useState('')
  async function decline(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current) return
    pending.current = true; setBusy(true); setMessage('')
    try { await portalRequest('/supplier/inquiries/' + id + '/decline', { reason, confirmed: true }); setSubmitted(true); setDeclining(false); refresh() }
    catch (error) { setMessage((error as Error).message) }
    finally { pending.current = false; setBusy(false) }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current || (submitted && data?.response?.status !== 'REJECTED_BY_ADMIN') || loading) return
    pending.current = true
    const values = Object.fromEntries(new FormData(event.currentTarget))
    setMessage('')
    setBusy(true)
    try {
      await portalRequest('/supplier/inquiries/' + id + '/quote', values)
      setSubmitted(true)
      refresh()
    } catch (error) { setMessage((error as Error).message) }
    finally { pending.current = false; setBusy(false) }
  }
  const quote = data?.response
  const canRespond = data?.status === 'FORWARDED_TO_SUPPLIER' && (!quote || quote.status === 'REJECTED_BY_ADMIN') && (!data.quoteDeadlineAt || new Date(data.quoteDeadlineAt) > new Date()) && !['closed', 'cancelled', 'rejected', 'accepted', 'completed'].includes(data.communicationRequest.status?.toLowerCase() || '')
  return <div className="mx-auto max-w-4xl space-y-6"><a className="text-sm font-medium text-primary" href="/supplier/inquiries">← Back to Inbox</a><DataState data={data} error={error} loading={loading} retry={refresh} skeleton="table" />
    {data && <>
      <section className="overflow-hidden rounded-2xl border border-[#dfe3eb] bg-white">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e4e7ec] px-4 py-5 sm:px-6">
          <div><h1 className="text-lg font-semibold">RFQ Match Details</h1><p className="mt-1 text-sm text-muted">{data.communicationRequest.rfqNumber}</p></div>
          <QuoteBadge status={data.status === 'REJECTED_BY_SUPPLIER' ? data.status : quote?.status} />
        </header>
        <dl className="grid grid-cols-2 gap-5 px-4 py-5 sm:px-6">
          <PortalFact label="Requirement">{data.communicationRequest.fabricName}</PortalFact>
          <PortalFact label="Quantity Needed">{data.communicationRequest.quantity} meters</PortalFact>
          <PortalFact label="Delivery Pincode">{data.communicationRequest.deliveryPincode}</PortalFact>
        </dl>
        {data.communicationRequest.specifications && <dl className="grid gap-4 px-4 pb-5 sm:grid-cols-2 sm:px-6">{Object.entries(data.communicationRequest.specifications).map(([label, value]) => <PortalFact key={label} label={label.replace(/([A-Z])/g, ' $1')}>{value}</PortalFact>)}</dl>}
        <p className="border-t border-[#e4e7ec] px-4 py-4 text-sm text-muted sm:px-6">{data.communicationRequest.buyerMessage}</p>
      </section>
      {data.status === 'REJECTED_BY_SUPPLIER' && <p role="status" className="card p-4">You declined this inquiry: {data.supplierRejectionReason}</p>}
      {data.quoteDeadlineAt && <p className="text-sm">Quote deadline: {new Date(data.quoteDeadlineAt).toLocaleString('en-IN')}</p>}
      {message && <p role="alert">{message}</p>}
      {submitted && <p role="status">Response saved.</p>}
      {quote && <section className="card p-4"><h2>Submitted quote</h2>
        <p>₹{quote.price} per meter · Revision {quote.submissionRevision} · {quote.status.replaceAll('_', ' ').toLowerCase()}</p>
        {quote.adminReviewNote && <p>{quote.adminReviewNote}</p>}
      </section>}
      {canRespond && !declining && <form className="card max-w-xl space-y-3 p-5" onSubmit={submit}>
        <h2>{quote ? 'Revise quote' : 'Submit a quote'}</h2>
        {busy && <FabricLoader label="Submitting quote…" />}
        <label className="block">Price per meter (INR)<input className="input" name="price" type="number" min="0.01" step="0.01" defaultValue={quote?.price} required /></label>
        <label className="block">Lead time in days<input className="input" name="leadTimeDays" type="number" min="1" defaultValue={quote?.leadTimeDays} required /></label>
        <label className="block">Minimum order in meters<input className="input" name="moq" type="number" min="1" defaultValue={quote?.moq} required /></label>
        <label className="block">Dispatch location<input className="input" name="dispatchLocation" defaultValue={quote?.dispatchLocation} required /></label>
        <label className="block">Quote type<select className="input" name="quoteType" defaultValue={quote?.quoteType || 'indicative'}><option value="indicative">Indicative</option><option value="exact">Exact</option></select></label>
        <label className="block">Sample availability<input className="input" name="sampleAvailability" defaultValue={quote?.sampleAvailability} /></label>
        <label className="block">Notes<textarea className="input" name="notes" defaultValue={quote?.notes} /></label>
        <button className="btn-primary" disabled={busy || (submitted && quote?.status !== 'REJECTED_BY_ADMIN') || loading}>{busy ? 'Submitting…' : 'Submit for approval'}</button>
      </form>}
      {canRespond && !quote && <button className="btn-outline" disabled={busy || submitted} onClick={() => { setDeclining(!declining); setMessage('') }}>{declining ? 'Cancel decline' : 'Decline inquiry'}</button>}
      {declining && canRespond && <form className="card space-y-4 p-5" onSubmit={decline}><h2>Decline this inquiry</h2><label className="block">Reason<textarea className="input" required minLength={5} maxLength={1000} value={reason} onChange={e => setReason(e.target.value)} /></label><label className="flex gap-2"><input type="checkbox" required disabled={busy} />I confirm that I cannot supply this requirement.</label><button className="btn-primary" disabled={busy || submitted}>{busy ? 'Saving…' : 'Confirm decline'}</button></form>}
    </>}
  </div>
}
