import { ROUTER_SYSTEM_PROMPT } from "./routerAssets.js";
import { CLOUD_DECISION_SCHEMA } from "./routerAssets.js";
import type { GeminiCaller } from "./proxyCore.js";

export function createGeminiCaller(apiKey: string, fetchImpl: typeof fetch = fetch): GeminiCaller {
  return async ({ model, thinkingLevel, serviceTier, prompt, timeoutMs }) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(1, timeoutMs));
    try {
      const response = await fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: ROUTER_SYSTEM_PROMPT }] },
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: "application/json",
              responseSchema: CLOUD_DECISION_SCHEMA,
              ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
            },
            serviceTier,
          }),
          signal: controller.signal,
        },
      );
      if (!response.ok) {
        const err = new Error("upstream") as Error & { status: number };
        err.status = response.status;
        throw err;
      }
      const payload = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
      return { text };
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        const err = new Error("timeout");
        err.name = "TimeoutError";
        throw err;
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };
}
