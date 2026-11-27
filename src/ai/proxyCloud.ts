import { CLOUD_MODEL } from "../config/firebase";
import type { InferenceSourceBadge, RouterProvider } from "../types";

export const PROXY_CLASSIFY_PATH = "/api/classify";
export const PROXY_CLIENT_TIMEOUT_MS = 26_000;

export type CloudCallResult = {
  rawText: string;
  inferenceSource: InferenceSourceBadge;
  cloudModel?: string | null;
};

export type ProxyClassifyResult =
  | { ok: true; rawText: string; cloudModel: string }
  | { ok: false; reason: string };

export async function classifyViaProxy(
  prompt: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = PROXY_CLIENT_TIMEOUT_MS,
): Promise<ProxyClassifyResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(PROXY_CLASSIFY_PATH, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt }),
      signal: controller.signal,
    });
    const payload = (await response.json().catch(() => null)) as
      | { ok?: boolean; text?: string; model?: string; error?: string }
      | null;
    if (!response.ok || !payload?.ok || typeof payload.text !== "string" || typeof payload.model !== "string") {
      return { ok: false, reason: payload?.error || `proxy_${response.status}` };
    }
    return { ok: true, rawText: payload.text, cloudModel: payload.model };
  } catch (error) {
    const reason = error instanceof Error && error.name === "AbortError" ? "timeout" : "network";
    return { ok: false, reason };
  } finally {
    clearTimeout(timer);
  }
}

export function createProxyFallbackProvider(base: RouterProvider): RouterProvider {
  return {
    classifyOnDevice: (prompt) => base.classifyOnDevice(prompt),
    initializeDeviceModel: base.initializeDeviceModel
      ? (onProgress) => base.initializeDeviceModel!(onProgress)
      : undefined,
    generatePreferOnDevice: (prompt) => base.generatePreferOnDevice(prompt),
    async classifyInCloud(prompt) {
      const proxied = await classifyViaProxy(prompt);
      if (proxied.ok) {
        return {
          rawText: proxied.rawText,
          inferenceSource: "IN_CLOUD" as const,
          cloudModel: proxied.cloudModel,
        };
      }
      const fallback = await base.classifyInCloud(prompt);
      return {
        ...fallback,
        cloudModel: fallback.cloudModel ?? CLOUD_MODEL,
      };
    },
  };
}
