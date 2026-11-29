import { describe, expect, it, vi } from "vitest";
import {
  PROXY_LITE_TIMEOUT_MS,
  PROXY_PRIMARY_TIMEOUT_MS,
  TIER_SKIP_MS,
  createProxyFallbackProvider,
} from "../src/ai/proxyCloud";
import { classifyComment } from "../src/ai/router";
import { SaleSession } from "../src/ai/saleSession";
import { CLOUD_MODEL } from "../src/config/firebase";
import type { RouterProvider } from "../src/types";

const decision = { intent: "order", is_easy: true, contains_private_info: false, route: "local", risk: "low" };
const ok = (model: string) =>
  new Response(JSON.stringify({ ok: true, text: JSON.stringify(decision), model }), { status: 200 });

function base(overrides: Partial<RouterProvider> = {}): RouterProvider {
  return {
    async classifyOnDevice() {
      throw new Error("no nano");
    },
    async classifyInCloud() {
      return { rawText: JSON.stringify(decision), inferenceSource: "IN_CLOUD", cloudModel: CLOUD_MODEL };
    },
    async generatePreferOnDevice() {
      throw new Error("unused");
    },
    ...overrides,
  };
}

/** fetch that never answers until aborted (like the 25 s Carbon hang). */
function hangingUntilAbort(_url: string, init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => {
      const err = new Error("aborted");
      err.name = "AbortError";
      reject(err);
    });
  });
}

function bodyTier(init?: RequestInit): string {
  return JSON.parse(String(init?.body ?? "{}")).tier;
}

