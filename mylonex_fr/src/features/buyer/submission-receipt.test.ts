import { afterEach, expect, it, vi } from 'vitest'
import { readSubmissionReceipt, saveSubmissionReceipt } from './submission-receipt'

const buyer = '00000000-0000-4000-8000-000000000010'
const result = { batchId: '00000000-0000-4000-8000-000000000020', lines: [{ inquiryId: '00000000-0000-4000-8000-000000000030', rfqNumber: 'RFQ-fixture' }] }
function storage() { const values = new Map<string, string>(); return { setItem: (key: string, value: string) => { values.set(key, value) }, getItem: (key: string) => values.get(key) || null } }
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })
it('stores only a buyer-scoped receipt, and ignores other buyers and expired confirmations', () => {
  vi.stubGlobal('localStorage', storage()); vi.stubGlobal('sessionStorage', storage()); vi.useFakeTimers()
  expect(saveSubmissionReceipt(buyer, result)).toBe(true)
  expect(readSubmissionReceipt(buyer)?.lines).toEqual(result.lines)
  expect(readSubmissionReceipt('00000000-0000-4000-8000-000000000099')).toBeNull()
  vi.advanceTimersByTime(86400001); expect(readSubmissionReceipt(buyer)).toBeNull()
})
it('falls back to session storage and returns false if neither store accepts the receipt', () => {
  vi.stubGlobal('localStorage', { setItem: () => { throw new Error('full') }, getItem: () => { throw new Error('blocked') } })
  vi.stubGlobal('sessionStorage', storage())
  expect(saveSubmissionReceipt(buyer, result)).toBe(true)
  expect(readSubmissionReceipt(buyer)?.batchId).toBe(result.batchId)
  vi.stubGlobal('sessionStorage', { setItem: () => { throw new Error('blocked') } })
  expect(saveSubmissionReceipt(buyer, result)).toBe(false)
})
