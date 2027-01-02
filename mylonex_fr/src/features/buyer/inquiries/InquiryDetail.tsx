import { usePortalData } from '../../../shared/session/rfq-api'
import { InquiryPlaceholder } from '../InquirySkeleton'
import QuotePanel from './QuotePanel'
import ThreadProgress from './ThreadProgress'
import WeaveSwatch from './WeaveSwatch'
import { readWeave } from './weave'
import { inquiryProgress, metres, readable, requestSpecs, rupees, shortDate, type BuyerInquiryDetail, type BuyerInquiryRow } from './inquiry-view'

export default function InquiryDetail({ item, onClose }: { item: BuyerInquiryRow; onClose?: () => void }) {
  const { data, error, loading, refresh } = usePortalData<BuyerInquiryDetail>('/buyer/inquiries/' + item.id)
  const progress = inquiryProgress(item)
  const specs = requestSpecs(data?.buyerMessage)
  const { targetPriceMin: min, targetPriceMax: max } = item
  const facts = Object.entries({
    Quantity: metres(item.quantity),
    Delivery: [item.deliveryCity, item.deliveryState, item.deliveryPincode].filter(Boolean).join(', '),
    'Needed by': data?.requiredDeliveryDate ? shortDate(data.requiredDeliveryDate) : '',
    'Target price': min != null && max != null && min !== max ? `${rupees(min)} to ${rupees(max)}/m` : (min ?? max) != null ? rupees((min ?? max)!) + '/m' : '',
    Production: readable(item.productionCycle),
    Weave: readable(item.weaveType), ...specs,
  }).filter(([, value]) => value)

  return <article className="inq-detail" aria-labelledby={'line-' + item.id}>
    <div className="inq-cloth">
      {/* Waits for the request so the cloth is woven once, in the colour asked for. */}
      {(data || error) && <WeaveSwatch className="inq-cloth-weave" cell={13} fabricName={item.fabricName} weaveType={item.weaveType} colour={specs.Colour} />}
      <p>{readWeave(item.weaveType, item.fabricName).name} drawing, not a photo</p>
      {onClose && <button type="button" onClick={onClose} aria-label="Back to all inquiries">
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg></button>}
    </div>
    <header>
      <p>{item.rfqNumber}{item.isFabricQuickRfq && ', from the catalogue'}</p>
      <h2 id={'line-' + item.id} tabIndex={-1}>{item.fabricName}</h2>
    </header>
    <ThreadProgress step={progress.step} tone={progress.tone} />
    {error ? <p role="alert" className="text-sm text-destructive">{error} <button type="button" className="underline" onClick={refresh}>Retry</button></p> :
      loading && !data ? <div role="status"><span className="sr-only">Loading details…</span><InquiryPlaceholder className="h-40 w-full" /></div> :
        data?.quotes.length ? <QuotePanel item={item} data={data} /> :
          <p className="inq-waiting"><strong>{progress.label}</strong>{progress.tone === 'quiet' && progress.step > 1 ? 'No quotes were released for this line.' :
            `${progress.note}. Quotes appear here as soon as they are released.`}</p>}
    <section className="inq-facts"><div><h3>What you asked for</h3><a href={'/buyer/inquiries/' + item.id}>Open full page</a></div>
      <dl>{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></section>
  </article>
}
