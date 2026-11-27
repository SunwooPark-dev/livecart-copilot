/**
 * Profit engine fee math (UX Spec v1.0).
 *
 * profit = price - lot cost - other costs - fees
 * fees   = price * percent + fixed
 * BEP    = (cost + other + fixed) / (1 - percent), rounded UP to the
 *          cent, then re-verified so estimated profit is not negative.
 *
 * The unit-test / sample-data rule is the synthetic 10% + $0.30 fee.
 * That rule is NOT a platform's published policy. Settings keep a source
 * and effective date, and the seller can edit the rates.
 *
 * Official Whatnot figures (for a later Settings preset only, not the
 * synthetic test rule):
 * - Processing 2.9% of total order value + $0.30 per order, and
 *   commission on item price only, with an 8% worked example:
 *   https://www.whatnot.com/seller/fees
 * - US Standard tier starting commission of 8.00% in many categories:
 *   https://help.whatnot.com/hc/en-us/articles/4847069165965-Whatnot-seller-fees
 */
export const FEE_SOURCE_URLS = [
  "https://www.whatnot.com/seller/fees",
  "https://help.whatnot.com/hc/en-us/articles/4847069165965-Whatnot-seller-fees",
] as const;

export type FeeSettings = {
  /** Combined percent fee (commission + any percent processing), e.g. 0.10. */
  percent: number;
  /** Fixed fee per item, e.g. 0.30. */
  fixed: number;
  /** Other per-item costs included in BEP and net. */
  otherCosts: number;
  source: string;
  effectiveDate: string;
};

/** Spec v1.0 synthetic test fee. Not a platform policy. */
export const SYNTHETIC_FEE: FeeSettings = {
  percent: 0.1,
  fixed: 0.3,
  otherCosts: 0,
  source: "LiveCart synthetic test fee (10% + $0.30). Not a platform policy.",
  effectiveDate: "2026-11-27",
};

export const DEFAULT_FEE_SETTINGS = SYNTHETIC_FEE;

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
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Round up to the next cent, treating exact cents as exact (float-safe). */
export function ceilMoney(value: number): number {
  return Math.ceil(value * 100 - 1e-9) / 100;
}

export function estimateFees(itemPrice: number, settings: FeeSettings): number {
  const fees = normalizeFeeSettings(settings);
  const price = Number.isFinite(itemPrice) && itemPrice > 0 ? itemPrice : 0;
  return roundMoney(price * fees.percent + fees.fixed);
}

export function estimatedNet(itemPrice: number, cost: number, settings: FeeSettings): number {
  const fees = normalizeFeeSettings(settings);
  return roundMoney(itemPrice - cost - fees.otherCosts - estimateFees(itemPrice, fees));
}

/**
 * Break-even price, or null when cost is missing so BEP is unknown.
 * Cost of $0 is valid and produces a BEP. After rounding up, the price is
 * raised by the cent until estimated profit is not negative.
 */
export function breakEvenPrice(cost: number | null, settings: FeeSettings): number | null {
  if (cost === null || !Number.isFinite(cost)) return null;
  if (cost < 0) return null;
  const fees = normalizeFeeSettings(settings);
  const denom = 1 - fees.percent;
  if (denom <= 0) return null;
  let price = ceilMoney((cost + fees.otherCosts + fees.fixed) / denom);
  for (let i = 0; i < 20 && estimatedNet(price, cost, fees) < 0; i += 1) {
    price = roundMoney(price + 0.01);
  }
  return price;
}

export function formatUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);
}
