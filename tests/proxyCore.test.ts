import { describe, expect, it } from "vitest";
import { handleClassify } from "../api/lib/handleClassify";
import {
  DAILY_CAP,
  PER_IP_MAX,
  LITE_MODEL,
  LITE_TIMEOUT_MS,
  PRIMARY_MODEL,
  PRIMARY_TIMEOUT_MS,
  createRateStore,
  readTier,
  runClassifyCascade,
} from "../api/lib/proxyCore";

const text = JSON.stringify({
  intent: "order",
  is_easy: true,
  contains_private_info: false,
  route: "local",
  risk: "low",
});

describe("classify proxy core (per-tier, no 504)", () => {
  it("primary tier calls Carbon only, with a 7 s server timeout", async () => {
    const calls: Array<{ model: string; timeoutMs: number; thinkingLevel?: string }> = [];
    const result = await runClassifyCascade({
      prompt: "Comment:\n2 bottles please",
      callModel: async ({ model, timeoutMs, thinkingLevel }) => {
        calls.push({ model, timeoutMs, thinkingLevel });
        return { text };
      },
    });
    expect(calls).toEqual([{ model: PRIMARY_MODEL, timeoutMs: PRIMARY_TIMEOUT_MS, thinkingLevel: "HIGH" }]);
    expect(result).toMatchObject({ ok: true, text, model: PRIMARY_MODEL, route: "proxy-carbon" });
  });

  it("lite tier calls flash-lite with an 8 s timeout and no thinking config", async () => {
    const calls: Array<{ model: string; timeoutMs: number; thinkingLevel?: string }> = [];
    const result = await runClassifyCascade({
      prompt: "Comment:\nok",
      tier: "lite",
      callModel: async ({ model, timeoutMs, thinkingLevel }) => {
        calls.push({ model, timeoutMs, thinkingLevel });
        return { text };
      },
    });
    expect(calls).toEqual([{ model: LITE_MODEL, timeoutMs: LITE_TIMEOUT_MS, thinkingLevel: undefined }]);
    expect(result).toMatchObject({ ok: true, model: LITE_MODEL, route: "proxy-flash-lite" });
  });

  it("maps a Carbon timeout to a fast 504 with the route, not a 25 s hang", async () => {
    const result = await runClassifyCascade({
      prompt: "Comment:\nok",
      callModel: async () => {
        const err = new Error("timeout");
        err.name = "TimeoutError";
        throw err;
      },
    });
    expect(result).toMatchObject({ ok: false, error: "timeout", status: 504, route: "proxy-carbon" });
  });

  it("keeps every server timeout below the Vercel maxDuration", () => {
    expect(PRIMARY_TIMEOUT_MS).toBeLessThan(30_000);
    expect(LITE_TIMEOUT_MS).toBeLessThan(30_000);
    expect(PRIMARY_TIMEOUT_MS + LITE_TIMEOUT_MS).toBeLessThan(30_000);
  });

  it("reads tier from the body and defaults to primary", () => {
    expect(readTier({ prompt: "x", tier: "lite" })).toBe("lite");
    expect(readTier({ prompt: "x" })).toBe("primary");
    expect(readTier({ prompt: "x", tier: "neon" })).toBe("primary");
  });
});

describe("handleClassify protections", () => {
  const key = "test-key";

  it("rejects a missing origin and does not call the model", async () => {
    let called = 0;
    const result = await handleClassify({
      method: "POST",
      origin: "https://evil.example",
      referer: null,
      ip: "1.1.1.1",
      body: { prompt: "Comment:\nhi" },
      apiKey: key,
      store: createRateStore(),
      callModel: async () => {
        called += 1;
        return { text };
      },
    });
    expect(result.status).toBe(403);
    expect(called).toBe(0);
  });

  it("returns 503 so the client can fall back when the key is missing", async () => {
    const result = await handleClassify({
      method: "POST",
      origin: "https://livecart-copilot.vercel.app",
      referer: null,
      ip: "1.1.1.1",
      body: { prompt: "Comment:\nhi" },
      apiKey: undefined,
      store: createRateStore(),
      callModel: async () => ({ text }),
    });
    expect(result.status).toBe(503);
    expect(result.body.fallback).toBe(true);
    expect(JSON.stringify(result.body)).not.toMatch(/GEMINI_API_KEY|AIza/);
  });

  it("returns 200 with the model name for an allowed origin", async () => {
    const result = await handleClassify({
      method: "POST",
      origin: "https://livecart-copilot.vercel.app",
      referer: null,
      ip: "2.2.2.2",
      body: { prompt: "Comment:\n2 bottles of the sesame oil please!" },
      apiKey: key,
      store: createRateStore(),
      callModel: async () => ({ text }),
    });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ ok: true, text, model: PRIMARY_MODEL, route: "proxy-carbon" });
  });

  it("enforces max input length and the per-IP cap", async () => {
    const store = createRateStore();
    const tooLong = await handleClassify({
      method: "POST",
      origin: "https://livecart-copilot.vercel.app",
      referer: null,
      ip: "3.3.3.3",
      body: { prompt: "x".repeat(2001) },
      apiKey: key,
      store,
      callModel: async () => ({ text }),
    });
    expect(tooLong.status).toBe(413);

    let last = 200;
    for (let i = 0; i < PER_IP_MAX + 1; i += 1) {
      last = (
        await handleClassify({
          method: "POST",
          origin: "https://livecart-copilot.vercel.app",
          referer: null,
          ip: "4.4.4.4",
          body: { prompt: "Comment:\nok" },
          apiKey: key,
          store,
          now: 1_000,
          callModel: async () => ({ text }),
        })
      ).status;
    }
    expect(last).toBe(429);
    expect(DAILY_CAP).toBeGreaterThan(PER_IP_MAX);
  });
});
