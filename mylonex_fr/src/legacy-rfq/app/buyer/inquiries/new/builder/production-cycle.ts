import type { RfqLine } from "./draft";

/** The usual production cycle for a quantity in metres. Below 10 m nothing is suggested. */
export function cycleForQuantity(quantity: number | undefined): RfqLine["draft"]["productionCycle"] {
  if (!quantity || quantity < 10) return undefined;
  if (quantity <= 800) return "ready_stock";
  if (quantity <= 3000) return "running_production";
  return "made_to_order";
}

/** Suggests a cycle from the quantity. A cycle that was stated or chosen, or that is in dispute, is left alone. */
export function withDefaultCycle(line: RfqLine): RfqLine {
  if (line.draft.productionCycle && !line.productionCycleInferred) return line;
  if (line.warnings.some((warning) => /(?:conflicting|negated) production cycle/i.test(warning))) return line;
  const productionCycle = cycleForQuantity(line.draft.quantity);
  if (productionCycle === line.draft.productionCycle) return line;
  return { ...line, productionCycleInferred: !!productionCycle, draft: { ...line.draft, productionCycle } };
}

/** Keeps a suggested cycle in step with quantity edits, until the buyer chooses one. */
export function followQuantity(previous: RfqLine, next: RfqLine): RfqLine {
  if (next.draft.productionCycle !== previous.draft.productionCycle) {
    return next.productionCycleInferred && previous.productionCycleInferred ? { ...next, productionCycleInferred: false } : next;
  }
  return next.draft.quantity === previous.draft.quantity ? next : withDefaultCycle(next);
}
