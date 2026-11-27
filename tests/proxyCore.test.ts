import { describe, expect, it } from "vitest";
import { handleClassify } from "../api/lib/handleClassify";
import {
  DAILY_CAP,
  PER_IP_MAX,
  PRIMARY_MODEL,
  MIDDLE_MODEL,
  createRateStore,
  runClassifyCascade,
} from "../api/lib/proxyCore";

const text = JSON.stringify({
  intent: "order",
  is_easy: true,
  contains_private_info: false,
  route: "local",
  risk: "low",
});

describe("classify proxy core", () => {
  it("returns Carbon when the primary model succeeds", async () => {
    const result = await runClassifyCascade({
      prompt: "Comment:\n2 bottles please",
      callModel: async ({ model }) => {
        if (model !== PRIMARY_MODEL) throw new Error("should not call middle model");
        return { text };
      },
    });
    expect(result).toEqual({ ok: true, text, model: PRIMARY_MODEL });
  });

  it("uses Neon when Carbon fails quickly and time remains", async () => {
    const result = await runClassifyCascade({
      prompt: "Comment:\nok",
      budgetMs: 25_000,
      now: () => 0,
      callModel: async ({ model }) => {
        if (model === PRIMARY_MODEL) {
          const err = new Error("upstream") as Error & { status: number };
          err.status = 429;
          throw err;
        }
        return { text };
      },
    });
    expect(result).toEqual({ ok: true, text, model: MIDDLE_MODEL });
  });

  it("does not start Neon when the remaining budget is too small", async () => {
    let now = 0;
    const result = await runClassifyCascade({
      prompt: "Comment:\nok",
      budgetMs: 25_000,
      now: () => now,
      callModel: async ({ model }) => {
        if (model !== PRIMARY_MODEL) throw new Error("neon should not run");
        now = 20_000;
        const err = new Error("timeout");
        err.name = "TimeoutError";
        throw err;
      },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("timeout");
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
    expect(result.body).toEqual({ ok: true, text, model: PRIMARY_MODEL });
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
