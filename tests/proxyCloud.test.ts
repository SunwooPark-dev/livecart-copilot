import { afterEach, describe, expect, it, vi } from "vitest";
import { classifyComment } from "../src/ai/router";
import { classifyViaProxy, createProxyFallbackProvider } from "../src/ai/proxyCloud";
import { CLOUD_MODEL } from "../src/config/firebase";
import type { RouterProvider } from "../src/types";

const decision = {
  intent: "order" as const,
  is_easy: true,
  contains_private_info: false,
  route: "local" as const,
  risk: "low" as const,
};

function provider(overrides: Partial<RouterProvider> = {}): RouterProvider {
  return {
    async classifyOnDevice() {
      throw new Error("on-device should not run in these tests");
    },
    async classifyInCloud() {
      return { rawText: JSON.stringify(decision), inferenceSource: "IN_CLOUD", cloudModel: CLOUD_MODEL };
    },
    async generatePreferOnDevice() {
      throw new Error("not used");
    },
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("proxy classify client", () => {
  it("falls back to flash-lite when the proxy returns 429", async () => {
    let fallbackCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ ok: false, error: "rate_limited", fallback: true }), { status: 429 })),
    );
    const wrapped = createProxyFallbackProvider(
      provider({
        async classifyInCloud() {
          fallbackCalls += 1;
          return { rawText: JSON.stringify(decision), inferenceSource: "IN_CLOUD", cloudModel: CLOUD_MODEL };
        },
      }),
    );
    const result = await wrapped.classifyInCloud("Comment:\n2 bottles of the sesame oil please!");
    expect(fallbackCalls).toBe(1);
    expect(result.cloudModel).toBe(CLOUD_MODEL);
  });

  it("falls back when the proxy times out or is unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("network");
    }));
    const wrapped = createProxyFallbackProvider(provider());
    const result = await wrapped.classifyInCloud("Comment:\nok");
    expect(result.cloudModel).toBe(CLOUD_MODEL);
  });

  it("uses the proxy model name on success and does not call the fallback", async () => {
    let fallbackCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ ok: true, text: JSON.stringify(decision), model: "gemini-4-carbon" }), { status: 200 }),
      ),
    );
    const wrapped = createProxyFallbackProvider(
      provider({
        async classifyInCloud() {
          fallbackCalls += 1;
          return { rawText: JSON.stringify(decision), inferenceSource: "IN_CLOUD", cloudModel: CLOUD_MODEL };
        },
      }),
    );
    const result = await wrapped.classifyInCloud("Comment:\n2 bottles please");
    expect(fallbackCalls).toBe(0);
    expect(result.cloudModel).toBe("gemini-4-carbon");
    expect(result.inferenceSource).toBe("IN_CLOUD");
  });
});

describe("masking before the proxy", () => {
  it("sends only masked text and never the raw phone or name", async () => {
    const bodies: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        bodies.push(String(init?.body ?? ""));
        return new Response(JSON.stringify({ ok: true, text: JSON.stringify(decision), model: "gemini-4-carbon" }), {
          status: 200,
        });
      }),
    );
    const original = "Jane Doe, 555-123-4567, send 3 to 12 Example St";
    const result = await classifyComment(original, {
      provider: createProxyFallbackProvider(provider()),
      nanoAvailability: "unavailable",
    });
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).not.toContain("Jane Doe");
    expect(bodies[0]).not.toContain("555-123-4567");
    expect(bodies[0]).not.toContain("12 Example St");
    expect(result.cloudPrompt).not.toContain("Jane Doe");
    expect(result.maskedText).toContain("[PHONE]");
    expect(result.cloudModel).toBe("gemini-4-carbon");
  });
});

describe("classifyViaProxy", () => {
  it("treats a 401 as a fallback trigger", async () => {
    const result = await classifyViaProxy("Comment:\nok", async () =>
      new Response(JSON.stringify({ ok: false, error: "unavailable", fallback: true }), { status: 401 }),
    );
    expect(result.ok).toBe(false);
  });
});
