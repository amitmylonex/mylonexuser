import { useEffect, useRef } from 'react'
import FabricLoader from '../../../../../../shared/components/FabricLoader'
import './submission-dialog.css'

type Props = { busy: boolean; result: { lines: { inquiryId: string; rfqNumber: string }[] } | null;
  receiptReady: boolean; warning: string; onSaveReceipt: () => void; onReset: () => void }
export default function SubmissionDialog({ busy, result, receiptReady, warning, onSaveReceipt, onReset }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if ((busy || result) && !element.open) element.showModal()
    if (!busy && !result && element.open) element.close()
  }, [busy, result])
  useEffect(() => {
    if (result && !busy) dialog.current?.querySelector<HTMLElement>('[data-success-focus]')?.focus()
  }, [result, busy, receiptReady])
  return <dialog ref={dialog} className="rfq-submission-dialog" aria-labelledby="rfq-submission-title"
    onCancel={event => event.preventDefault()}>
    {busy ? <div aria-busy="true">
      <h2 id="rfq-submission-title">Submitting your RFQ…</h2>
      <FabricLoader label="Saving your inquiry. Please keep this page open." />
    </div> : result && <>
      <div className="rfq-success-mark" aria-hidden="true">✓</div>
      <h2 id="rfq-submission-title">{result.lines.length === 1 ? 'Your RFQ is submitted' : `${result.lines.length} inquiries submitted`}</h2>
      <p>Your inquiry is under review. You can track its progress in Inquiries.</p>
      <ul className="rfq-saved-references" aria-label="Saved RFQ references" tabIndex={0}>
        {result.lines.map(line => <li key={line.inquiryId}>{line.rfqNumber}</li>)}
      </ul>
      {warning && <p role="status">{warning}</p>}
      {!receiptReady && <button type="button" className="btn-outline" data-success-focus onClick={onSaveReceipt}>Retry saving confirmation</button>}
      <div className="rfq-submission-actions">
        {receiptReady && <a className="btn-primary" href="/buyer/inquiries" data-success-focus>View inquiries</a>}
        <button className="btn-outline" type="button" onClick={onReset}>Create another RFQ</button>
      </div>
      <p className="rfq-submission-note">WhatsApp acknowledgements use your saved Profile number and messaging preference. <a href="/buyer/profile">Manage WhatsApp preference</a></p>
    </>}
  </dialog>
}
