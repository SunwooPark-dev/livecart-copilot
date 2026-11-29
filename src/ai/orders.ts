import type { ClassifyResult } from "../types";
import { maskPii } from "./masker";

/** Leading "2 ×", "2×", or "2x " / "2 x " count markers. Ascii x needs a space after it so "2x4" stays a size. */
const LEADING_COUNT =
  /^\s*(\d+)\s*(?:×\s*|(?:[xX])\s+)(?=[^\s\d]|[A-Za-z])/;

function takeLeadingCount(masked: string): { qty: number | null; rest: string } {
  const match = LEADING_COUNT.exec(masked);
  if (!match) return { qty: null, rest: masked.trim() };
  const qty = Number(match[1]);
  if (!Number.isFinite(qty) || qty <= 0) return { qty: null, rest: masked.trim() };
  return { qty, rest: masked.slice(match[0].length).trim() };
}

export function inferQuantity(text: string): number {
  const masked = maskPii(text).masked;
  const leading = takeLeadingCount(masked);
  if (leading.qty !== null) return leading.qty;
  const nearby =
    /\b(?:send|want|take|order|\+)\s*(\d+)\b/i.exec(masked) ||
    /\b(\d+)\s+(?:bottles?|packs?|jars?|sets?|mugs?|of)\b/i.exec(masked);
  const qty = Number(nearby?.[1] ?? 1);
  return Number.isFinite(qty) && qty > 0 ? qty : 1;
}

export function inferProduct(text: string, containsPrivateInfo: boolean): string {
  if (containsPrivateInfo) {
    return "item (details kept on device)";
  }
  const masked = maskPii(text).masked;
  const rest = takeLeadingCount(masked).rest.replace(
    /^(?:i'?ll take|i will take|i want|i'?d like|can i get|give me)\s+(?:the|a|an|one)?\s*/i,
    "",
  );
  const m =
    /\b(\d+)\s+(?:bottles?|packs?|jars?|sets?|mugs?)?\s*(?:of\s+)?(.+?)(?:\s+please)?[!.,]?$/i.exec(
      rest,
    );
  if (m) return m[2].trim();
  if (rest) return rest.replace(/\s+please[!.,]?$/i, "").trim() || rest;
  return "item from comment";
}

export function lineItemFromComment(text: string, result: ClassifyResult) {
  return {
    product: inferProduct(text, result.decision.contains_private_info),
    quantity: inferQuantity(text),
    note: result.decision.contains_private_info ? "contact kept on device" : undefined,
    status: "confirmed" as const,
  };
}

/** Captured before classify so a slow or failed cloud call cannot drop the order. */
export function pendingLineFromComment(text: string) {
  const privateInfo = maskPii(text).containsPrivateInfo;
  return {
    product: inferProduct(text, privateInfo),
    quantity: inferQuantity(text),
    note: privateInfo ? "contact kept on device" : undefined,
    status: "pending" as const,
  };
}
