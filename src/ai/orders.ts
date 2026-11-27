import type { ClassifyResult } from "../types";
import { maskPii } from "./masker";

export function inferQuantity(text: string): number {
  const masked = maskPii(text).masked;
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
  const m =
    /\b(\d+)\s+(?:bottles?|packs?|jars?|sets?|mugs?)?\s*(?:of\s+)?(.+?)(?:\s+please)?[!.,]?$/i.exec(
      masked,
    );
  if (m) return m[2].trim();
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
