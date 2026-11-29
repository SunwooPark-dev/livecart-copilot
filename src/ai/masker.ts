export type PiiKind = "email" | "phone" | "address" | "name";

export type PiiMatch = {
  kind: PiiKind;
  raw: string;
  start: number;
  end: number;
};

export type MaskResult = {
  masked: string;
  containsPrivateInfo: boolean;
  matches: PiiMatch[];
  /** Distinct raw substrings that must never be sent to a cloud model. */
  secrets: string[];
};

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;

// US-style numbers, including the fictional 555 exchange. Requires a 3-3-4
// grouping, or a 7-digit local number written with a dash or dot (555-0142),
// so short quantity numbers are not treated as phone numbers.
const PHONE_RE =
  /(?:\+1[\s.-]?)?(?:(?:\(?\d{3}\)?[\s.-])\d{3}[\s.-]?\d{4}|\d{3}[-.\s]\d{4}[-.\s]\d{4}|\d{10})\b|\b\d{3}[-.]\d{4}\b/g;

const STREET_RE =
  /\b\d{1,5}\s+[A-Z][A-Za-z0-9.'-]+(?:\s+[A-Z][A-Za-z0-9.'-]+){0,3}\s+(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Way|Court|Ct|Place|Pl)\.?\b/g;

const NAME_INTRO_RE =
  /\b(?:[Mm]y name is|[Ii] am|[Ii]['’]m|[Tt]his is)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\b/g;

const FULL_NAME_RE = /\b[A-Z][a-z]{1,20}\s+[A-Z][a-z]{1,20}\b/g;

const NAME_STOP = new Set(
  [
    "Sesame Oil",
    "Ceramic Mug",
    "Wool Socks",
    "Beeswax Candle",
    "Beeswax Candles",
    "Live Cart",
    "North Pine",
    "Free Followers",
    "Thank You",
    "New York",
    "Los Angeles",
    "United States",
    "Example St",
    "Sample Ave",
    "Fictional Rd",
    // Synthetic LiveCart catalog items, so product names are not masked as people.
    "Leather Bag",
    "Wool Cardigan",
    "Vintage Coat",
    "Vintage Shirt",
    "Denim Shorts",
    "Classic Blazer",
    "Knit Polo",
  ].map((s) => s.toLowerCase()),
);

const TOKEN: Record<PiiKind, string> = {
  email: "[EMAIL]",
  phone: "[PHONE]",
  address: "[ADDRESS]",
  name: "[NAME]",
};

/**
 * Heuristic PII masker used when Nano is unavailable, and as a hard gate
 * before any cloud classify or generate call. Patterns follow PLAN_20261118
 * §2.3 (email, phone, address, plus introduced or adjacent full names).
 */
export function maskPii(text: string): MaskResult {
  const matches: PiiMatch[] = [];
  collect(text, EMAIL_RE, "email", matches);
  collect(text, PHONE_RE, "phone", matches);
  collect(text, STREET_RE, "address", matches);
  collectNamedIntros(text, matches);

  collectAdjacentNames(text, matches);

  const secrets = uniqueSecrets(matches);
  const merged = mergeOverlaps(text, matches);
  const masked = applyMasks(text, merged);
  return {
    masked,
    containsPrivateInfo: merged.length > 0,
    matches: merged,
    secrets,
  };
}

/** Returns true if `outgoing` still contains any raw secret from `original`. */
export function leaksRawSecrets(original: string, outgoing: string): boolean {
  const { secrets } = maskPii(original);
  return secrets.some((secret) => includesSecret(outgoing, secret));
}

export function assertNoRawSecrets(original: string, outgoing: string): void {
  const { secrets } = maskPii(original);
  for (const secret of secrets) {
    if (includesSecret(outgoing, secret)) {
      throw new Error("Refusing to send raw private info to the cloud");
    }
  }
}

function includesSecret(haystack: string, secret: string): boolean {
  if (secret.length < 3) return false;
  return haystack.toLowerCase().includes(secret.toLowerCase());
}

function collect(text: string, re: RegExp, kind: PiiKind, out: PiiMatch[]): void {
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    out.push({ kind, raw: m[0], start: m.index, end: m.index + m[0].length });
  }
}

function collectNamedIntros(text: string, out: PiiMatch[]): void {
  NAME_INTRO_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = NAME_INTRO_RE.exec(text))) {
    const name = m[1];
    const start = m.index + m[0].length - name.length;
    out.push({ kind: "name", raw: name, start, end: start + name.length });
  }
}

function collectAdjacentNames(text: string, out: PiiMatch[]): void {
  FULL_NAME_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = FULL_NAME_RE.exec(text))) {
    const raw = m[0];
    if (NAME_STOP.has(raw.toLowerCase())) continue;
    if (out.some((existing) => overlaps(existing, m!.index, m!.index + raw.length))) {
      continue;
    }
    const start = m.index;
    const end = start + raw.length;
    const before = text.slice(Math.max(0, start - 6), start).toLowerCase();
    const atStart = start === 0 || /^[\s,([]*$/.test(text.slice(0, start));
    const afterComma = /,$/.test(text.slice(0, start).trimEnd()) || text[end] === ",";
    const forName = /\bfor\s+$/i.test(before) || /\bfor\s+$/i.test(text.slice(Math.max(0, start - 4), start));
    const near = out.some((existing) => {
      const gap =
        existing.end <= start
          ? start - existing.end
          : existing.start - end;
      return gap >= 0 && gap <= 40;
    });
    if (near || atStart || afterComma || forName) {
      out.push({ kind: "name", raw, start, end });
    }
  }
}

function overlaps(a: { start: number; end: number }, start: number, end: number): boolean {
  return a.start < end && start < a.end;
}

function mergeOverlaps(text: string, matches: PiiMatch[]): PiiMatch[] {
  const sorted = [...matches].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: PiiMatch[] = [];
  const rank: Record<PiiKind, number> = { email: 0, phone: 1, address: 2, name: 3 };
  for (const m of sorted) {
    const last = out[out.length - 1];
    if (last && overlaps(last, m.start, m.end)) {
      last.start = Math.min(last.start, m.start);
      last.end = Math.max(last.end, m.end);
      last.raw = text.slice(last.start, last.end);
      if (rank[m.kind] < rank[last.kind]) last.kind = m.kind;
      continue;
    }
    out.push({ ...m });
  }
  return out;
}

function applyMasks(text: string, matches: PiiMatch[]): string {
  let cursor = 0;
  let result = "";
  for (const m of matches) {
    result += text.slice(cursor, m.start) + TOKEN[m.kind];
    cursor = m.end;
  }
  return result + text.slice(cursor);
}

function uniqueSecrets(matches: PiiMatch[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of matches) {
    const key = m.raw.trim();
    if (!key || seen.has(key.toLowerCase())) continue;
    seen.add(key.toLowerCase());
    out.push(key);
  }
  return out;
}
