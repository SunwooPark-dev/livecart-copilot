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
    /\b(\d+)\s+(?:bottles?|packs?|jars?|sets?|mugs?|of)\b/i.exec(masked) ||
    // A small count right before a word ("2 red hoodies"). Phone and address digits are masked by now.
    /(?:^|\s)(\d{1,3})\s+(?=[A-Za-z])/.exec(masked);
  const qty = Number(nearby?.[1] ?? 1);
  return Number.isFinite(qty) && qty > 0 ? qty : 1;
}

/** Shown when no product word survives cleaning. */
export const UNKNOWN_PRODUCT = "item";
/** Note on orders whose comment had a name, phone, email, or address. */
export const CONTACT_MASKED_NOTE = "contact masked";

const FILLER_RE = new RegExp(
  "\\b(?:" +
    [
      "i'?ll take", "i will take", "i'?ll have", "i want", "i'?d like", "i would like", "can i get", "could i get",
      "can i have", "give me", "gimme", "i need", "i'?ll buy", "add", "send", "ship", "order", "buy", "get",
      "please", "pls", "plz", "thanks", "thank you", "thx", "ty", "hi", "hello", "hey", "yes", "ok", "okay",
      "i'?m", "i am", "my name is", "this is", "phone", "call", "text", "email", "me", "my", "us", "it",
      "the", "a", "an", "some", "one", "of", "x", "qty", "pcs?", "pieces?", "bottles?", "packs?", "jars?", "sets?",
      "too", "also", "now", "just", "would", "like",
    ].join("|") +
    ")\\b",
  "gi",
);
const PII_TOKEN_RE = /\[(?:NAME|PHONE|EMAIL|ADDRESS)\]/g;
const SIZE_RE = /\b(?:size\s+|in\s+(?:a\s+)?(?:size\s+)?)?(XXS|XS|XXL|XL|S|M|L|small|medium|large|extra large)\b(?:\s+size)?/i;
const SIZE_WORD_RE = /\bsize\s+(\d{1,2}(?:\.5)?)\b/i;
const COLORS = ["red", "blue", "black", "white", "green", "navy", "brown", "grey", "gray", "pink", "beige", "cream", "yellow", "purple", "orange", "tan", "olive"];
const COLOR_RE = new RegExp(`\\b(${COLORS.join("|")})\\b`, "i");
const KEEP_PLURAL = new Set(["shorts", "pants", "jeans", "boots", "leggings", "socks", "glasses", "sneakers", "trousers"]);
const SIZE_LABEL: Record<string, string> = { small: "S", medium: "M", large: "L", "extra large": "XL" };

function titleCase(words: string[]): string {
  return words.map((w) => (/^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");
}

const IE_SINGULAR = new Set(["hoodie", "cookie", "beanie", "onesie", "tie", "pie", "brownie", "bootie"]);

function singular(word: string): string {
  const lower = word.toLowerCase();
  if (KEEP_PLURAL.has(lower) || lower.length < 4) return word;
  if (IE_SINGULAR.has(lower.slice(0, -1))) return word.slice(0, -1);
  if (/ies$/i.test(word)) return word.slice(0, -3) + "y";
  if (/(?:ch|sh|x)es$/i.test(word)) return word.slice(0, -2);
  if (/[^su]s$/i.test(word)) return word.slice(0, -1);
  return word;
}

/**
 * Clean product name from a comment, e.g. "2 red hoodies please, size M" -> "Red Hoodie (M)".
 * Works on the MASKED text only, so a masked name, phone, email, or address can never
 * become part of the product. Filler words are dropped; color stays in the name and size
 * becomes an attribute. Returns UNKNOWN_PRODUCT when nothing product-like remains.
 */
export function inferProduct(text: string, _containsPrivateInfo = false): string {
  let rest = takeLeadingCount(maskPii(text).masked).rest;
  let size: string | null = null;
  const sizeWord = SIZE_WORD_RE.exec(rest);
  if (sizeWord) {
    size = sizeWord[1];
    rest = rest.replace(sizeWord[0], " ");
  } else {
    const sizeMatch = SIZE_RE.exec(rest);
    // A bare S/M/L only counts when "size" or "in" introduces it, or it stands alone after a comma.
    if (sizeMatch && (/size|in\s/i.test(sizeMatch[0]) || /^(?:small|medium|large|extra large)$/i.test(sizeMatch[1]) || /,\s*(?:XXS|XS|S|M|L|XL|XXL)\s*$/i.test(rest))) {
      const raw = sizeMatch[1].toLowerCase();
      size = SIZE_LABEL[raw] ?? sizeMatch[1].toUpperCase();
      rest = rest.replace(sizeMatch[0], " ");
    }
  }
  // Clauses: masked contact tokens and punctuation end a clause; "to"/"for" start a delivery or recipient part.
  const clauses = rest
    .replace(PII_TOKEN_RE, ",")
    .split(/[,.!?;:()]|\s(?:to|for|at|asap|when|if|and then)\s/i)
    .map((clause) =>
      clause
        .replace(FILLER_RE, " ")
        .replace(/(^|\s)[+#]?\d+(?=\s|$)/g, " ")
        .replace(/[^A-Za-z0-9'&/ -]/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter((clause) => /[A-Za-z]{2,}/.test(clause));
  if (!clauses.length) return size ? `${UNKNOWN_PRODUCT} (${size})` : UNKNOWN_PRODUCT;
  const words = clauses[0].split(" ").slice(0, 4);
  const color = words.find((w) => COLOR_RE.test(w));
  const others = words.filter((w) => w !== color);
  if (others.length) others[others.length - 1] = singular(others[others.length - 1]);
  const name = titleCase([...(color ? [color.toLowerCase()] : []), ...others]);
  return size ? `${name} (${size})` : name;
}

export function lineItemFromComment(text: string, result: ClassifyResult) {
  return {
    product: inferProduct(text, result.decision.contains_private_info),
    quantity: inferQuantity(text),
    note: result.decision.contains_private_info || maskPii(text).containsPrivateInfo ? CONTACT_MASKED_NOTE : undefined,
    status: "confirmed" as const,
  };
}

/** Captured before classify so a slow or failed cloud call cannot drop the order. */
export function pendingLineFromComment(text: string) {
  const privateInfo = maskPii(text).containsPrivateInfo;
  return {
    product: inferProduct(text, privateInfo),
    quantity: inferQuantity(text),
    note: privateInfo ? CONTACT_MASKED_NOTE : undefined,
    status: "pending" as const,
  };
}
