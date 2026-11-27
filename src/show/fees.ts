/**
 * Pure fee engine in integer cents.
 *
 * Components are separate and versioned. Any unknown/invalid required
 * component fails closed (returns null). Live fee fields are editable
 * examples unless official === true (verified from a published page).
 *
 * Synthetic default (NOT a platform policy):
 *   platform 10% + $0.30 fixed
 *   fee_cents   = ceil(price_cents / 10) + 30
 *   floor_cents = ceil((cost_cents + 30) * 10 / 9)
 *   profit_cents = price_cents - cost_cents - fee_cents
 */
import {
  MAX_CENTS,
  centsToDollars,
  dollarsToCents,
  formatCents,
  parseMoney,
  validCents,
} from "./money";

export const FEE_SOURCE_URLS = [
  "https://www.whatnot.com/seller/fees",
  "https://help.whatnot.com/hc/en-us/articles/4847069165965-Whatnot-seller-fees",
] as const;

export type FeeRule = {
  version: string;
  /** Platform commission, e.g. 0.10. null = unknown (fail closed). */
  platformPct: number | null;
  /** Payment processing percent, e.g. 0.029. */
  paymentPct: number | null;
  fixedCents: number | null;
  shippingCents: number | null;
  packagingCents: number | null;
  source: string;
  effectiveDate: string;
  /** True only when the rule was taken from a verified official page. */
  official: boolean;
};

/** @deprecated Use FeeRule. Kept so existing tests and dollar wrappers compile. */
export type FeeSettings = {
  percent: number;
  fixed: number;
  otherCosts: number;
  source: string;
  effectiveDate: string;
};

export const SYNTHETIC_FEE_RULE: FeeRule = {
  version: "synthetic-10plus30-v1",
  platformPct: 0.1,
  paymentPct: 0,
  fixedCents: 30,
  shippingCents: 0,
  packagingCents: 0,
  source: "LiveCart synthetic test fee (10% platform + $0.30 fixed). Not a platform policy.",
  effectiveDate: "2026-11-27",
  official: false,
};

export const SYNTHETIC_FEE: FeeSettings = {
  percent: 0.1,
  fixed: 0.3,
  otherCosts: 0,
  source: SYNTHETIC_FEE_RULE.source,
  effectiveDate: SYNTHETIC_FEE_RULE.effectiveDate,
};

export const DEFAULT_FEE_SETTINGS = SYNTHETIC_FEE;

export function isFeeComponentKnown(value: number | null | undefined): value is number {
  return value !== null && value !== undefined && Number.isFinite(value);
}

export function isFeeRuleUsable(rule: FeeRule): boolean {
  if (!isFeeComponentKnown(rule.platformPct) || rule.platformPct < 0 || rule.platformPct >= 1) return false;
  if (!isFeeComponentKnown(rule.paymentPct) || rule.paymentPct < 0 || rule.paymentPct >= 1) return false;
  if (rule.platformPct + rule.paymentPct >= 1) return false;
  if (!isFeeComponentKnown(rule.fixedCents) || rule.fixedCents < 0 || !Number.isSafeInteger(rule.fixedCents)) return false;
  if (!isFeeComponentKnown(rule.shippingCents) || rule.shippingCents < 0 || !Number.isSafeInteger(rule.shippingCents)) return false;
  if (!isFeeComponentKnown(rule.packagingCents) || rule.packagingCents < 0 || !Number.isSafeInteger(rule.packagingCents)) {
    return false;
  }
  return true;
}

export function combinedPercent(rule: FeeRule): number | null {
  if (!isFeeRuleUsable(rule)) return null;
  return (rule.platformPct as number) + (rule.paymentPct as number);
}

export function addedCents(rule: FeeRule): number | null {
  if (!isFeeRuleUsable(rule)) return null;
  return (rule.fixedCents as number) + (rule.shippingCents as number) + (rule.packagingCents as number);
}

