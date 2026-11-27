import { DomainError, ErrorCode } from "./errors";
import { MAX_CENTS, MIN_CENTS, ceilDivBig, fromBigIntCents, inBpsRange, inCentRange, toBigIntCents } from "./money";

export type FeeVerificationStatus = "SYNTHETIC_TEST_ONLY" | "UNVERIFIED" | "VERIFIED" | "REVOKED";

export type PercentageComponent = { type: "percentage"; bps: number; label?: string };
export type FixedComponent = { type: "fixed"; cents: number; label?: string };
export type FeeComponent = PercentageComponent | FixedComponent | { type: string; [k: string]: unknown };

export type FeeRuleVersion = {
  id: string;
  workspace_id: string;
  content_hash: string;
  verification_status: FeeVerificationStatus;
  currency: "USD";
  components: FeeComponent[];
  effective_from: string | null;
  effective_to: string | null;
  source: string;
  effectiveDate: string;
};

export const SAMPLE_FEES_V1_ID = "sample-fees-v1";
export const SAMPLE_FEES_V1_HASH = "4c8f0a91c3e7b12d";

export const SAMPLE_FEES_V1: FeeRuleVersion = {
  id: SAMPLE_FEES_V1_ID,
  workspace_id: "ws-demo",
  content_hash: SAMPLE_FEES_V1_HASH,
  verification_status: "SYNTHETIC_TEST_ONLY",
  currency: "USD",
  components: [
    { type: "percentage", bps: 1000, label: "platform" },
    { type: "fixed", cents: 30, label: "fixed_per_transaction" },
  ],
  effective_from: null,
  effective_to: null,
  source: "LiveCart synthetic test fee (10% + $0.30). Not a platform policy.",
  effectiveDate: "2026-11-27",
};

export type G1Rule = { bps: number; fixed: number };

export type RuleParse =
  | { ok: true; rule: G1Rule }
  | { ok: false; code: "UNSUPPORTED_RULE" | "INVALID_INPUT" | "UNKNOWN_FEES" };

export function parseG1Rule(rule: FeeRuleVersion | null | undefined): RuleParse {
  if (!rule) return { ok: false, code: "UNKNOWN_FEES" };
  if (!Array.isArray(rule.components) || rule.components.length === 0) {
    return { ok: false, code: "UNSUPPORTED_RULE" };
  }
  let pct: PercentageComponent | null = null;
  let fixed: FixedComponent | null = null;
  for (const component of rule.components) {
    if (component.type === "percentage") {
      if (pct) return { ok: false, code: "UNSUPPORTED_RULE" };
      pct = component as PercentageComponent;
    } else if (component.type === "fixed") {
      if (fixed) return { ok: false, code: "UNSUPPORTED_RULE" };
      fixed = component as FixedComponent;
    } else {
      return { ok: false, code: "UNSUPPORTED_RULE" };
    }
  }
  if (!pct) return { ok: false, code: "UNSUPPORTED_RULE" };
  if (!Number.isSafeInteger(pct.bps) || pct.bps < 0) return { ok: false, code: "INVALID_INPUT" };
  if (pct.bps >= 10000 || !inBpsRange(pct.bps)) return { ok: false, code: "UNSUPPORTED_RULE" };
  const fixedCents = fixed ? fixed.cents : 0;
  if (!Number.isSafeInteger(fixedCents) || fixedCents < 0) return { ok: false, code: "INVALID_INPUT" };
  return { ok: true, rule: { bps: pct.bps, fixed: fixedCents } };
}

export type FeeComputation =
  | { ok: true; percentageFee: number; fee: number }
  | { ok: false; code: "INVALID_INPUT" | "UNSUPPORTED_RULE" | "UNKNOWN_FEES" };

export function computeFee(priceCents: number, feeRule: FeeRuleVersion): FeeComputation {
  if (!inCentRange(priceCents)) return { ok: false, code: "INVALID_INPUT" };
  const parsed = parseG1Rule(feeRule);
  if (!parsed.ok) return parsed;
  try {
    const percentageFeeBig = ceilDivBig(toBigIntCents(priceCents) * toBigIntCents(parsed.rule.bps), 10000n);
    const feeBig = percentageFeeBig + toBigIntCents(parsed.rule.fixed);
    if (feeBig < 0n) return { ok: false, code: "INVALID_INPUT" };
    const percentageFee = fromBigIntCents(percentageFeeBig);
    const fee = fromBigIntCents(feeBig);
    return { ok: true, percentageFee, fee };
  } catch {
    return { ok: false, code: "INVALID_INPUT" };
  }
}

export type ProfitComputation =
  | { ok: true; fee: number; profit: number }
  | { ok: false; code: "INVALID_INPUT" | "UNSUPPORTED_RULE" | "UNKNOWN_FEES" | "MISSING_DATA" };

export function computeProfit(
  costCents: number | null,
  otherCostCents: number | null,
  priceCents: number | null,
  feeRule: FeeRuleVersion,
): ProfitComputation {
  if (costCents === null || otherCostCents === null || priceCents === null) {
    return { ok: false, code: "MISSING_DATA" };
  }
  if (!inCentRange(costCents) || !inCentRange(otherCostCents) || !inCentRange(priceCents)) {
    return { ok: false, code: "INVALID_INPUT" };
  }
  const fee = computeFee(priceCents, feeRule);
  if (!fee.ok) return fee;
  const profit = priceCents - costCents - otherCostCents - fee.fee;
  if (!Number.isSafeInteger(profit)) return { ok: false, code: "INVALID_INPUT" };
  return { ok: true, fee: fee.fee, profit };
}

