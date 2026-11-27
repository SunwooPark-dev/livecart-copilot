import { computeFee, computeFloor, computeProfit, feeRuleApplicable, parseG1Rule, type FeeRuleVersion } from "./fees";
import { inCentRange } from "./money";

export type FeeStatus = "APPLICABLE" | "UNKNOWN" | "EXPIRED" | "NONE" | "AMBIGUOUS" | "UNSUPPORTED" | "INVALID";
export type FloorStatus = "KNOWN" | "UNKNOWN" | "INVALID";
export type ProfitStatus = "PROFITABLE" | "AT_BREAK_EVEN" | "BELOW_BREAK_EVEN" | "UNKNOWN";

export type Issue = { code: string; message: string };

export type Eligibility = {
  canCheck: boolean;
  canVerify: boolean;
  canSell: boolean;
  canStartSession: boolean;
  requiresLossConfirm: boolean;
};

export type EvaluationResult = {
  feeStatus: FeeStatus;
  floorStatus: FloorStatus;
  profitStatus: ProfitStatus;
  floor_cents: number | null;
  profit_cents: number | null;
  fee_cents: number | null;
  eligibility: Eligibility;
  issues: Issue[];
};

export type EvaluateInput = {
  cost_cents: number | null;
  other_cost_cents: number | null;
  target_cents: number | null;
  qty?: number;
  excluded?: boolean;
  feeRule: FeeRuleVersion | null;
  scheduled_at?: string | null;
};

function issue(code: string, message: string): Issue {
  return { code, message };
}

export function evaluateLot(input: EvaluateInput): EvaluationResult {
  const issues: Issue[] = [];
  const qty = input.qty ?? 1;
  if (!Number.isSafeInteger(qty) || qty <= 0) issues.push(issue("QTY_INVALID", "Quantity must be a positive integer"));

  if (!input.feeRule) {
    issues.push(issue("UNKNOWN_FEES", "Fee rule is missing"));
    return finish("UNKNOWN", "UNKNOWN", "UNKNOWN", null, null, null, issues);
  }

  if (input.scheduled_at && !feeRuleApplicable(input.feeRule, input.scheduled_at)) {
    issues.push(issue("FEE_RULE_EXPIRED", "Fee rule is not applicable at scheduled_at"));
    return finish("EXPIRED", "INVALID", "UNKNOWN", null, null, null, issues);
  }

  const parsed = parseG1Rule(input.feeRule);
  if (!parsed.ok) {
    issues.push(issue(parsed.code, `Fee rule rejected: ${parsed.code}`));
    const feeStatus: FeeStatus = parsed.code === "UNKNOWN_FEES" ? "UNKNOWN" : parsed.code === "UNSUPPORTED_RULE" ? "UNSUPPORTED" : "INVALID";
    const floorStatus: FloorStatus = parsed.code === "UNKNOWN_FEES" ? "UNKNOWN" : "INVALID";
    return finish(feeStatus, floorStatus, "UNKNOWN", null, null, null, issues);
  }

  for (const [label, value] of [
    ["cost", input.cost_cents],
    ["other_cost", input.other_cost_cents],
    ["target", input.target_cents],
  ] as const) {
    if (value !== null && value !== undefined && !inCentRange(value)) {
      issues.push(issue("INVALID_INPUT", `${label} is out of range or not an integer cent amount`));
    }
  }
  if (issues.some((row) => row.code === "INVALID_INPUT")) {
    return finish("INVALID", "INVALID", "UNKNOWN", null, null, null, issues);
  }

  const floor = computeFloor(input.cost_cents, input.other_cost_cents, input.feeRule);
  let floorStatus: FloorStatus = "UNKNOWN";
  let floorCents: number | null = null;
  if (floor.ok) {
    floorStatus = "KNOWN";
    floorCents = floor.floor;
  } else if (floor.code === "MISSING_DATA") {
    floorStatus = "UNKNOWN";
    issues.push(issue("MISSING_DATA", "Cost or other cost is unknown"));
  } else if (floor.code === "NO_SAFE_FLOOR") {
    floorStatus = "INVALID";
    issues.push(issue("NO_SAFE_FLOOR", "No safe floor exists in the supported price range"));
  } else {
    floorStatus = "INVALID";
    issues.push(issue(floor.code, `Floor rejected: ${floor.code}`));
  }

  const profit = computeProfit(input.cost_cents, input.other_cost_cents, input.target_cents, input.feeRule);
  let profitStatus: ProfitStatus = "UNKNOWN";
  let profitCents: number | null = null;
  let feeCents: number | null = null;
  if (input.target_cents !== null) {
    const fee = computeFee(input.target_cents, input.feeRule);
    if (fee.ok) feeCents = fee.fee;
  }
  if (profit.ok) {
    profitCents = profit.profit;
    profitStatus = profit.profit > 0 ? "PROFITABLE" : profit.profit === 0 ? "AT_BREAK_EVEN" : "BELOW_BREAK_EVEN";
    if (profit.profit < 0) issues.push(issue("BELOW_BREAK_EVEN", "Target is strictly below the safe floor"));
  } else if (profit.code === "MISSING_DATA") {
    profitStatus = "UNKNOWN";
    if (input.target_cents === null) issues.push(issue("MISSING_DATA", "Target price is unknown"));
  } else {
    issues.push(issue(profit.code, `Profit rejected: ${profit.code}`));
  }

  return finish("APPLICABLE", floorStatus, profitStatus, floorCents, profitCents, feeCents, issues, input.excluded === true);
}

function finish(
  feeStatus: FeeStatus,
  floorStatus: FloorStatus,
  profitStatus: ProfitStatus,
  floor_cents: number | null,
  profit_cents: number | null,
  fee_cents: number | null,
  issues: Issue[],
  excluded = false,
): EvaluationResult {
  const blocked = issues.some((row) =>
    ["INVALID_INPUT", "UNKNOWN_FEES", "UNSUPPORTED_RULE", "NO_SAFE_FLOOR", "FEE_RULE_EXPIRED", "QTY_INVALID"].includes(
      row.code,
    ),
  );
  const missing = issues.some((row) => row.code === "MISSING_DATA");
  const costsCovered = !excluded && !blocked && !missing && (profitStatus === "PROFITABLE" || profitStatus === "AT_BREAK_EVEN");
  const requiresLossConfirm = !excluded && profitStatus === "BELOW_BREAK_EVEN";
  return {
    feeStatus,
    floorStatus,
    profitStatus,
    floor_cents,
    profit_cents,
    fee_cents,
    issues,
    eligibility: {
      canCheck: !blocked && !excluded,
      canVerify: costsCovered,
      canSell: costsCovered || requiresLossConfirm,
      canStartSession: costsCovered,
      requiresLossConfirm,
    },
  };
}

/** Never display $0.00 when profit cannot be computed. */
export function displayProfit(profit_cents: number | null, profitStatus: ProfitStatus): string {
  if (profit_cents === null || profitStatus === "UNKNOWN") return "—";
  const sign = profit_cents < 0 ? "−" : "";
  return `${sign}$${(Math.abs(profit_cents) / 100).toFixed(2)}`;
}
