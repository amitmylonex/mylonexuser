import { expect, it } from 'vitest'
import { groupInquiries, headline, inquiryProgress, readyEstimate, requestSpecs, standouts, targetComparison, whatsappLink, type BuyerInquiryRow, type BuyerQuote } from './inquiry-view'

const row = (over: Partial<BuyerInquiryRow> = {}): BuyerInquiryRow => ({
  id: 'a', rfqNumber: 'RFQ-20261230-0001', fabricName: 'Cotton twill', quantity: 1000, deliveryPincode: '400001',
  createdAt: '2026-12-30T10:00:00.000Z', status: 'pending', isFabricQuickRfq: false, matchCount: 0, quoteCount: 0, forwardedCount: 0, ...over,
})
const best = { id: 'q', status: 'APPROVED_FOR_REQUESTER', price: '438.50', leadTimeDays: 30 }

it('maps API state to the matching step and label', () => {
  expect(inquiryProgress(row())).toMatchObject({ step: 1, label: 'Under review' })
  expect(inquiryProgress(row({ forwardedCount: 2 }))).toMatchObject({ step: 2, label: 'Awaiting quotes' })
  expect(inquiryProgress(row({ forwardedCount: 2, quoteCount: 1, bestQuote: best }))).toMatchObject({ step: 3, label: 'Quote ready', note: '₹438.50/m, 30 days' })
  expect(inquiryProgress(row({ quoteCount: 2, bestQuote: best }))).toMatchObject({ label: '2 quotes ready', note: 'From ₹438.50/m, 30 days' })
  expect(inquiryProgress(row({ quoteCount: 1, bestQuote: { ...best, status: 'ACCEPTED_BY_BUYER' } }))).toMatchObject({ step: 4, tone: 'done' })
  expect(inquiryProgress(row({ status: 'closed', quoteCount: 1, bestQuote: best }))).toMatchObject({ step: 3, label: 'Closed', tone: 'quiet' })
})
it('groups lines submitted together, in RFQ order, and keeps separate submissions apart', () => {
  const groups = groupInquiries([
    row({ id: 'c', rfqNumber: 'RFQ-20261231-0001', createdAt: '2026-12-31T10:00:00.000Z' }),
    row({ id: 'b', rfqNumber: 'RFQ-20261230-0002', quantity: 500 }), row(),
  ])
  expect(groups.map(group => group.lines.map(line => line.id))).toEqual([['c'], ['a', 'b']])
  expect(groups[1].metres).toBe(1500)
  expect(groups[1].delivery).toBe('Pincode 400001')
})
it('reads the stored request back into specs', () => {
  expect(requestSpecs('Composition: 100% Linen\nStructure: Woven (Plain) | GSM: 140 | Width: 58 inches\nFabric State: dyed | Color: Navy | Finishes: peach_finish\nPath: Production | Quantity: 1500m'))
    .toEqual({ Composition: '100% Linen', GSM: '140', Width: '58 inches', State: 'Dyed', Colour: 'Navy', Finish: 'Peach finish' })
  expect(requestSpecs()).toEqual({})
})
it('compares a quote with the buyer target and date', () => {
  expect(targetComparison('212', {})).toBeUndefined()
  expect(targetComparison('212.5', { targetPriceMax: 200 })).toEqual({ good: false, text: '₹12.50 above your target' })
  expect(targetComparison('200', { targetPriceMax: 200 })?.good).toBe(true)
  const now = Date.parse('2027-01-02T06:00:00Z')
  expect(readyEstimate(10, '2027-01-20T00:00:00Z', now)).toMatchObject({ good: true, text: '8 days to spare' })
  expect(readyEstimate(30, '2027-01-20T00:00:00Z', now)).toMatchObject({ good: false, text: '12 days late' })
  expect(readyEstimate(30, null, now)).toMatchObject({ good: true, text: '' })
})
it('writes the headline from live totals', () => {
  const totals = { total: 11, withQuotes: 1, withoutQuotes: 10, awaiting: 10, quoted: 1, closed: 0, quick: 0 }
  expect(headline(totals)).toBe('1 fabric has quotes ready')
  expect(headline({ ...totals, quoted: 0 })).toBe('10 fabrics waiting for quotes')
})
it('marks only a strictly better quote and encodes WhatsApp text', () => {
  const quote = (id: string, price: string, leadTimeDays: number) => ({ id, price, leadTimeDays }) as BuyerQuote
  expect(standouts([quote('a', '90', 30), quote('b', '100', 30)])).toEqual({ cheapest: 'a', fastest: undefined })
  expect(standouts([quote('a', '90', 30)])).toEqual({ cheapest: undefined, fastest: undefined })
  expect(whatsappLink('A & B')).toBe('https://wa.me/919769788099?text=A%20%26%20B')
})
