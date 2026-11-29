export const PRIMARY_MODEL = "gemini-4-carbon";
export const PRIMARY_THINKING = "HIGH";
/** Fast, cheap proxy fallback (measured ~0.4-0.7 s from the box on 2026-11-28). */
export const LITE_MODEL = "gemini-3.5-flash-lite";
export const SERVICE_TIER = "priority" as const;
/** Carbon hard stop. Carbon HIGH took ~26.5 s in a box probe, so it usually times out and the lite tier answers. */
export const PRIMARY_TIMEOUT_MS = 7_000;
export const LITE_TIMEOUT_MS = 8_000;
export const MAX_INPUT_CHARS = 2_000;
export const PER_IP_MAX = 15;
export const PER_IP_WINDOW_MS = 60_000;
export const DAILY_CAP = 800;

export type RateStore = {
  ip: Map<string, number[]>;
  day: string;
  global: number;
};

export function createRateStore(): RateStore {
  return { ip: new Map(), day: utcDay(Date.now()), global: 0 };
}

export function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function allowOrigin(
  origin: string | null,
  referer: string | null,
  extras: string[] = [],
): string | null {
  const candidates = [origin, refererToOrigin(referer)].filter(Boolean) as string[];
  for (const value of candidates) {
    if (isAllowedOrigin(value, extras)) return value;
  }
  return null;
}

function refererToOrigin(referer: string | null): string | null {
  if (!referer) return null;
  try {
    const url = new URL(referer);
    return url.origin;
  } catch {
    return null;
  }
}

export function isAllowedOrigin(origin: string, extras: string[] = []): boolean {
  if (extras.includes(origin)) return true;
  if (origin === "https://livecart-copilot.vercel.app") return true;
  if (origin === "http://localhost:5173" || origin === "http://localhost:4173") return true;
  if (origin === "http://127.0.0.1:5173" || origin === "http://127.0.0.1:4173") return true;
  try {
    const url = new URL(origin);
    if (url.protocol !== "https:") return false;
    // This project's Vercel aliases only.
    if (/^livecart-copilot([.-].*)?\.vercel\.app$/.test(url.hostname)) return true;
    return false;
  } catch {
    return false;
  }
}

export function takeRateLimit(ip: string, now: number, store: RateStore): "ok" | "ip" | "daily" {
  const day = utcDay(now);
  if (store.day !== day) {
    store.day = day;
    store.global = 0;
    store.ip.clear();
  }
  if (store.global >= DAILY_CAP) return "daily";
  const windowStart = now - PER_IP_WINDOW_MS;
  const stamps = (store.ip.get(ip) ?? []).filter((ts) => ts > windowStart);
  if (stamps.length >= PER_IP_MAX) {
    store.ip.set(ip, stamps);
    return "ip";
  }
  stamps.push(now);
  store.ip.set(ip, stamps);
  store.global += 1;
  return "ok";
}

export function readPrompt(body: unknown): string | null {
  if (typeof body !== "object" || body === null) return null;
  const prompt = (body as { prompt?: unknown }).prompt;
  if (typeof prompt !== "string") return null;
  const trimmed = prompt.trim();
  return trimmed ? trimmed : null;
}

export type GeminiCaller = (args: {
  model: string;
  /** Omitted for models that do not need a thinking budget (flash-lite). */
  thinkingLevel?: string;
  serviceTier: "priority";
  prompt: string;
  timeoutMs: number;
}) => Promise<{ text: string }>;

export type ProxyTier = "primary" | "lite";
export type ProxyRoute = "proxy-carbon" | "proxy-flash-lite";

export type CascadeOk = { ok: true; text: string; model: string; route: ProxyRoute; ms: number };
export type CascadeErr = { ok: false; error: "timeout" | "upstream"; status: number; route: ProxyRoute; ms: number };
export type CascadeResult = CascadeOk | CascadeErr;

export function readTier(body: unknown): ProxyTier {
  if (typeof body !== "object" || body === null) return "primary";
  return (body as { tier?: unknown }).tier === "lite" ? "lite" : "primary";
}

/**
 * One model per request. The browser drives the fallback:
 * tier "primary" = Carbon with a hard 7 s server timeout (client aborts at 8 s),
 * tier "lite" = flash-lite with an 8 s server timeout (client aborts at 9 s).
 * Both stay far below the 30 s Vercel maxDuration, so the function never 504s.
 */
export async function runClassifyCascade(opts: {
  prompt: string;
  tier?: ProxyTier;
  now?: () => number;
  callModel: GeminiCaller;
}): Promise<CascadeResult> {
  const now = opts.now ?? Date.now;
  const started = now();
  const tier = opts.tier ?? "primary";
  const plan =
    tier === "lite"
      ? { model: LITE_MODEL, thinkingLevel: undefined, timeoutMs: LITE_TIMEOUT_MS, route: "proxy-flash-lite" as const }
      : { model: PRIMARY_MODEL, thinkingLevel: PRIMARY_THINKING, timeoutMs: PRIMARY_TIMEOUT_MS, route: "proxy-carbon" as const };
  const result = await callOne(opts.callModel, {
    model: plan.model,
    thinkingLevel: plan.thinkingLevel,
    prompt: opts.prompt,
    timeoutMs: plan.timeoutMs,
  });
  const ms = Math.max(0, now() - started);
  if (result.ok) return { ok: true, text: result.text, model: plan.model, route: plan.route, ms };
  return result.error === "timeout"
    ? { ok: false, error: "timeout", status: 504, route: plan.route, ms }
    : { ok: false, error: "upstream", status: result.status ?? 502, route: plan.route, ms };
}

async function callOne(
  callModel: GeminiCaller,
  args: { model: string; thinkingLevel?: string; prompt: string; timeoutMs: number },
): Promise<{ ok: true; text: string } | { ok: false; error: "timeout" | "upstream"; status?: number }> {
  if (args.timeoutMs < 250) return { ok: false, error: "timeout" };
  try {
    const result = await callModel({ ...args, serviceTier: SERVICE_TIER });
    if (!result.text?.trim()) return { ok: false, error: "upstream", status: 502 };
    return { ok: true, text: result.text };
  } catch (error) {
    const status = typeof error === "object" && error && "status" in error ? Number((error as { status: number }).status) : undefined;
    const name = error instanceof Error ? error.name : "";
    if (name === "TimeoutError" || status === 504) return { ok: false, error: "timeout", status: 504 };
    return { ok: false, error: "upstream", status: Number.isFinite(status) ? status : 502 };
  }
}

/** Strip any accidental secret-like values from an error string before responding. */
export function publicError(message: string): string {
  return message
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, "[redacted]")
    .replace(/key[=:][^\s&]+/gi, "key=[redacted]");
}
