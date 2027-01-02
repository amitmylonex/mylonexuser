import { useId } from 'react'
import WeaveSwatch from './WeaveSwatch'
import { inquiryProgress, metres, readable, rupees, shortDate, steps, type BuyerInquiryRow, type InquiryGroup } from './inquiry-view'

/** One submission: its destination and date, then a row for each fabric in it. */
export default function InquiryGroupCard({ group, partial, selected, onPick, isNew }: {
  group: InquiryGroup; partial: boolean; selected?: string; onPick: (id: string) => void; isNew: (id: string) => boolean
}) {
  const headingId = useId()
  const { lines } = group
  return <section className="inq-group" aria-labelledby={headingId}>
    <header><h2 id={headingId}>{group.delivery}</h2>
      <p>{lines.length > 1 && `${lines.length} lines${partial ? ' shown' : ''}, `}<time dateTime={group.createdAt}>{shortDate(group.createdAt)}</time></p></header>
    <ul>{lines.map(item => <li key={item.id}><Line item={item} selected={item.id === selected} fresh={isNew(item.id)} onPick={onPick} /></li>)}</ul>
  </section>
}

function Line({ item, selected, fresh, onPick }: { item: BuyerInquiryRow; selected: boolean; fresh: boolean; onPick: (id: string) => void }) {
  const progress = inquiryProgress(item)
  return <button type="button" className="inq-line" aria-current={selected || undefined} onClick={() => onPick(item.id)}>
    <WeaveSwatch className="inq-chip" cell={7} fabricName={item.fabricName} weaveType={item.weaveType} />
    <span className="inq-line-name"><strong>{item.fabricName}</strong>
      <small>{[metres(item.quantity), readable(item.productionCycle)].filter(Boolean).join(', ')}{fresh && <em>Just sent</em>}</small></span>
    <span className="inq-line-end">{item.bestQuote && <strong>{rupees(item.bestQuote.price)}<small>/m</small></strong>}
      <span data-tone={progress.tone}>{progress.label}</span></span>
    <span className="inq-stitches" data-tone={progress.tone} aria-hidden="true">{steps.map((name, index) => <i key={name} data-done={index <= progress.step} />)}</span>
  </button>
}
