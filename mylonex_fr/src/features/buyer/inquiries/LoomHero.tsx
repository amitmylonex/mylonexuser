import { ChatIcon } from './WhatsAppBar'
import { headline, inquiryProgress, whatsappLink, whatsappNumber, type BuyerInquiryResults, type BuyerInquiryRow } from './inquiry-view'

type Stage = { name: string; count: number; filter: 'awaiting' | 'quoted'; firstId?: string }

/** Where every open fabric stands. Falls back to the API totals when only the first page is loaded. */
function readStages({ items, totals }: BuyerInquiryResults): Stage[] {
  if (items.length < totals.total) return [
    { name: 'Awaiting quotes', count: totals.awaiting, filter: 'awaiting' }, { name: 'Quoted', count: totals.quoted, filter: 'quoted' }]
  const open = items.filter(item => !['closed', 'cancelled'].includes(item.status))
  return ([['In review', 1, 'awaiting'], ['With mills', 2, 'awaiting'], ['Quoted', 3, 'quoted'], ['Accepted', 4, 'quoted']] as const).map(([name, step, filter]) => {
    const here: BuyerInquiryRow[] = open.filter(item => inquiryProgress(item).step === step)
    return { name, count: here.length, filter, firstId: here[0]?.id }
  })
}

/** One thread through the stages, with a bead holding the number of fabrics at each. */
export default function LoomHero({ totals, overview, onStage }: {
  totals?: BuyerInquiryResults['totals']; overview?: BuyerInquiryResults; onStage: (filter: Stage['filter'], firstId?: string) => void
}) {
  const stages = overview ? readStages(overview) : []
  const last = stages.findLastIndex(stage => stage.count > 0)
  return <section className="inq-strip" aria-labelledby="inquiries-heading">
    <h1 id="inquiries-heading">{headline(totals)}</h1>
    {last >= 0 && <ol className="inq-beads" aria-label="Open fabrics by stage" style={{ '--stages': stages.length, '--last': last } as React.CSSProperties}>
      {stages.map(({ name, count, filter, firstId }) => <li key={name}>
        <button type="button" data-filter={filter} disabled={!count} onClick={() => onStage(filter, firstId)}><b>{count || ''}</b><span>{name}<span className="sr-only">: {count}</span></span></button>
      </li>)}
    </ol>}
    <div className="inq-strip-actions">
      {Boolean(totals?.quoted) && <button type="button" className="inq-button inq-button-green" onClick={() => onStage('quoted')}>Review quotes</button>}
      <a className={`inq-button inq-new ${totals?.quoted ? 'inq-button-night' : 'inq-button-green'}`} href="/buyer/inquiries/new">New RFQ</a>
      <a className="inq-button inq-button-night" href={whatsappLink()} target="_blank" rel="noreferrer" title={'WhatsApp ' + whatsappNumber}>
        <ChatIcon /><span>WhatsApp<span className="sr-only"> {whatsappNumber} (opens a new tab)</span></span></a>
    </div>
  </section>
}
