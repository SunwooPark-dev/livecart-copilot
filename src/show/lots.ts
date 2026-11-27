import { breakEvenPrice, estimateFees, estimatedNet, isFeeRuleUsable, toFeeRule, type FeeRule, type FeeSettings } from "./fees";
import { dollarsToCents, formatCents } from "./money";

export type LotKind = "hook" | "main";

/** UX Spec v1.0 primary states. Exactly one primary state; issues are listed separately and not double-counted. */
export type LotState =
  | "READY"
  | "BELOW_BEP"
  | "MISSING_COST"
  | "MISSING_PRICE"
  | "UNKNOWN_FEES"
  | "INVALID_DATA"
  | "OUT_OF_STOCK"
  | "RECALCULATING"
  | "SAVE_FAILED";

export type LotIssue = {
  code: LotState;
  message: string;
  recovery: string;
};

export type Lot = {
  id: string;
  productId?: string;
  name: string;
  sku: string;
  category: string;
  tile: string;
  kind: LotKind;
  /** null = missing cost (unknown). 0 = confirmed no acquisition cost. */
  cost: number | null;
  targetPrice: number | null;
  hookLines: [string, string, string];
  material: string;
  size: string;
  condition: string;
  stock: number | null;
  zeroCostConfirmed?: boolean;
};

export const LOT_MESSAGES: Record<string, { message: string; recovery: string }> = {
  MISSING_COST: {
    message: "Add product cost to calculate your floor",
    recovery: "Add a cost, or confirm this item has no acquisition cost",
  },
  ZERO_COST_UNCONFIRMED: {
    message: "Confirm this item has no acquisition cost",
    recovery: "Confirm $0 cost before marking the lot Ready",
  },
  NEGATIVE_COST: { message: "Cost cannot be negative", recovery: "Enter a cost of $0 or greater" },
  NEGATIVE_PRICE: { message: "Target price cannot be negative", recovery: "Enter a price greater than $0" },
  MISSING_PRICE: { message: "Add a target live price to finish this lot", recovery: "Enter a target live price" },
  BELOW_BEP: { message: "Target price is below break-even", recovery: "Raise the target or review costs" },
  UNKNOWN_FEES: { message: "Fee settings are not usable for this calculation", recovery: "Fix fee percent and fixed fee in Settings" },
  OUT_OF_STOCK: { message: "This item is out of stock", recovery: "Restock or exclude it from the show" },
  INVALID_DATA: { message: "This product has invalid data", recovery: "Fix the highlighted fields and save again" },
  SAVE_FAILED: { message: "Your changes could not be saved", recovery: "Retry save" },
  EXPORT_FAILED: { message: "Your show plan could not be exported", recovery: "Retry export" },
};

export type LotComputation = {
  lot: Lot;
  fees: number | null;
  minSellPrice: number | null;
  expectedProfit: number | null;
  status: LotState;
  displayStatus: string;
  issues: LotIssue[];
  belowBreakEven: boolean;
  missingCost: boolean;
  ready: boolean;
};

function issue(code: keyof typeof LOT_MESSAGES | LotState, override?: Partial<LotIssue>): LotIssue {
  const catalog = LOT_MESSAGES[code] ?? { message: String(code), recovery: "Review this lot" };
  return { code: (override?.code ?? code) as LotState, message: override?.message ?? catalog.message, recovery: override?.recovery ?? catalog.recovery };
}


export function displayStatus(row: { status: LotState; expectedProfit: number | null; issues: LotIssue[] }): string {
  if (row.issues.some((issue) => issue.message === LOT_MESSAGES.ZERO_COST_UNCONFIRMED.message)) return "Confirm zero cost";
  if (row.status === "READY" && row.expectedProfit === 0) return "At break-even";
  if (row.status === "READY") return "Costs covered";
  if (row.status === "BELOW_BEP") return "Below break-even";
  if (row.status === "MISSING_COST") return "Missing cost";
  if (row.status === "MISSING_PRICE") return "Missing price";
  if (row.status === "UNKNOWN_FEES") return "Unknown fees";
  if (row.status === "INVALID_DATA") return "Invalid data";
  if (row.status === "OUT_OF_STOCK") return "Out of stock";
  return row.status;
}

export function formatProfit(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return formatCents(dollarsToCents(value));
}