export type FloorComputation =
  | { ok: true; floor: number }
  | { ok: false; code: "INVALID_INPUT" | "UNSUPPORTED_RULE" | "UNKNOWN_FEES" | "MISSING_DATA" | "NO_SAFE_FLOOR" };

export function computeFloor(
  costCents: number | null,
  otherCostCents: number | null,
  feeRule: FeeRuleVersion,
): FloorComputation {
  if (costCents === null || otherCostCents === null) return { ok: false, code: "MISSING_DATA" };
  if (!inCentRange(costCents) || !inCentRange(otherCostCents)) return { ok: false, code: "INVALID_INPUT" };
  const parsed = parseG1Rule(feeRule);
  if (!parsed.ok) return parsed;
  const { bps, fixed } = parsed.rule;
  const denom = 10000 - bps;
  if (denom <= 0) return { ok: false, code: "UNSUPPORTED_RULE" };
  let floor: number;
  try {
    const numeratorBase = toBigIntCents(costCents) + toBigIntCents(otherCostCents) + toBigIntCents(fixed);
    if (numeratorBase < 0n) return { ok: false, code: "INVALID_INPUT" };
    const floorBig = ceilDivBig(numeratorBase * 10000n, BigInt(denom));
    if (floorBig < BigInt(MIN_CENTS) || floorBig > BigInt(MAX_CENTS)) return { ok: false, code: "NO_SAFE_FLOOR" };
    floor = fromBigIntCents(floorBig);
  } catch {
    return { ok: false, code: "INVALID_INPUT" };
  }
  const atFloor = computeProfit(costCents, otherCostCents, floor, feeRule);
  if (!atFloor.ok) return { ok: false, code: atFloor.code === "MISSING_DATA" ? "INVALID_INPUT" : atFloor.code };
  if (atFloor.profit < 0) return { ok: false, code: "NO_SAFE_FLOOR" };
  if (floor > MIN_CENTS) {
    const below = computeProfit(costCents, otherCostCents, floor - 1, feeRule);
    if (!below.ok || below.profit >= 0) return { ok: false, code: "NO_SAFE_FLOOR" };
  }
  return { ok: true, floor };
}

/** Lowest price that covers costs and a target margin of selling price. */
export function computeMarginPrice(
  costCents: number | null,
  otherCostCents: number | null,
  marginBps: number,
  feeRule: FeeRuleVersion,
): FloorComputation {
  if (costCents === null || otherCostCents === null) return { ok: false, code: "MISSING_DATA" };
  if (!inCentRange(costCents) || !inCentRange(otherCostCents) || !Number.isSafeInteger(marginBps) || marginBps < 0) {
    return { ok: false, code: "INVALID_INPUT" };
  }
  const parsed = parseG1Rule(feeRule);
  if (!parsed.ok) return parsed;
  if (!inBpsRange(marginBps) && marginBps != 0 && (marginBps < 0 || marginBps >= 10000)) {
    return { ok: false, code: marginBps >= 10000 ? "UNSUPPORTED_RULE" : "INVALID_INPUT" };
  }
  const denom = 10000 - parsed.rule.bps - marginBps;
  if (denom <= 0) return { ok: false, code: "UNSUPPORTED_RULE" };
  try {
    const numeratorBase = toBigIntCents(costCents) + toBigIntCents(otherCostCents) + toBigIntCents(parsed.rule.fixed);
    const priceBig = ceilDivBig(numeratorBase * 10000n, BigInt(denom));
    if (priceBig < BigInt(MIN_CENTS) || priceBig > BigInt(MAX_CENTS)) return { ok: false, code: "NO_SAFE_FLOOR" };
    return { ok: true, floor: fromBigIntCents(priceBig) };
  } catch {
    return { ok: false, code: "INVALID_INPUT" };
  }
}

export function assertUsableRule(rule: FeeRuleVersion): G1Rule {
  const parsed = parseG1Rule(rule);
  if (!parsed.ok) throw new DomainError(ErrorCode[parsed.code], `Fee rule is not usable: ${parsed.code}`);
  return parsed.rule;
}


export type Clock = { now(): Date };
export const systemClock: Clock = { now: () => new Date() };

export class AdjustableClock implements Clock {
  constructor(private t: Date) {}
  now(): Date {
    return new Date(this.t.getTime());
  }
  advanceMs(ms: number): void {
    this.t = new Date(this.t.getTime() + ms);
  }
}


/** Start-inclusive, end-exclusive. null from = -inf, null to = +inf. */
export function feeRuleApplicableAt(rule: FeeRuleVersion, at: Date): boolean {
  const t = at.getTime();
  if (!Number.isFinite(t)) return false;
  if (rule.effective_from && t < Date.parse(rule.effective_from)) return false;
  if (rule.effective_to && t >= Date.parse(rule.effective_to)) return false;
  return true;
}

export function feeRuleApplicable(rule: FeeRuleVersion, scheduledAt: string): boolean {
  const at = new Date(scheduledAt);
  return feeRuleApplicableAt(rule, at);
}

export type FeeSelection =
  | { ok: true; rule: FeeRuleVersion }
  | { ok: false; code: "FEE_RULE_NONE" | "FEE_RULE_AMBIGUOUS" };

/** Exactly one eligible rule must apply; otherwise block. */
export function selectEligibleFeeRule(rules: FeeRuleVersion[], at: Date): FeeSelection {
  const hits = rules.filter((rule) => feeRuleApplicableAt(rule, at) && rule.verification_status !== "REVOKED");
  if (hits.length === 0) return { ok: false, code: "FEE_RULE_NONE" };
  if (hits.length > 1) return { ok: false, code: "FEE_RULE_AMBIGUOUS" };
  return { ok: true, rule: hits[0] };
}