export function isSyntheticTenPlusThirty(rule: FeeRule | FeeSettings): boolean {
  const fees = toFeeRule(rule);
  return (
    isFeeRuleUsable(fees) &&
    fees.platformPct === 0.1 &&
    fees.paymentPct === 0 &&
    fees.fixedCents === 30 &&
    fees.shippingCents === 0 &&
    fees.packagingCents === 0
  );
}

export function toFeeRule(input: FeeRule | FeeSettings | Partial<FeeRule> | Partial<FeeSettings> | null | undefined): FeeRule {
  if (!input) {
    return { ...SYNTHETIC_FEE_RULE, platformPct: null, paymentPct: null, fixedCents: null, shippingCents: null, packagingCents: null, version: "unknown", official: false };
  }
  if ("platformPct" in input || "version" in input) {
    const row = input as Partial<FeeRule>;
    return {
      version: row.version?.trim() || "custom",
      platformPct: "platformPct" in row ? nullIfUnknown(row.platformPct) : null,
      paymentPct: "paymentPct" in row ? nullIfUnknown(row.paymentPct) : null,
      fixedCents: "fixedCents" in row ? intOrNull(row.fixedCents) : null,
      shippingCents: "shippingCents" in row ? intOrNull(row.shippingCents) : null,
      packagingCents: "packagingCents" in row ? intOrNull(row.packagingCents) : null,
      source: row.source?.trim() || SYNTHETIC_FEE_RULE.source,
      effectiveDate: row.effectiveDate?.trim() || SYNTHETIC_FEE_RULE.effectiveDate,
      official: row.official === true,
    };
  }
  const legacy = input as Partial<FeeSettings>;
  const hasPercent = typeof legacy.percent === "number";
  const hasFixed = typeof legacy.fixed === "number";
  const hasOther = typeof legacy.otherCosts === "number";
  return {
    version: "legacy-settings",
    platformPct: hasPercent ? legacy.percent ?? null : null,
    paymentPct: hasPercent ? 0 : null,
    fixedCents: hasFixed && Number.isFinite(legacy.fixed) ? dollarsToCents(legacy.fixed as number) : null,
    shippingCents: hasOther ? 0 : null,
    packagingCents: hasOther && Number.isFinite(legacy.otherCosts) ? dollarsToCents(legacy.otherCosts as number) : null,
    source: legacy.source?.trim() || SYNTHETIC_FEE_RULE.source,
    effectiveDate: legacy.effectiveDate?.trim() || SYNTHETIC_FEE_RULE.effectiveDate,
    official: false,
  };
}

function nullIfUnknown(value: number | null | undefined): number | null {
  return value === null || value === undefined || !Number.isFinite(value) ? null : value;
}

function intOrNull(value: number | null | undefined): number | null {
  return value === null || value === undefined || !Number.isSafeInteger(value) ? null : value;
}

export function feeRuleFingerprint(rule: FeeRule): string {
  return JSON.stringify({
    version: rule.version,
    platformPct: rule.platformPct,
    paymentPct: rule.paymentPct,
    fixedCents: rule.fixedCents,
    shippingCents: rule.shippingCents,
    packagingCents: rule.packagingCents,
  });
}

export function customFeeRule(partial: Partial<FeeRule>): FeeRule {
  const rule = toFeeRule({ ...SYNTHETIC_FEE_RULE, ...partial, official: false });
  rule.version = `custom-${simpleHash(feeRuleFingerprint(rule))}`;
  return rule;
}

