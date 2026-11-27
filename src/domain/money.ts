/** Integer-cent money. Null is unknown and is never treated as 0. Out of range is rejected, not clamped. */
export const MIN_CENTS = 0;
export const MAX_CENTS = 10_000_000;
export const ENGINE_VERSION = "livecart-engine-v1.1.1";
export const PLAN_HASH_SCHEMA = "plan-hash-v1";

export type Cents = number;

export function ceilDiv(n: number, d: number): number {
  if (!Number.isSafeInteger(n) || !Number.isSafeInteger(d) || n < 0 || d <= 0) {
    throw new RangeError("ceilDiv requires non-negative integers and a positive divisor");
  }
  return Math.floor((n + d - 1) / d);
}

export function isSafeInt(n: number): boolean {
  return Number.isSafeInteger(n);
}

export function inCentRange(cents: number): boolean {
  return Number.isSafeInteger(cents) && cents >= MIN_CENTS && cents <= MAX_CENTS;
}

/** Returns true when a*b would leave the safe-integer range. */
export function mulOverflows(a: number, b: number): boolean {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) return true;
  if (a === 0 || b === 0) return false;
  const prod = a * b;
  return !Number.isSafeInteger(prod);
}

export function normalizeMoneyInput(raw: string | null | undefined): string {
  let s = String(raw ?? "").trim();
  if (!s) return "";
  if (s.startsWith("$")) s = s.slice(1).trim();
  s = s.replace(/,/g, "");
  if (s.startsWith(".")) s = `0${s}`;
  return s;
}

/** Blank → null. Invalid format or out of range → NaN. Never imputes 0 for a blank. */
export function parseMoney(raw: string | null | undefined): number | null {
  const s = normalizeMoneyInput(raw);
  if (!s) return null;
  if (!/^\d+(?:\.\d{1,2})?$/.test(s)) return Number.NaN;
  const [whole, frac = ""] = s.split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) return Number.NaN;
  if (cents > MAX_CENTS) return Number.NaN;
  return cents;
}

export function formatCents(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return "—";
  const sign = cents < 0 ? "−" : "";
  return `${sign}$${(Math.abs(cents) / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}


export const MIN_BPS = 0;
export const MAX_BPS = 9999;

export function toBigIntCents(cents: number): bigint {
  if (!Number.isSafeInteger(cents)) throw new RangeError("cents must be a safe integer");
  return BigInt(cents);
}

export function fromBigIntCents(value: bigint): number {
  if (value < BigInt(Number.MIN_SAFE_INTEGER) || value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError("bigint cents exceed the safe integer range");
  }
  return Number(value);
}

/** BigInt ceil division for n >= 0, d > 0. */
export function ceilDivBig(n: bigint, d: bigint): bigint {
  if (n < 0n || d <= 0n) throw new RangeError("ceilDivBig requires n >= 0 and d > 0");
  return (n + d - 1n) / d;
}

export function inBpsRange(bps: number): boolean {
  return Number.isSafeInteger(bps) && bps >= MIN_BPS && bps <= MAX_BPS;
}
