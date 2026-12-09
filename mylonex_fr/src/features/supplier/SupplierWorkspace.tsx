import { useRef, useState, type FormEvent } from 'react'
import { portalRequest, usePortalData } from '../../shared/session/rfq-api'
import DataState from '../../shared/components/DataState'
import { PortalEmpty } from '../../shared/components/PortalPanels'

type Item = { id: string; fabricName?: string; pricePerMeter?: string; minimumOrderQuantity?: number; leadTimeDays?: number; isActive?: boolean;
  orderNumber?: string; status?: string; trackingNumber?: string | null; response?: { requestMatch: { communicationRequest: { fabricName: string; quantity: number } } } | null }
export default function SupplierWorkspace({ kind }: { kind: 'catalog' | 'orders' }) {
  const [q, setQ] = useState(''), [page, setPage] = useState(1), [message, setMessage] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState<string | null>(null)
  const lock = useRef(false)
  const { data, error: loadError, loading, refresh } = usePortalData<{ items: Item[]; total: number; totalPages: number }>(`/supplier/${kind}?` + new URLSearchParams({ q, page: String(page) }))
  async function save(event: FormEvent<HTMLFormElement>, item: Item) {
    event.preventDefault()
    if (lock.current) return
    lock.current = true; setBusy(item.id); setError(''); setMessage('')
    const values = Object.fromEntries(new FormData(event.currentTarget))
    try {
      const result = kind === 'catalog' ? await portalRequest<{ message: string }>(`/supplier/catalog/${item.id}`, { ...values, isActive: values.isActive === 'on' }, undefined, 'PATCH') :
        await portalRequest<{ message: string }>(`/supplier/orders/${item.id}/status`, { ...values, expectedStatus: item.status })
      setMessage(result.message); refresh()
    } catch (error) { setError((error as Error).message) }
    finally { lock.current = false; setBusy(null) }
  }
  const next: Record<string, string> = { PAYMENT_RECEIVED: 'PRODUCTION', PRODUCTION: 'READY_FOR_DISPATCH', READY_FOR_DISPATCH: 'DISPATCHED' }
  return <div className="space-y-5"><h1 className="text-2xl font-semibold">{kind === 'catalog' ? 'Supplier catalog' : 'Order fulfillment'}</h1>
    <p className="text-sm text-muted">{kind === 'catalog' ? 'Manage pricing, availability, MOQ and lead time for your catalog. Admin manages fabric specifications, detailed woven listings, capabilities and imports.' : 'Track your orders and save production milestones. Admin confirms payment and delivery.'}</p>
    <label className="block max-w-md">Search {kind}<input type="search" className="input w-full" value={q} maxLength={200} onChange={event => { setQ(event.target.value); setPage(1) }} /></label>
    <DataState data={data} error={loadError} loading={loading} retry={refresh} />
    {message && <p role="status">{message}</p>}{error && <p role="alert">{error}</p>}
    {!loading && !loadError && data?.items.length === 0 && <PortalEmpty title={q ? 'No matching records' : kind === 'catalog' ? 'No catalog listings yet' : 'No orders yet'} description={kind === 'catalog' ? 'Contact Admin to add or import your supplier catalog.' : 'Orders appear here when a released quote becomes an order.'} />}
    {data?.items.map(item => <section key={item.id} className="card space-y-3 p-5">
      <h2 className="text-lg font-semibold">{item.fabricName || item.orderNumber}</h2>
      {kind === 'catalog' ? <form key={JSON.stringify(item)} onSubmit={event => save(event, item)} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <label>Price per meter (INR)<input className="input w-full" type="number" name="pricePerMeter" required min="0.01" step="0.01" defaultValue={item.pricePerMeter} /></label>
        <label>Minimum order (meters)<input className="input w-full" type="number" name="minimumOrderQuantity" required min="1" defaultValue={item.minimumOrderQuantity} /></label>
        <label>Lead time (days)<input className="input w-full" type="number" name="leadTimeDays" required min="1" max="3650" defaultValue={item.leadTimeDays} /></label>
        <label className="flex items-center gap-2"><input name="isActive" type="checkbox" defaultChecked={item.isActive} />Available</label>
        <button className="btn-primary" disabled={busy !== null}>{busy === item.id ? 'Saving…' : 'Save listing'}</button>
      </form> : <>
        <p>{item.response?.requestMatch.communicationRequest.fabricName} · {item.status?.replaceAll('_', ' ')}</p>
        {item.trackingNumber && <p>Tracking: {item.trackingNumber}</p>}
        {item.status && next[item.status] && <form onSubmit={event => save(event, item)} className="flex flex-wrap gap-3">
          <input type="hidden" name="status" value={next[item.status]} />
          {next[item.status] === 'DISPATCHED' && <label>Tracking number<input className="input" name="trackingNumber" required maxLength={200} /></label>}
          <button className="btn-primary" disabled={busy !== null}>{busy === item.id ? 'Saving…' : `Mark ${next[item.status].replaceAll('_', ' ').toLowerCase()}`}</button>
        </form>}
      </>}
    </section>)}
    {data && <div className="flex flex-wrap items-center gap-3"><span>{data.total} records · Page {page} of {data.totalPages}</span><button className="btn-outline" disabled={loading || page <= 1} onClick={() => setPage(page - 1)}>Previous</button><button className="btn-outline" disabled={loading || page >= data.totalPages} onClick={() => setPage(page + 1)}>Next</button></div>}
  </div>
}
