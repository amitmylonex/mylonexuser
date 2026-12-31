import { useEffect, useRef } from "react";
import { Icon } from "./Fields";
import styles from "./styles";
import "./coming-soon-dialog.css";

export const upcomingWays = {
  sheet: { icon: "sheet", label: "Upload Excel sheet", detail: "Soon you can upload one Excel sheet and we will fill in your fabric lines for you." },
  image: { icon: "image", label: "Upload written requirement", detail: "Soon you can upload a photo of a written requirement and we will turn it into fabric lines." },
  voice: { icon: "microphone", label: "Speak requirement", detail: "Soon you can say what you need and we will write the fabric lines for you." },
} as const;

/** Explains a way of starting an RFQ that has not launched, and offers the one that has. */
export default function ComingSoonDialog({ way, onClose, onPaste }: {
  way: keyof typeof upcomingWays;
  onClose: () => void;
  onPaste: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  const { icon, label, detail } = upcomingWays[way];
  return (
    <dialog
      ref={dialog}
      className="rfq-soon-dialog"
      aria-labelledby="rfq-soon-title"
      aria-describedby="rfq-soon-detail"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="rfq-soon-content">
        <span className="rfq-soon-icon" aria-hidden="true"><Icon name={icon} /></span>
        <p className="rfq-soon-eyebrow">Coming soon</p>
        <h2 id="rfq-soon-title">{label}</h2>
        <p id="rfq-soon-detail">{detail} For now, paste your fabric list or type each line.</p>
        <div className="rfq-soon-actions">
          <button type="button" className={styles.primary} onClick={onPaste}>
            <Icon name="paste" /> Paste lines
          </button>
          <button type="button" className={styles.secondary} onClick={onClose}>
            Back to my RFQ
          </button>
        </div>
      </div>
    </dialog>
  );
}
