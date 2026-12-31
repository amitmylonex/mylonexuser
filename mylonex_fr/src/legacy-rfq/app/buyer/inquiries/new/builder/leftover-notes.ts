import type { RfqLine } from "./draft";

const MAX_NOTES = 1000; // The limit of "Notes for this line".
// Claimed by the reader, but no field on the form shows them.
const UNPLACED = ["exclusion", "colourCount", "quotationRequest"];
const FILLER = /^(?:(?:and|or|with|of|in|the|a|an|for|is|are|on|at|by|also|need|needs|i|we)\b[\s,;.:&/-]*)*$/i;

/** The buyer's own words that did not fit any field, for "Notes for this line". */
export function leftoverNotes(line: RfqLine): string | undefined {
  const source = line.original;
  if (!source) return undefined;
  const placed = (line.sourceEvidence ?? [])
    .filter((item) => !UNPLACED.includes(item.field) &&
      ((item.kind ?? "explicit") === "explicit" || (item.field === "gsm" && item.kind === "inferred" && item.value === line.draft.gsm)))
    .sort((a, b) => a.start - b.start);
  const parts: string[] = [];
  let from = 0;
  for (const { start, end } of [...placed, { start: source.length, end: source.length }]) {
    if (start > from) {
      const part = source.slice(from, start).replace(/\s+/g, " ").replace(/^[\s,;:.&-]+|[\s,;:&-]+$/g, "");
      if (/[\p{L}\p{N}]/u.test(part) && !FILLER.test(part)) parts.push(part.replace(/\.$/, ""));
    }
    from = Math.max(from, end);
  }
  const notes = parts.join(", ");
  return notes.length > MAX_NOTES ? `${notes.slice(0, MAX_NOTES - 1).trimEnd()}…` : notes || undefined;
}

/** Fills empty notes on pasted lines. Notes that already have text are kept. */
export function withLeftoverNotes(line: RfqLine): RfqLine {
  if (!line.plainTextSource || line.draft.deliveryNotes) return line;
  return { ...line, draft: { ...line.draft, deliveryNotes: leftoverNotes(line) } };
}
