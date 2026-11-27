import { afterEach, describe, expect, it, vi } from "vitest";
import { wrapRouterProvider } from "../src/ai/cloudGuard";
import { classifyComment } from "../src/ai/router";
import { SaleSession, isOrderish } from "../src/ai/saleSession";
import type { ClassifyResult, Decision, RouterProvider } from "../src/types";

const orderDecision: Decision = {
  intent: "order",
  is_easy: true,
  contains_private_info: false,
  route: "local",
  risk: "low",
};

const questionDecision: Decision = {
  intent: "question",
  is_easy: true,
  contains_private_info: false,
  route: "local",
  risk: "low",
};

function okPayload(decision: Decision = orderDecision) {
  return { rawText: JSON.stringify(decision), inferenceSource: "IN_CLOUD" as const };
}

function baseProvider(cloud: RouterProvider["classifyInCloud"]): RouterProvider {
  return {
    async classifyOnDevice() {
      throw new Error("on-device unused");
    },
    classifyInCloud: cloud,
    async generatePreferOnDevice() {
      return { rawText: "sheet", inferenceSource: "IN_CLOUD" };
    },
  };
}

function classified(decision: Decision, source: ClassifyResult["inferenceSource"] = "IN_CLOUD"): ClassifyResult {
  return {
    decision: {
      ...decision,
      overrideApplied: false,
      overrideReason: null,
    },
    inferenceSource: source,
    usedFallback: true,
    cloudPrompt: null,
    maskedText: "",
    parseFailed: false,
    notice: null,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("orders survive cloud failure", () => {
  it("keeps every orderish comment when classify throws 429, timeout, and 5xx", async () => {
    const errors = [
      Object.assign(new Error("429 rate limit"), { status: 429 }),
      Object.assign(new Error("TIMEOUT after 8000ms"), { status: 408 }),
      Object.assign(new Error("503 unavailable"), { status: 503 }),
    ];
    const texts = ["2 bottles please", "3 packs please", "4 jars please"];
    let i = 0;
    const session = new SaleSession({
      classify: async () => {
        throw errors[i++];
      },
    });
    for (const text of texts) session.enqueue(text);
    await session.drain();
    expect(session.orders.map((order) => order.status)).toEqual(["pending", "pending", "pending"]);
    expect(session.held.map((held) => held.text)).toEqual(texts);
    expect(session.orders).toHaveLength(3);
  });

  it("upgrades a pending row on success and adds a non-orderish comment that classifies as order", async () => {
    const session = new SaleSession({
      classify: async (text) => classified(text.startsWith("hello") ? orderDecision : orderDecision),
    });
    session.enqueue("2 bottles please");
    session.enqueue("hello friend");
    expect(isOrderish("hello friend")).toBe(false);
    expect(session.orders).toHaveLength(1);
    expect(session.orders[0].status).toBe("pending");
    await session.drain();
    expect(session.orders.map((order) => order.status)).toEqual(["confirmed", "confirmed"]);
  });

  it("removes the pending placeholder when classify says the comment is not an order", async () => {
    const session = new SaleSession({
      classify: async () => classified(questionDecision),
    });
    session.enqueue("2 bottles please");
    await session.drain();
    expect(session.orders).toHaveLength(0);
    expect(session.questionCount).toBe(1);
  });
});

describe("circuit breaker", () => {
  it("stops calling cloud while open and closes after a successful probe", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const provider = wrapRouterProvider(
      baseProvider(async () => {
        calls += 1;
        if (calls <= 5) throw Object.assign(new Error("429 quota"), { status: 429 });
        return okPayload(questionDecision);
      }),
      { rpm: Number.POSITIVE_INFINITY, maxAttempts: 1, cooldownMs: 5000, timeoutMs: 8000, random: () => 0 },
    );

    const run = (text: string) =>
      classifyComment(text, { provider, nanoAvailability: "unavailable" });

    for (let n = 0; n < 5; n++) {
      await expect(run(`comment ${n}?`)).rejects.toThrow(/429/);
    }
    expect(calls).toBe(5);

    const skipped = await run("Is this gluten free?");
    expect(calls).toBe(5);
    expect(skipped.inferenceSource).toBe("NONE");
    expect(skipped.notice).toMatch(/saturated/i);
    expect(skipped.decision.intent).toBe("question");
    expect(skipped.cloudPrompt).not.toBeNull();

    await vi.advanceTimersByTimeAsync(5000);
    const probe = await run("Is this gluten free?");
    expect(calls).toBe(6);
    expect(probe.inferenceSource).toBe("IN_CLOUD");

    await run("what size?");
    expect(calls).toBe(7);
  });
});

describe("bounded classify queue", () => {
  it("does not grow the classify queue past in-flight plus queue, and keeps orderish comments", async () => {
    const release: Array<() => void> = [];
    let started = 0;
    const session = new SaleSession({
      inFlight: 2,
      queueLength: 2,
      classify: () =>
        new Promise((resolve) => {
          started += 1;
          release.push(() => resolve(classified(orderDecision)));
        }),
    });
    for (let n = 0; n < 6; n++) session.enqueue(`${n + 2} bottles please`);
    expect(started).toBe(2);
    expect(session.classifyBacklog()).toBe(4);
    expect(session.pendingWork()).toBe(6);
    expect(session.held).toHaveLength(0);
    expect(session.orders).toHaveLength(6);
    expect(session.orders.every((order) => order.status === "pending")).toBe(true);

    while (release.length > 0) {
      const batch = release.splice(0, release.length);
      for (const done of batch) done();
      await Promise.resolve();
    }
    await session.drain();
    expect(started).toBe(6);
    expect(session.pendingWork()).toBe(0);
    expect(session.orders.filter((order) => order.status === "confirmed")).toHaveLength(6);
    expect(session.orders.filter((order) => order.status === "pending")).toHaveLength(0);
    expect(session.held).toHaveLength(0);
  });
});

describe("cloud guard", () => {
  it("times out a hanging cloud call", async () => {
    vi.useFakeTimers();
    const provider = wrapRouterProvider(
      baseProvider(() => new Promise(() => {})),
      { rpm: Number.POSITIVE_INFINITY, maxAttempts: 1, timeoutMs: 1000, random: () => 0 },
    );
    const pending = provider.classifyInCloud("Comment:\nhi");
    const settled = pending.then(
      () => "resolved",
      (error: Error) => error,
    );
    await vi.advanceTimersByTimeAsync(1000);
    const error = await settled;
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(/TIMEOUT/);
    expect((error as { status?: number }).status).toBe(408);
  });

  it("does not retry 401", async () => {
    let calls = 0;
    const provider = wrapRouterProvider(
      baseProvider(async () => {
        calls += 1;
        throw Object.assign(new Error("401 unauthorized"), { status: 401 });
      }),
      { rpm: Number.POSITIVE_INFINITY, maxAttempts: 3, timeoutMs: 1000, random: () => 0 },
    );
    await expect(provider.classifyInCloud("Comment:\nhi")).rejects.toThrow(/401/);
    expect(calls).toBe(1);
  });

  it("spaces cloud calls when rpm is very low", async () => {
    vi.useFakeTimers();
    const stamps: number[] = [];
    const provider = wrapRouterProvider(
      baseProvider(async () => {
        stamps.push(Date.now());
        return okPayload();
      }),
      { rpm: 60, maxAttempts: 1, timeoutMs: 8000, random: () => 0 },
    );
    const first = provider.classifyInCloud("a");
    const second = provider.classifyInCloud("b");
    await vi.advanceTimersByTimeAsync(0);
    await first;
    expect(stamps).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(stamps).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await second;
    expect(stamps).toHaveLength(2);
    expect(stamps[1] - stamps[0]).toBeGreaterThanOrEqual(1000);
  });

  it("allows overlapping in-flight cloud calls after granting spaced slots", async () => {
    vi.useFakeTimers();
    let started = 0;
    const release: Array<() => void> = [];
    const provider = wrapRouterProvider(
      baseProvider(
        () =>
          new Promise((resolve) => {
            started += 1;
            release.push(() => resolve(okPayload()));
          }),
      ),
      { rpm: 60, maxAttempts: 1, timeoutMs: 8000, random: () => 0 },
    );
    const first = provider.classifyInCloud("a");
    const second = provider.classifyInCloud("b");
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(started).toBe(2);
    for (const done of release) done();
    await Promise.all([first, second]);
  });

  it("retries 429 with backoff then succeeds", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const provider = wrapRouterProvider(
      baseProvider(async () => {
        calls += 1;
        if (calls === 1) throw Object.assign(new Error("429"), { status: 429 });
        return okPayload();
      }),
      { rpm: Number.POSITIVE_INFINITY, maxAttempts: 3, timeoutMs: 8000, random: () => 0 },
    );
    const pending = provider.classifyInCloud("Comment:\n2 bottles please");
    const done = pending.then(
      (value) => value,
      (error: Error) => error,
    );
    await vi.advanceTimersByTimeAsync(200);
    const result = await done;
    expect(result).toMatchObject({ inferenceSource: "IN_CLOUD" });
    expect(calls).toBe(2);
  });
});
