import type { Inquiry, Quote } from '../../../shared/session/rfq-api'

export type BuyerInquiryRow = Inquiry & {
  isFabricQuickRfq: boolean
  status: string; weaveType?: string; deliveryCity?: string; deliveryState?: string
  matchCount: number; quoteCount: number; forwardedCount: number
  bestQuote?: { id: string; status: string; price: string; leadTimeDays: number } | null
}
export type BuyerInquiryResults = {
  items: BuyerInquiryRow[]; filteredTotal: number; page: number; pageSize: number
  totals: { total: number; withQuotes: number; withoutQuotes: number; awaiting: number; quoted: number; closed: number; quick: number }
}
export type BuyerQuote = Omit<Quote, 'moq' | 'dispatchLocation'> & { moq: number | null; dispatchLocation: string | null; responseImageUrls: string[] }
export type BuyerInquiryDetail = Inquiry & { status: string; requiredDeliveryDate?: string | null; buyerMessage?: string; quotes: BuyerQuote[] }

// Every step is a state the API reports today. Add Sample and PO here once the backend tracks them.
export const steps = ['Sent', 'Review', 'Mills', 'Quoted', 'Accepted'] as const

export type Progress = { step: number; label: string; note: string; tone: 'quiet' | 'waiting' | 'action' | 'done' }

export function inquiryProgress(item: BuyerInquiryRow): Progress {
  const accepted = item.bestQuote?.status === 'ACCEPTED_BY_BUYER'
  const step = accepted ? 4 : item.quoteCount ? 3 : item.forwardedCount ? 2 : 1
  const best = item.bestQuote
  const price = best ? `${item.quoteCount > 1 ? 'From ' : ''}${rupees(best.price)}/m, ${days(best.leadTimeDays)}` : ''
  if (['closed', 'cancelled'].includes(item.status)) return { step, label: item.status === 'cancelled' ? 'Cancelled' : 'Closed', note: price, tone: 'quiet' }
  if (accepted) return { step, label: 'Quote accepted', note: price, tone: 'done' }
  if (step === 3) return { step, label: item.quoteCount > 1 ? item.quoteCount + ' quotes ready' : 'Quote ready', note: price, tone: 'action' }
  if (step === 2) return { step, label: 'Awaiting quotes', note: 'Mills are working on a price', tone: 'waiting' }
  return { step, label: 'Under review', note: 'We are matching it to mills', tone: 'quiet' }
}

export type InquiryGroup = { key: string; lines: BuyerInquiryRow[]; metres: number; delivery: string; createdAt: string }

/** Lines submitted together are written by one insert, so they share the exact creation time. */
export function groupInquiries(items: BuyerInquiryRow[]): InquiryGroup[] {
  const groups = new Map<string, BuyerInquiryRow[]>()
  for (const item of items) groups.set(item.createdAt, [...(groups.get(item.createdAt) ?? []), item])
  return [...groups.values()].map(unsorted => {
    const lines = unsorted.toSorted((a, b) => a.rfqNumber.localeCompare(b.rfqNumber, 'en', { numeric: true }))
    const [first] = lines
    return {
      key: first.createdAt, lines, createdAt: first.createdAt,
      metres: lines.reduce((total, line) => total + line.quantity, 0),
      delivery: [first.deliveryCity, first.deliveryState].filter(Boolean).join(', ') || 'Pincode ' + first.deliveryPincode,
    }
  })
}

export const readable = (value?: string) => value ? value.charAt(0).toUpperCase() + value.slice(1).replaceAll('_', ' ') : ''
export const metres = (value: number) => value.toLocaleString('en-IN') + '\u00a0m'
export const days = (value: number) => value + (value === 1 ? ' day' : ' days')
export const rupees = (value: number | string) => '₹' + Number(value).toLocaleString('en-IN', { minimumFractionDigits: Number(value) % 1 ? 2 : 0, maximumFractionDigits: 2 })
export const shortDate = (value: string) => new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

export const whatsappNumber = '+91 97697 88099'
export function whatsappLink(message?: string) {
  return 'https://wa.me/' + whatsappNumber.replace(/\D/g, '') + (message ? '?text=' + encodeURIComponent(message) : '')
}

export const optionName = (index: number) => 'Option ' + String.fromCharCode(65 + index)

/** Only worth pointing out when one option is strictly better than all the others. */
export function standouts(quotes: BuyerQuote[]) {
  const best = (read: (quote: BuyerQuote) => number) => {
    if (quotes.length < 2) return undefined
    const [first, second] = quotes.toSorted((a, b) => read(a) - read(b))
    return read(first) < read(second) ? first.id : undefined
  }
  return { cheapest: best(quote => Number(quote.price)), fastest: best(quote => quote.leadTimeDays) }
}

/** The API stores the request as "Label: value" parts; pick out the ones a buyer checks a quote against. */
const specLabels = { GSM: 'GSM', Width: 'Width', Composition: 'Composition', 'Fabric State': 'State', Color: 'Colour', Finishes: 'Finish', 'End Use': 'End use',
  'Technical Specs': 'Construction', 'Additional Specs': 'Notes', 'Buyer Note': 'Notes', Certifications: 'Certificates' }
export function requestSpecs(message = '') {
  const specs: Record<string, string> = {}
  for (const part of message.split(/\s\|\s|\n/)) {
    const split = part.indexOf(': ')
    const label = specLabels[part.slice(0, split).trim() as keyof typeof specLabels]
    const value = part.slice(split + 2).trim()
    if (split > 0 && label && value && value !== 'undefined') specs[label] = label === 'Finish' || label === 'State' ? readable(value) : value
  }
  return specs
}

export function targetComparison(price: string, item: { targetPriceMin?: number | null; targetPriceMax?: number | null }) {
  const target = item.targetPriceMax ?? item.targetPriceMin
  if (target == null) return undefined
  const over = Math.round((Number(price) - target) * 100) / 100
  return over > 0 ? { good: false, text: rupees(over) + ' above your target' } : { good: true, text: 'Within your target' }
}

const day = 86_400_000
/** Lead time counted from today, compared with the date the buyer asked for. */
export function readyEstimate(leadTimeDays: number, needBy?: string | null, now = Date.now()) {
  const ready = now + leadTimeDays * day
  const spare = needBy ? Math.floor((Date.parse(needBy) + day - ready) / day) : undefined
  return { date: new Date(ready).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
    good: spare === undefined || spare >= 0,
    text: spare === undefined ? '' : spare >= 0 ? `${days(spare)} to spare` : `${days(-spare)} late` }
}

export function headline(totals?: BuyerInquiryResults['totals']) {
  if (!totals) return 'Your inquiries'
  const fabrics = (count: number) => count === 1 ? '1 fabric' : count + ' fabrics'
  if (totals.quoted) return `${fabrics(totals.quoted)} ${totals.quoted === 1 ? 'has' : 'have'} quotes ready`
  if (totals.awaiting) return fabrics(totals.awaiting) + ' waiting for quotes'
  return totals.total ? 'Nothing open right now' : 'Send your first inquiry'
}
