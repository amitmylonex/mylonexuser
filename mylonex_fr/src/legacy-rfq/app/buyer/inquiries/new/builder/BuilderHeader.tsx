import { useState } from "react";
import ComingSoonDialog, { upcomingWays } from "./ComingSoonDialog";
import { Icon } from "./Fields";
import styles from "./styles";

export default function BuilderHeader({
  disabled,
  onPaste,
  // Not used until these launch: imageMode, onSheet, onImage, onVoice,
}: {
  disabled: boolean;
  imageMode: boolean;
  onPaste: () => void;
  onSheet: () => void;
  onImage: () => void;
  onVoice: () => void;
}) {
  const [soon, setSoon] = useState<keyof typeof upcomingWays | null>(null);
  return (
    <div className={styles.headerSection}>
      <header className={styles.pageHeader}>
        <div>
          <p className={styles.eyebrow}>Buyer portal</p>
          <h1>New RFQ</h1>
          <p>
            Type each fabric as a line, or paste them in one go. Seven details are required. The rest sharpen the match.
          </p>
        </div>
        <div className={`${styles.topActions} rfq-start-ways`} aria-label="Ways to start an RFQ">
          <button type="button" className={styles.secondary} disabled={disabled} onClick={onPaste}>
            <Icon name="paste" /> Paste lines
          </button>
          {/* These open a "coming soon" message. To launch one, give it its own button that calls onSheet,
              onImage or onVoice (props above). For Excel, also add "sheet" in ImportDialog.tsx. */}
          {(Object.keys(upcomingWays) as (keyof typeof upcomingWays)[]).map((way) => (
            <button key={way} type="button" className={styles.secondary} disabled={disabled} aria-haspopup="dialog" onClick={() => setSoon(way)}>
              <Icon name={upcomingWays[way].icon} /> {upcomingWays[way].label} <span className="rfq-soon-badge">Soon</span>
            </button>
          ))}
        </div>
      </header>
      <p className={styles.guidance} role="note" aria-label="For best results">
        <strong>For best results</strong>{" "}
        <span>
          For the best supplier matches, enter clear details for each fabric line. Include units and blend percentages where known, and
          review any pasted details before sending. Missing or unclear information may require follow-up.
        </span>
      </p>
      {soon && (
        <ComingSoonDialog
          way={soon}
          onClose={() => setSoon(null)}
          onPaste={() => {
            setSoon(null);
            onPaste();
          }}
        />
      )}
    </div>
  );
}
