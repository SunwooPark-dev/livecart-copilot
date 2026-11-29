import {
  MAX_INPUT_CHARS,
  allowOrigin,
  publicError,
  readPrompt,
  readTier,
  runClassifyCascade,
  takeRateLimit,
  type GeminiCaller,
  type RateStore,
} from "./proxyCore.js";

export type ClassifyRequest = {
  method: string;
  origin: string | null;
  referer: string | null;
  ip: string;
  body: unknown;
  apiKey: string | undefined;
  extras?: string[];
  now?: number;
  store: RateStore;
  callModel: GeminiCaller;
  log?: (entry: Record<string, unknown>) => void;
};

export type ClassifyResponse = {
  status: number;
  body: Record<string, unknown>;
  allowOrigin: string | null;
};

export function corsHeaders(allow: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "cache-control": "no-store",
  };
  if (allow) headers["access-control-allow-origin"] = allow;
  return headers;
}

export async function handleClassify(req: ClassifyRequest): Promise<ClassifyResponse> {
  const allow = allowOrigin(req.origin, req.referer, req.extras ?? []);
  if (req.method === "OPTIONS") {
    return { status: allow ? 204 : 403, body: {}, allowOrigin: allow };
  }
  if (req.method !== "POST") {
    return { status: 405, body: { ok: false, error: "method_not_allowed", fallback: true }, allowOrigin: allow };
  }
  if (!allow) {
    return { status: 403, body: { ok: false, error: "forbidden", fallback: true }, allowOrigin: null };
  }
  if (!req.apiKey) {
    return { status: 503, body: { ok: false, error: "unavailable", fallback: true }, allowOrigin: allow };
  }
  const prompt = readPrompt(req.body);
  if (!prompt) {
    return { status: 400, body: { ok: false, error: "bad_request", fallback: true }, allowOrigin: allow };
  }
  if (prompt.length > MAX_INPUT_CHARS) {
    return { status: 413, body: { ok: false, error: "too_large", fallback: true }, allowOrigin: allow };
  }
  const limited = takeRateLimit(req.ip || "unknown", req.now ?? Date.now(), req.store);
  if (limited !== "ok") {
    return { status: 429, body: { ok: false, error: "rate_limited", fallback: true }, allowOrigin: allow };
  }
  try {
    const tier = readTier(req.body);
    const result = await runClassifyCascade({ prompt, tier, callModel: req.callModel, now: req.now === undefined ? undefined : () => req.now! });
    // Route log for Vercel runtime logs. Never logs the prompt or the key.
    req.log?.({ route: result.route, tier, ok: result.ok, status: result.ok ? 200 : result.status, ms: result.ms });
    if (!result.ok) {
      return {
        status: result.status,
        body: { ok: false, error: result.error, fallback: true, route: result.route },
        allowOrigin: allow,
      };
    }
    return {
      status: 200,
      body: { ok: true, text: result.text, model: result.model, route: result.route, ms: result.ms },
      allowOrigin: allow,
    };
  } catch (error) {
    const message = publicError(error instanceof Error ? error.message : "upstream");
    return { status: 502, body: { ok: false, error: "upstream", fallback: true, detail: message }, allowOrigin: allow };
  }
}
