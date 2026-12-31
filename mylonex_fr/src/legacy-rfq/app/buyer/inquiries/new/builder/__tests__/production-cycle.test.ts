import { describe, expect, it } from "vitest";
import { cycleForQuantity, followQuantity, withDefaultCycle } from "../production-cycle";
import { parsePlainDescription } from "../parse-text";
import { newLine } from "../draft";

const read = (source: string) => withDefaultCycle(parsePlainDescription(source));
const edit = (line: ReturnType<typeof newLine>, quantity?: number) => followQuantity(line, { ...line, draft: { ...line.draft, quantity } });

describe("production cycle from quantity", () => {
  it.each([[undefined, undefined], [9, undefined], [10, "ready_stock"], [800, "ready_stock"], [801, "running_production"],
    [3000, "running_production"], [3001, "made_to_order"], [50000, "made_to_order"]] as const)("maps %s m to %s", (quantity, cycle) => {
    expect(cycleForQuantity(quantity)).toBe(cycle);
  });
  it("suggests a cycle for pasted text only when the buyer did not state one", () => {
    expect(read("100% cotton twill 500 m")).toMatchObject({ productionCycleInferred: true, draft: { productionCycle: "ready_stock" } });
    expect(read("100% cotton twill 500 m made to order").draft.productionCycle).toBe("made_to_order");
    expect(read("100% cotton twill 5000 m ready stock").draft.productionCycle).toBe("ready_stock");
    expect(read("100% cotton twill 500 m ready or running production").draft.productionCycle).toBeUndefined();
    expect(read("100% cotton twill 500 m not ready stock").draft.productionCycle).toBeUndefined();
  });
  it("follows quantity edits until the buyer chooses a cycle", () => {
    let line = edit(newLine(), 500);
    expect(line.draft.productionCycle).toBe("ready_stock");
    line = edit(line, 2000);
    expect(line.draft.productionCycle).toBe("running_production");
    expect(edit(line, undefined).draft.productionCycle).toBeUndefined();
    const chosen = { ...line, productionCycleInferred: false };
    expect(edit(chosen, 9000).draft.productionCycle).toBe("running_production");
  });
});
