import { z } from 'zod'

const receiptSchema = z.object({ buyerId: z.uuid(), batchId: z.uuid(), savedAt: z.number(),
  lines: z.array(z.object({ inquiryId: z.uuid(), rfqNumber: z.string().min(1).max(80) })).min(1).max(200) })
export type SubmissionReceipt = z.infer<typeof receiptSchema>
const key = (buyerId: string) => 'mylonex-rfq-receipt:' + buyerId

export function saveSubmissionReceipt(buyerId: string, result: { batchId: string; lines: { inquiryId: string; rfqNumber: string }[] }) {
  const parsed = receiptSchema.safeParse({ buyerId, batchId: result.batchId, savedAt: Date.now(), lines: result.lines.map(({ inquiryId, rfqNumber }) => ({ inquiryId, rfqNumber })) })
  if (!parsed.success) return false
  const receipt = parsed.data
  for (const storage of [() => localStorage, () => sessionStorage]) {
    try { storage().setItem(key(buyerId), JSON.stringify(receipt)); return true } catch { /* Try the other browser store. */ }
  }
  return false
}
export function readSubmissionReceipt(buyerId: string): SubmissionReceipt | null {
  const receipts: SubmissionReceipt[] = []
  for (const storage of [() => localStorage, () => sessionStorage]) {
    try {
      const parsed = receiptSchema.safeParse(JSON.parse(storage().getItem(key(buyerId)) || 'null'))
      if (parsed.success && parsed.data.buyerId === buyerId && Date.now() - parsed.data.savedAt < 86400000) receipts.push(parsed.data)
    } catch { /* An unavailable store must not prevent reading inquiries. */ }
  }
  return receipts.sort((a, b) => b.savedAt - a.savedAt)[0] || null
}
export function dismissSubmissionReceipt(buyerId: string) {
  for (const storage of [() => localStorage, () => sessionStorage]) {
    try { storage().removeItem(key(buyerId)) } catch { /* Best effort. */ }
  }
}
