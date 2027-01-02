import { useState } from 'react'
import { ChatIcon } from './WhatsAppBar'
import { days, metres, optionName, readyEstimate, rupees, standouts, targetComparison, whatsappLink, type BuyerInquiryDetail, type BuyerInquiryRow, type BuyerQuote } from './inquiry-view'

export default function QuotePanel({ item, data }: { item: BuyerInquiryRow; data: BuyerInquiryDetail }) {
  const { quotes } = data
  const [picked, setPicked] = useState<string>()
  const accepted = quotes.find(quote => quote.status === 'ACCEPTED_BY_BUYER')
  const selected = quotes.find(quote => quote.id === picked) ?? accepted ?? quotes[0]
  const decided = Boolean(accepted) || ['closed', 'cancelled'].includes(data.status)
  const best = standouts(quotes)
  const name = optionName(quotes.indexOf(selected))
  const subject = `${item.rfqNumber} (${item.fabricName}, ${metres(item.quantity)}), ${name} at ${rupees(selected.price)}/m`

  return <div className="inq-quotes">
    <fieldset>
      <legend>{decided ? 'Quotes for this fabric' : quotes.length > 1 ? 'Choose a quote' : 'Your quote'}</legend>
      <div className="inq-tickets">
        {quotes.map((quote, index) => <Ticket key={quote.id} quote={quote} name={optionName(index)} item={item} needBy={data.requiredDeliveryDate} decided={decided}
          checked={quote === selected} onPick={() => setPicked(quote.id)}
          tag={quote === accepted ? 'Accepted' : [quote.id === best.cheapest && 'Lowest price', quote.id === best.fastest && 'Fastest'].filter(Boolean).join(', ')} />)}
      </div>
    </fieldset>
    <div className="inq-actions">
      {!decided && <>
        <a className="inq-button inq-button-blue" target="_blank" rel="noreferrer"
          href={whatsappLink(`Hi Mylonex, I want to approve ${subject}. Please send the proforma invoice.`)}><ChatIcon />Approve {name}</a>
        <a className="inq-button" target="_blank" rel="noreferrer"
          href={whatsappLink(`Hi Mylonex, please arrange a counter sample for ${subject}.`)}>Request sample</a>
      </>}
      <a className="inq-button" target="_blank" rel="noreferrer" href={whatsappLink(`Hi Mylonex, I have a question about ${subject}: `)}>Ask a question</a>
      <p>Opens WhatsApp with these details filled in.</p>
    </div>
  </div>
}

function Ticket({ quote, name, item, needBy, decided, checked, onPick, tag }: {
  quote: BuyerQuote; name: string; item: BuyerInquiryRow; needBy?: string | null; decided: boolean; checked: boolean; onPick: () => void; tag: string
}) {
  const target = targetComparison(quote.price, item)
  const ready = readyEstimate(quote.leadTimeDays, needBy)
  const small = quote.moq !== null && quote.moq > item.quantity
  return <label className="inq-ticket">
    <span className="inq-ticket-top"><input type="radio" name={'quote-' + item.id} checked={checked} onChange={onPick} /><strong>{name}</strong>{tag && <em>{tag}</em>}</span>
    <span className="inq-price"><strong>{rupees(quote.price)}</strong>/m</span>
    <span className="inq-sum">{rupees(Math.round(Number(quote.price) * item.quantity))} for {metres(item.quantity)}</span>
    {target && <span className="inq-check" data-good={target.good}>{target.text}</span>}
    <span className="inq-ticket-rows">
      <span><small>Lead time</small><b>{days(quote.leadTimeDays)}{!decided && <i data-good={ready.good}>Order today, ready about {ready.date}{ready.text && `, ${ready.text}`}</i>}</b></span>
      <span><small>Minimum</small><b>{quote.moq ? metres(quote.moq) : 'Ask us'}{small && <i data-good={false}>More than your {metres(item.quantity)}</i>}</b></span>
      <span><small>Sample</small><b>{quote.sampleAvailability || 'Ask us'}</b></span>
      <span><small>Ships from</small><b>{quote.dispatchLocation || 'Ask us'}</b></span>
      <span><small>Match</small><b>{quote.quoteType === 'exact' ? 'Exact match' : 'Indicative price'}</b></span>
    </span>
  </label>
}
