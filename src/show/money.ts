/** Integer-cent money helpers. USD only. Blank is unknown, never imputed as $0. */
export const MAX_CENTS = 10_000_000; // $100,000.00

/** Normalize typable amounts: '$1,000.00', '1,000', '.50'. */
export function normalizeMoneyInput(raw: string | null | undefined): string {
  let s = String(raw ?? "").trim();
  if (!s) return "";
  if (s.startsWith("$")) s = s.slice(1).trim();
  s = s.replace(/,/g, "");
  if (s.startsWith(".")) s = `0${s}`;
  return s;
}

/**
 * Blank → null (unknown). Invalid format/range → NaN.
 * Accepts 1,000.00 and .50. Rejects negatives and more than two decimals.
 */
export function parseMoney(raw: string | null | undefined): number | null {
  const s = normalizeMoneyInput(raw);
  if (!s) return null;
  if (!/^\d+(?:\.\d{1,2})?$/.test(s)) return Number.NaN;
  const [whole, frac = ""] = s.split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents <= MAX_CENTS ? cents : Number.NaN;
}

export function validCents(n: number | null | undefined): n is number {
  return n !== null && n !== undefined && Number.isSafeInteger(n) && n >= 0 && n <= MAX_CENTS;
}

export function dollarsToCents(dollars: number): number {
  return Math.round(dollars * 100);
}

export function centsToDollars(cents: number): number {
  return Math.round(cents) / 100;
}

export function formatCents(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return "—";
  const sign = cents < 0 ? "−" : "";
  return `${sign}$${(Math.abs(cents) / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function dollarsInputValue(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return "";
  return (cents / 100).toFixed(2);
}