export function simpleHash(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** Fee in cents. Unknown price or unusable rule → null. */
export function feeCents(priceCents: number, rule: FeeRule | FeeSettings = SYNTHETIC_FEE_RULE): number | null {
  if (!validCents(priceCents)) return null;
  const fees = toFeeRule(rule);
  if (!isFeeRuleUsable(fees)) return null;
  if (isSyntheticTenPlusThirty(fees)) return Math.ceil(priceCents / 10) + 30;
  const percent = combinedPercent(fees) as number;
  const added = addedCents(fees) as number;
  return Math.ceil(priceCents * percent) + added;
}

/** Break-even price in cents, or null when cost or fees are unknown. */
export function floorCents(costCents: number, rule: FeeRule | FeeSettings = SYNTHETIC_FEE_RULE): number | null {
  if (!validCents(costCents)) return null;
  const fees = toFeeRule(rule);
  if (!isFeeRuleUsable(fees)) return null;
  if (isSyntheticTenPlusThirty(fees)) {
    const floor = Math.ceil(((costCents + 30) * 10) / 9);
    return floor > MAX_CENTS ? null : floor;
  }
  const percent = combinedPercent(fees) as number;
  const denom = 1 - percent;
  if (denom <= 0) return null;
  const floor = Math.ceil(((costCents + (addedCents(fees) as number)) / denom));
  return floor > MAX_CENTS ? null : floor;
}

export function profitCents(
  costCents: number,
  priceCents: number,
  rule: FeeRule | FeeSettings = SYNTHETIC_FEE_RULE,
): number | null {
  const fee = feeCents(priceCents, rule);
  if (!validCents(costCents) || !validCents(priceCents) || fee === null) return null;
  return priceCents - costCents - fee;
}

/**
 * Lowest price that covers costs and a target margin of selling price.
 * Boots $52.80, 10%+$0.30, 20% margin → $75.86, profit $15.17.
 */
export function marginPriceCents(
  costCents: number,
  margin: number,
  rule: FeeRule | FeeSettings = SYNTHETIC_FEE_RULE,
): number | null {
  if (!validCents(costCents) || !Number.isFinite(margin) || margin < 0) return null;
  const fees = toFeeRule(rule);
  if (!isFeeRuleUsable(fees)) return null;
  const percent = combinedPercent(fees) as number;
  const denom = 1 - percent - margin;
  if (denom <= 0) return null;
  const price = Math.ceil((costCents + (addedCents(fees) as number)) / denom);
  return price > MAX_CENTS ? null : price;
}

export function estimateFees(itemPrice: number, settings: FeeRule | FeeSettings): number {
  const cents = feeCents(dollarsToCents(itemPrice), settings);
  return cents === null ? Number.NaN : centsToDollars(cents);
}

export function breakEvenPrice(cost: number | null, settings: FeeRule | FeeSettings): number | null {
  if (cost === null || !Number.isFinite(cost) || cost < 0) return null;
  const floor = floorCents(dollarsToCents(cost), settings);
  return floor === null ? null : centsToDollars(floor);
}

export function estimatedNet(itemPrice: number, cost: number, settings: FeeRule | FeeSettings): number {
  const value = profitCents(dollarsToCents(cost), dollarsToCents(itemPrice), settings);
  return value === null ? Number.NaN : centsToDollars(value);
}

export function normalizeFeeSettings(input: Partial<FeeSettings> | null | undefined): FeeSettings {
  const merged = { ...SYNTHETIC_FEE, ...input };
  const finite = (value: number, fallback: number, max = Number.POSITIVE_INFINITY) =>
    Number.isFinite(value) && value >= 0 && value < max ? value : fallback;
  return {
    percent: finite(merged.percent, SYNTHETIC_FEE.percent, 1),
    fixed: finite(merged.fixed, SYNTHETIC_FEE.fixed),
    otherCosts: finite(merged.otherCosts, SYNTHETIC_FEE.otherCosts),
    source: merged.source?.trim() ? merged.source : SYNTHETIC_FEE.source,
    effectiveDate: merged.effectiveDate?.trim() ? merged.effectiveDate : SYNTHETIC_FEE.effectiveDate,
  };
}

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function ceilMoney(value: number): number {
  return Math.ceil(value * 100 - 1e-9) / 100;
}

export function formatUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return formatCents(dollarsToCents(value));
}

export { MAX_CENTS, formatCents, parseMoney, validCents } from "./money";