describe("client timeout + fallback routing", () => {
  it("uses 8 s / 9 s client aborts, below the old 25 s proxy hang", () => {
    expect(PROXY_PRIMARY_TIMEOUT_MS).toBe(8_000);
    expect(PROXY_LITE_TIMEOUT_MS).toBe(9_000);
  });

  it("aborts a hanging Carbon call and answers from the flash-lite proxy tier", async () => {
    const tiers: string[] = [];
    const logs: string[] = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      tiers.push(bodyTier(init));
      if (bodyTier(init) === "primary") return hangingUntilAbort(url, init);
      return ok("gemini-3.5-flash-lite");
    }) as unknown as typeof fetch;
    const provider = createProxyFallbackProvider(base(), { fetchImpl, primaryTimeoutMs: 20, log: (m) => logs.push(m) });
    const result = await provider.classifyInCloud("Comment:\n2 x Jacket please");
    expect(tiers).toEqual(["primary", "lite"]);
    expect(result.route).toBe("proxy-flash-lite");
    expect(result.cloudModel).toBe("gemini-3.5-flash-lite");
    expect(result.inferenceSource).toBe("IN_CLOUD");
    expect(result.detail).toContain("carbon timeout");
    expect(logs.at(-1)).toMatch(/proxy-flash-lite/);
  });

  it("skips Carbon for 60 s after it fails, so later comments are fast", async () => {
    let clock = 0;
    const tiers: string[] = [];
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      tiers.push(bodyTier(init));
      return bodyTier(init) === "primary"
        ? new Response(JSON.stringify({ ok: false, error: "timeout" }), { status: 504 })
        : ok("gemini-3.5-flash-lite");
    }) as unknown as typeof fetch;
    const provider = createProxyFallbackProvider(base(), { fetchImpl, now: () => clock, log: () => {} });
    await provider.classifyInCloud("Comment:\na");
    await provider.classifyInCloud("Comment:\nb");
    expect(tiers).toEqual(["primary", "lite", "lite"]);
    clock = TIER_SKIP_MS + 1;
    await provider.classifyInCloud("Comment:\nc");
    expect(tiers.slice(3)).toEqual(["primary", "lite"]);
  });

  it("returns the Carbon route when Carbon answers in time", async () => {
    const fetchImpl = vi.fn(async () => ok("gemini-4-carbon")) as unknown as typeof fetch;
    const provider = createProxyFallbackProvider(base(), { fetchImpl, log: () => {} });
    const result = await provider.classifyInCloud("Comment:\nok");
    expect(result.route).toBe("proxy-carbon");
    expect(result.cloudModel).toBe("gemini-4-carbon");
  });

  it("falls to Firebase flash-lite when both proxy tiers fail", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: false, error: "unavailable" }), { status: 503 })) as unknown as typeof fetch;
    const provider = createProxyFallbackProvider(base(), { fetchImpl, log: () => {} });
    const result = await provider.classifyInCloud("Comment:\nok");
    expect(result.route).toBe("firebase-flash-lite");
    expect(result.cloudModel).toBe(CLOUD_MODEL);
  });

  it("App Check 403 on Firebase -> labeled local rules, never held (post-11/30 no-key path)", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: false, error: "unavailable" }), { status: 503 })) as unknown as typeof fetch;
    const provider = createProxyFallbackProvider(
      base({
        async classifyInCloud() {
          throw new Error("AppCheck: Fetch server returned an HTTP error status. HTTP status: 403 (appCheck/fetch-status-error)");
        },
      }),
      { fetchImpl, log: () => {} },
    );
    const session = new SaleSession({
      classify: (text) => classifyComment(text, { provider, nanoAvailability: "unavailable" }),
    });
    session.enqueue("Is the Jacket wool?");
    session.enqueue("Jane Doe, 555-123-4567, send 1 Leather Bag to 12 Example St");
    await session.drain();
    expect(session.held).toHaveLength(0);
    expect(session.feed).toHaveLength(2);
    for (const entry of session.feed) {
      expect(entry.result.inferenceSource).toBe("NONE");
      expect(entry.result.route).toBe("local-rules");
      expect(entry.result.notice).toMatch(/Local rules/);
      expect(entry.result.notice).toMatch(/App Check rejected/);
    }
    expect(session.questionCount).toBe(1);
  });

  it("a hanging Firebase call is cut off and local rules answer", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 404 })) as unknown as typeof fetch;
    const provider = createProxyFallbackProvider(
      base({ classifyInCloud: () => new Promise(() => {}) }),
      { fetchImpl, firebaseTimeoutMs: 20, log: () => {} },
    );
    const result = await provider.classifyInCloud("Comment:\nI'll take the Vintage Coat");
    expect(result.route).toBe("local-rules");
    expect(result.inferenceSource).toBe("NONE");
    expect(result.cloudModel).toBeNull();
  });

  it("sends only masked text on every tier", async () => {
    const bodies: string[] = [];
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      bodies.push(String(init?.body));
      return new Response("{}", { status: 504 });
    }) as unknown as typeof fetch;
    const firebaseSeen: string[] = [];
    const provider = createProxyFallbackProvider(
      base({
        async classifyInCloud(prompt) {
          firebaseSeen.push(prompt);
          throw new Error("403");
        },
      }),
      { fetchImpl, log: () => {} },
    );
    await classifyComment("Jane Doe, 555-123-4567, send 3 to 12 Example St", { provider, nanoAvailability: "unavailable" });
    for (const seen of [...bodies, ...firebaseSeen]) {
      expect(seen).not.toContain("555-123-4567");
      expect(seen).not.toContain("Jane Doe");
    }
    expect(bodies.length).toBe(2);
  });
});

describe("session latency + route", () => {
  it("records latency and route on each feed entry and clears in-flight rows", async () => {
    let t = 0;
    const session = new SaleSession({
      now: () => t,
      classify: async () => {
        t += 640;
        return classifyComment("2 x Jacket please!", {
          provider: createProxyFallbackProvider(base(), {
            fetchImpl: (async () => ok("gemini-3.5-flash-lite")) as unknown as typeof fetch,
            log: () => {},
          }),
          nanoAvailability: "unavailable",
        });
      },
    });
    session.enqueue("2 x Jacket please!");
    expect(session.inFlight).toHaveLength(1);
    await session.drain();
    expect(session.inFlight).toHaveLength(0);
    expect(session.feed[0].latencyMs).toBe(640);
    expect(session.feed[0].result.route).toBe("proxy-carbon");
  });

  it("Nano path is labeled on-device-nano", async () => {
    const result = await classifyComment("Is this wool?", {
      provider: base({
        async classifyOnDevice() {
          return { rawText: JSON.stringify({ ...decision, intent: "question" }), inferenceSource: "ON_DEVICE" };
        },
      }),
      nanoAvailability: "available",
    });
    expect(result.route).toBe("on-device-nano");
    expect(result.inferenceSource).toBe("ON_DEVICE");
  });
});
