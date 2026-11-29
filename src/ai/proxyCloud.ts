import { CLOUD_MODEL } from "../config/firebase";
import type { ClassifyRoute, ProviderCallResult, RouterProvider } from "../types";
import { withTimeout } from "./cloudGuard";
import { heuristicDecision } from "./demoProvider";

export const PROXY_CLASSIFY_PATH = "/api/classify";
/** Client abort for the Carbon tier (server stops Carbon at 7 s). */
export const PROXY_PRIMARY_TIMEOUT_MS = 8_000;
/** Client abort for the flash-lite tier (server stops it at 8 s). */
export const PROXY_LITE_TIMEOUT_MS = 9_000;
/** Hard stop for the Firebase AI Logic fallback (App Check / quota errors usually fail fast). */
export const FIREBASE_FALLBACK_TIMEOUT_MS = 9_000;
/** After a tier fails, skip it for this long so the live feed stays fast. */
export const TIER_SKIP_MS = 60_000;
/** Back-compat name used by older docs/tests. */
export const PROXY_CLIENT_TIMEOUT_MS = PROXY_PRIMARY_TIMEOUT_MS;
export const LOCAL_RULES_MODEL = "local rules (no model)";

export type CloudCallResult = ProviderCallResult;

export type ProxyClassifyResult =
  | { ok: true; rawText: string; cloudModel: string; route: ClassifyRoute }
  | { ok: false; reason: string };

export async function classifyViaProxy(
  prompt: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = PROXY_PRIMARY_TIMEOUT_MS,
  tier: "primary" | "lite" = "primary",
): Promise<ProxyClassifyResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(PROXY_CLASSIFY_PATH, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt, tier }),
      signal: controller.signal,
    });
    const payload = (await response.json().catch(() => null)) as
      | { ok?: boolean; text?: string; model?: string; error?: string; route?: string }
      | null;
    if (!response.ok || !payload?.ok || typeof payload.text !== "string" || typeof payload.model !== "string") {
      return { ok: false, reason: payload?.error || `proxy_${response.status}` };
    }
    const route: ClassifyRoute = tier === "lite" ? "proxy-flash-lite" : "proxy-carbon";
    return { ok: true, rawText: payload.text, cloudModel: payload.model, route };
  } catch (error) {
    const reason = error instanceof Error && error.name === "AbortError" ? "timeout" : "network";
    return { ok: false, reason };
  } finally {
    clearTimeout(timer);
  }
}

export type FallbackChainOptions = {
  fetchImpl?: typeof fetch;
  now?: () => number;
  log?: (message: string) => void;
  primaryTimeoutMs?: number;
  liteTimeoutMs?: number;
  firebaseTimeoutMs?: number;
};

/**
 * Masked-cloud classify chain. The router has already masked PII before any
 * of these run.
 *   1. /api/classify tier=primary (Carbon), client abort 8 s
 *   2. /api/classify tier=lite (gemini-3.5-flash-lite), client abort 9 s
 *   3. Firebase AI Logic ONLY_IN_CLOUD flash-lite (needs App Check), 9 s
 *   4. Local rules in the browser, labeled as such. Always answers, so a
 *      comment is never stuck after the hackathon key is deleted.
 * A tier that fails is skipped for 60 s so one slow model does not add
 * seconds to every comment.
 */
export function createProxyFallbackProvider(base: RouterProvider, options: FallbackChainOptions = {}): RouterProvider {
  const now = options.now ?? (() => Date.now());
  const log = options.log ?? ((message: string) => console.info(message));
  const skipUntil: Record<string, number> = {};
  /** Only one Carbon probe at a time; parallel comments go straight to flash-lite. */
  let primaryBusy = false;
  const skipping = (tier: string) => (skipUntil[tier] ?? 0) > now();
  const markFailed = (tier: string) => {
    skipUntil[tier] = now() + TIER_SKIP_MS;
  };

  return {
    classifyOnDevice: (prompt) => base.classifyOnDevice(prompt),
    initializeDeviceModel: base.initializeDeviceModel
      ? (onProgress) => base.initializeDeviceModel!(onProgress)
      : undefined,
    generatePreferOnDevice: (prompt) => base.generatePreferOnDevice(prompt),
    async classifyInCloud(prompt) {
      const fetchImpl = options.fetchImpl ?? fetch;
      const reasons: string[] = [];

      if (!skipping("primary") && !primaryBusy) {
        primaryBusy = true;
        const primary = await classifyViaProxy(prompt, fetchImpl, options.primaryTimeoutMs ?? PROXY_PRIMARY_TIMEOUT_MS, "primary").finally(() => {
          primaryBusy = false;
        });
        if (primary.ok) {
          log(`[LiveCart route] proxy-carbon model=${primary.cloudModel}`);
          return { rawText: primary.rawText, inferenceSource: "IN_CLOUD", cloudModel: primary.cloudModel, route: "proxy-carbon" };
        }
        markFailed("primary");
        reasons.push(`carbon ${primary.reason}`);
      } else {
        reasons.push(primaryBusy ? "carbon busy with another comment" : "carbon skipped (failed <60s ago)");
      }

      if (!skipping("lite")) {
        const lite = await classifyViaProxy(prompt, fetchImpl, options.liteTimeoutMs ?? PROXY_LITE_TIMEOUT_MS, "lite");
        if (lite.ok) {
          log(`[LiveCart route] proxy-flash-lite model=${lite.cloudModel} after: ${reasons.join("; ")}`);
          return {
            rawText: lite.rawText,
            inferenceSource: "IN_CLOUD",
            cloudModel: lite.cloudModel,
            route: "proxy-flash-lite",
            detail: reasons.join("; "),
          };
        }
        markFailed("lite");
        reasons.push(`flash-lite proxy ${lite.reason}`);
      } else {
        reasons.push("flash-lite proxy skipped");
      }

      if (!skipping("firebase")) {
        try {
          const fallback = await withTimeout(base.classifyInCloud(prompt), options.firebaseTimeoutMs ?? FIREBASE_FALLBACK_TIMEOUT_MS);
          if (fallback.inferenceSource !== "NONE") {
            log(`[LiveCart route] firebase-flash-lite after: ${reasons.join("; ")}`);
            return {
              ...fallback,
              cloudModel: fallback.cloudModel ?? CLOUD_MODEL,
              route: "firebase-flash-lite",
              detail: reasons.join("; "),
            };
          }
          reasons.push("firebase breaker open");
        } catch (error) {
          markFailed("firebase");
          reasons.push(`firebase ${shortError(error)}`);
        }
      } else {
        reasons.push("firebase skipped");
      }

      log(`[LiveCart route] local-rules after: ${reasons.join("; ")}`);
      return localRulesResult(prompt, reasons.join("; "));
    },
  };
}

export function localRulesResult(prompt: string, detail: string): ProviderCallResult {
  return {
    rawText: JSON.stringify(heuristicDecision(prompt)),
    inferenceSource: "NONE",
    cloudModel: null,
    route: "local-rules",
    detail,
  };
}

function shortError(error: unknown): string {
  const raw = error instanceof Error ? `${error.name === "TimeoutError" ? "timeout" : ""} ${error.message}` : String(error);
  const appCheck = /app[- ]?check|appcheck/i.test(raw) ? "App Check rejected" : "";
  const status = raw.match(/\b(4\d\d|5\d\d)\b/)?.[1];
  const text = appCheck || (status ? `HTTP ${status}` : raw.trim());
  return text.replace(/AIza[0-9A-Za-z_-]{10,}/g, "[redacted]").slice(0, 80);
}