export function lotStatus(lot: Lot, settings: FeeSettings | FeeRule, flags?: { recalculating?: boolean; saveFailed?: boolean }): LotComputation {
  const rule = toFeeRule(settings);
  const issues: LotIssue[] = [];
  const missingCost = lot.cost === null;
  const costIsZero = lot.cost === 0;
  const invalidCost = lot.cost !== null && (!Number.isFinite(lot.cost) || lot.cost < 0);
  const invalidPrice = lot.targetPrice !== null && (!Number.isFinite(lot.targetPrice) || lot.targetPrice < 0);
  const hasPrice = lot.targetPrice !== null && Number.isFinite(lot.targetPrice) && lot.targetPrice >= 0 && !invalidPrice;
  const unknownFees = !isFeeRuleUsable(rule);
  const outOfStock = lot.stock !== null && lot.stock <= 0;
  const unconfirmedZero = costIsZero && !lot.zeroCostConfirmed;

  if (invalidCost) issues.push(issue("NEGATIVE_COST", { code: "INVALID_DATA" }));
  if (invalidPrice) issues.push(issue("NEGATIVE_PRICE", { code: "INVALID_DATA" }));
  if (unknownFees) issues.push(issue("UNKNOWN_FEES"));
  if (missingCost) issues.push(issue("MISSING_COST"));
  if (unconfirmedZero) issues.push(issue("ZERO_COST_UNCONFIRMED", { code: "INVALID_DATA" }));
  if (lot.targetPrice === null) issues.push(issue("MISSING_PRICE"));
  if (outOfStock) issues.push(issue("OUT_OF_STOCK"));

  const hideMath = missingCost || invalidCost || unknownFees || unconfirmedZero;
  const minSellPrice = hideMath ? null : breakEvenPrice(lot.cost, rule);
  const feeAmount = hasPrice && !unknownFees ? estimateFees(lot.targetPrice as number, rule) : null;
  const expectedProfit =
    !hideMath && hasPrice ? estimatedNet(lot.targetPrice as number, lot.cost as number, rule) : null;
  const belowBreakEven = expectedProfit !== null && expectedProfit < 0;
  if (belowBreakEven) issues.push(issue("BELOW_BEP"));

  if (flags?.recalculating) issues.push({ code: "RECALCULATING", message: "Recalculating profit", recovery: "Wait for the update to finish" });
  if (flags?.saveFailed) issues.push(issue("SAVE_FAILED"));

  let status: LotState;
  if (flags?.saveFailed) status = "SAVE_FAILED";
  else if (flags?.recalculating) status = "RECALCULATING";
  else if (invalidCost || invalidPrice || unconfirmedZero) status = "INVALID_DATA";
  else if (unknownFees) status = "UNKNOWN_FEES";
  else if (missingCost) status = "MISSING_COST";
  else if (!hasPrice) status = "MISSING_PRICE";
  else if (outOfStock) status = "OUT_OF_STOCK";
  else if (belowBreakEven) status = "BELOW_BEP";
  else status = "READY";

  const ready = status === "READY";
  const computation = {
    lot,
    fees: Number.isFinite(feeAmount as number) ? feeAmount : null,
    minSellPrice,
    expectedProfit: Number.isFinite(expectedProfit as number) ? expectedProfit : null,
    status,
    issues,
    belowBreakEven,
    missingCost,
    ready,
    displayStatus: "",
  };
  computation.displayStatus = displayStatus(computation);
  return computation;
}

export type OverviewMetrics = {
  productCount: number;
  readyCount: number;
  belowBreakEvenCount: number;
  missingCostCount: number;
  attentionCount: number;
  calculableCount: number;
  totalExpectedProfit: number | null;
  rows: LotComputation[];
};

export function computeOverview(lots: Lot[], settings: FeeSettings | FeeRule): OverviewMetrics {
  const rows = lots.map((lot) => lotStatus(lot, settings));
  const readyCount = rows.filter((row) => row.ready).length;
  const belowBreakEvenCount = rows.filter((row) => row.status === "BELOW_BEP").length;
  const missingCostCount = rows.filter((row) => row.status === "MISSING_COST").length;
  const calculableCount = rows.filter((row) => row.expectedProfit !== null).length;
  const profitRows = rows.filter((row) => row.expectedProfit !== null);
  // Never show $0 profit when every cost is missing — total is unknown.
  const totalExpectedProfit =
    calculableCount === 0
      ? null
      : profitRows.reduce((sum, row) => sum + Math.round((row.expectedProfit as number) * 100), 0) / 100;
  return {
    productCount: lots.length,
    readyCount,
    belowBreakEvenCount,
    missingCostCount,
    attentionCount: rows.filter((row) => !row.ready).length,
    calculableCount,
    totalExpectedProfit,
    rows,
  };
}

export function moveLot(lots: Lot[], fromIndex: number, toIndex: number): Lot[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= lots.length ||
    toIndex >= lots.length ||
    fromIndex === toIndex
  ) {
    return lots.slice();
  }
  const next = lots.slice();
  const [item] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, item);
  return next;
}

export function unsoldLots(lots: Lot[], soldIds: Set<string>): Lot[] {
  return lots.filter((lot) => !soldIds.has(lot.id));
}

export function newLotId(): string {
  return `lot-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function emptyLot(partial?: Partial<Lot>): Lot {
  return {
    id: newLotId(),
    name: "",
    sku: "",
    category: "General",
    tile: "📦",
    kind: "main",
    cost: null,
    targetPrice: null,
    hookLines: ["", "", ""],
    material: "",
    size: "",
    condition: "",
    stock: null,
    zeroCostConfirmed: false,
    ...partial,
  };
}

/** Invariant: the primary status always matches the math (guards the mockup Boots false positive). */
export function statusMatchesMath(row: LotComputation): boolean {
  const { status, lot, minSellPrice, expectedProfit, ready, missingCost, belowBreakEven } = row;
  if (status === "MISSING_COST" && !(lot.cost === null)) return false;
  if (lot.cost === 0 && status === "MISSING_COST") return false;
  if (status === "READY") {
    return (
      ready &&
      lot.cost !== null &&
      lot.targetPrice !== null &&
      minSellPrice !== null &&
      lot.targetPrice >= minSellPrice &&
      expectedProfit !== null &&
      expectedProfit >= 0 &&
      !belowBreakEven
    );
  }
  if (status === "BELOW_BEP") {
    return (
      lot.cost !== null &&
      lot.targetPrice !== null &&
      minSellPrice !== null &&
      lot.targetPrice < minSellPrice &&
      !missingCost
    );
  }
  return !ready;
}
