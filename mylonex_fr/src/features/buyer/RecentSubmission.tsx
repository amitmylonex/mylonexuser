import { usePortalData } from '../../shared/session/rfq-api'
import { PortalBadge } from '../../shared/components/PortalPanels'
import type { SubmissionReceipt } from './submission-receipt'
import type { BuyerInquiryResults } from './BuyerInquiryList'

export default function RecentSubmission({ receipt, onDismiss }: { receipt: SubmissionReceipt; onDismiss: () => void }) {
  const { data, error, loading, refresh } = usePortalData<BuyerInquiryResults>('/buyer/inquiries?submission=' + receipt.batchId)
  return <section aria-labelledby="saved-inquiries-heading" className="rounded-2xl border-2 border-green-600 bg-green-50 p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="saved-inquiries-heading" className="text-lg font-semibold">Your RFQ submission was saved</h2>
      <button type="button" className="btn-ghost" onClick={onDismiss}>Dismiss confirmation</button>
    </div>
    <p className="my-2 text-sm">Track your newly submitted inquiries here, regardless of the search or filters below.</p>
    {loading && <p role="status">Loading saved inquiries…</p>}
    {error && <p role="alert" className="text-sm">Your confirmation is saved, but current inquiry status could not be loaded. <button type="button" className="underline" onClick={refresh}>Retry loading</button></p>}
    <ul aria-label="Newly submitted inquiries" className="max-h-72 space-y-2 overflow-y-auto" tabIndex={0}>
      {receipt.lines.map(line => {
        const item = data?.items.find(row => row.id === line.inquiryId)
        const status = item ? ['closed', 'cancelled'].includes(item.status) ? 'Closed' : item.quoteCount ? 'Quoted' : item.forwardedCount ? 'Awaiting Quotes' : 'Under Review' : null
        return <li key={line.inquiryId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-green-200 bg-white p-3">
          <a className="font-semibold text-primary underline" href={'/buyer/inquiries/' + line.inquiryId}>{line.rfqNumber}</a>
          {status && <PortalBadge tone="amber">{status}</PortalBadge>}
        </li>
      })}
    </ul>
  </section>
}
