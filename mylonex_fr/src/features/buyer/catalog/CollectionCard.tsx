import WeaveSwatch from '../inquiries/WeaveSwatch'
import { productionLabel, type Collection } from './types'

const fan = [0, 1, 2]

/** A sample book: three swatches that fan open. Choosing one filters the fabrics below. */
export default function CollectionCard({ item, selected, onOpen }: { item?: Collection; selected: boolean; onOpen: () => void }) {
  const first = item?.catalogEntries[0]
  const image = item?.imageUrl || first?.imageUrls[0]
  const count = item?._count.catalogEntries
  return <button type="button" className="fab-book" aria-pressed={selected} onClick={onOpen}>
    <span className="fab-fan" aria-hidden="true">{fan.map(index => <span key={index} style={{ '--i': index } as React.CSSProperties}>
      {index === 2 && image ? <img src={image} alt="" loading="lazy" /> :
        <WeaveSwatch className="fab-weave" cell={6} fabricName={item?.name ?? ''} weaveType={item ? undefined : ['twill', 'satin', 'plain'][index]}
          dye={item ? undefined : ['#7ad859', '#16205c', '#233dff'][index]} />}</span>)}</span>
    <span className="fab-book-text"><strong>{item?.name ?? 'All fabrics'}</strong>
      <small>{item ? [count + (count === 1 ? ' fabric' : ' fabrics'), item.supplier.city].filter(Boolean).join(', ') : 'Everything on offer'}</small>
      {first && <small>{[productionLabel(first.productionCycle), first.leadTimeDays + (first.leadTimeDays === 1 ? ' day' : ' days')].filter(Boolean).join(', ')}</small>}</span>
  </button>
}
