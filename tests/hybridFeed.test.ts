import { describe, expect, it } from "vitest";
import type { FeedEntry } from "../src/ai/saleSession";
import { SaleSession } from "../src/ai/saleSession";
import type { ClassifyResult } from "../src/types";
import {
  SAMPLE_COMMENTS,
  badgeFor,
  createHybridState,
  formatLatency,
  localOrderSheet,
  orderLineText,
  renderFeedItem,
  renderHybridPanel,
  shortBrowserAiError,
} from "../src/ui/hybrid";

function result(partial: Partial<ClassifyResult> = {}): ClassifyResult {
  return {
    decision: { intent: "order", is_easy: true, contains_private_info: false, route: "local", risk: "low", overrideApplied: false, overrideReason: null },
    inferenceSource: "IN_CLOUD",
    usedFallback: true,
    cloudPrompt: "Comment:\n2 x Jacket please!",
    maskedText: "2 x Jacket please!",
    parseFailed: false,
    notice: null,
    cloudModel: "gemini-3.5-flash-lite",
    route: "proxy-flash-lite",
    ...partial,
  };
}

const entry = (r: ClassifyResult, text = "2 x Jacket please!", latencyMs = 640): FeedEntry => ({ id: 1, text, result: r, latencyMs });

describe("hybrid feed badges", () => {
  it("shows IN_CLOUD with model name and latency", () => {
    const html = renderFeedItem(entry(result()));
    expect(html).toContain(">IN_CLOUD<");
    expect(html).toContain("gemini-3.5-flash-lite");
    expect(html).toContain("640 ms");
    expect(html).toContain("proxy-flash-lite");
    expect(html).toContain("Decision JSON");
  });

  it("shows ON_DEVICE with Gemini Nano", () => {
    const html = renderFeedItem(entry(result({ inferenceSource: "ON_DEVICE", cloudModel: null, cloudPrompt: null, route: "on-device-nano" }), "Is it wool?", 1200));
    expect(html).toContain(">ON_DEVICE<");
    expect(html).toContain("Gemini Nano");
    expect(html).toContain("1.2 s");
  });

  it("labels the no-model fallback as LOCAL_RULES, not as AI", () => {
    const b = badgeFor(result({ inferenceSource: "NONE", cloudModel: null, route: "local-rules" }));
    expect(b.label).toBe("LOCAL_RULES");
    expect(b.model).toMatch(/no AI model/);
  });

  it("shows a PII-masked chip and never renders the raw phone", () => {
    const raw = "Jane Doe, 555-123-4567, send 1 Leather Bag to 12 Example St";
    const html = renderFeedItem(
      entry(
        result({
          decision: { intent: "order", is_easy: true, contains_private_info: true, route: "local", risk: "high", overrideApplied: true, overrideReason: "pii_or_high_risk" },
          maskedText: "[NAME], [PHONE], send 1 Leather Bag to [ADDRESS]",
        }),
        raw,
      ),
    );
    expect(html).toContain("PII masked");
    expect(html).not.toContain("555-123-4567");
    expect(html).not.toContain("Jane Doe");
  });

  it("marks parse failures as needs review", () => {
    const html = renderFeedItem(entry(result({ parseFailed: true })));
    expect(html).toContain("Needs review");
  });

  it("formats latency", () => {
    expect(formatLatency(412)).toBe("412 ms");
    expect(formatLatency(8_400)).toBe("8.4 s");
  });
});

describe("orders + order sheet use a single ×", () => {
  it("order lines and the local order sheet never double the count marker", async () => {
    const session = new SaleSession({
      classify: async (text) => result({ maskedText: text, cloudPrompt: `Comment:\n${text}` }),
    });
    session.enqueue("2 x Jacket please!");
    session.enqueue("2 × Jacket");
    await session.drain();
    for (const o of session.orders) {
      expect(orderLineText(o)).toMatch(/^2 × Jacket/);
      expect(orderLineText(o)).not.toMatch(/×.*×/);
    }
    const sheet = localOrderSheet(session);
    expect(sheet).toContain("4 × Jacket");
    expect(sheet.match(/×/g)?.length).toBe(1);
  });
});

describe("hybrid panel", () => {
  it("renders the controls the demo needs", () => {
    const session = new SaleSession({ classify: async () => result() });
    const html = renderHybridPanel({
      session,
      provider: {
        classifyOnDevice: async () => ({ rawText: "", inferenceSource: "ON_DEVICE" }),
        classifyInCloud: async () => ({ rawText: "", inferenceSource: "IN_CLOUD" }),
        generatePreferOnDevice: async () => ({ rawText: "", inferenceSource: "IN_CLOUD" }),
        initializeDeviceModel: async () => {},
      },
      state: { ...createHybridState(true), nano: "downloadable" },
      redraw: () => {},
    });
    expect(html).toContain("Download on-device model");
    expect(html).not.toMatch(/id="h-download" disabled/);
    expect(html).toContain("Simulate Nano unavailable");
    expect(html).toContain("Replay sample comments");
    expect(html).toContain("questions");
    expect(html).toContain("Held · needs review");
    expect(SAMPLE_COMMENTS.length).toBeGreaterThanOrEqual(5);
  });
});

describe("shortBrowserAiError", () => {
  it("labels an App Check rejection without leaking a URL or raw body", () => {
    const text = shortBrowserAiError(new Error("AI: Error fetching from https://firebasevertexai.googleapis.com/ (403 App attestation failed)"));
    expect(text).toBe("Firebase App Check rejected this browser");
    expect(text).not.toMatch(/https?:/i);
    expect(text).not.toMatch(/googleapis/i);
  });

  it("labels other Firebase failures without leaking a URL", () => {
    const text = shortBrowserAiError(new Error("Failed to fetch https://firebasevertexai.googleapis.com/v1beta/models"));
    expect(text).toBe("Firebase AI Logic was unavailable");
    expect(text).not.toMatch(/https?:/i);
  });
});
