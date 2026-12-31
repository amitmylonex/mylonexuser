import { describe, expect, it } from "vitest";
import { leftoverNotes, withLeftoverNotes } from "../leftover-notes";
import { parsePlainDescription } from "../parse-text";
import { applySourceChanges } from "../source-review";

describe("notes from pasted text", () => {
  it("keeps the buyer's words that did not fit a field", () => {
    const line = withLeftoverNotes(parsePlainDescription('hello bhai I need 100 cotton and 83" with blue'));
    expect(line.draft.deliveryNotes).toBe("hello bhai I need");
  });
  it("leaves notes empty when every detail was placed", () => {
    const line = parsePlainDescription("100% Cotton, 2/1 twill, 120 gsm, 58 inches, RFD, 3000 m, ready stock");
    expect(leftoverNotes(line)).toBeUndefined();
  });
  it("does not overwrite notes and stays within the field limit", () => {
    const line = parsePlainDescription(`100% cotton twill 120 gsm ${"please pack carefully ".repeat(80)}`);
    expect(withLeftoverNotes(line).draft.deliveryNotes!.length).toBeLessThanOrEqual(1000);
    line.draft.deliveryNotes = "Mine";
    expect(withLeftoverNotes(line).draft.deliveryNotes).toBe("Mine");
  });
  it("follows an edited source only while the notes are untouched", () => {
    const current = withLeftoverNotes(parsePlainDescription("Hello, 100% cotton twill, 120 gsm"));
    const proposal = parsePlainDescription("Urgent order, 100% cotton twill, 120 gsm");
    expect(applySourceChanges(current, proposal, ["additionalSpecs"]).draft.deliveryNotes).toBe("Urgent order");
    current.draft.deliveryNotes = "Mine";
    expect(applySourceChanges(current, proposal, ["additionalSpecs"]).draft.deliveryNotes).toBe("Mine");
  });
});
