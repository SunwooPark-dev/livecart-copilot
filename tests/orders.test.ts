import { describe, expect, it } from "vitest";
import { generateOrderSheet } from "../src/ai/generate";
import { inferProduct, inferQuantity, lineItemFromComment } from "../src/ai/orders";
import type { ClassifyResult, RouterProvider } from "../src/types";

function result(overrides: Partial<ClassifyResult["decision"]> = {}): ClassifyResult {
  return {
    decision: {
      intent: "order",
      is_easy: true,
      contains_private_info: true,
      route: "local",
      risk: "high",
      overrideApplied: true,
      overrideReason: "pii_or_high_risk",
      ...overrides,
    },
    inferenceSource: "ON_DEVICE",
    usedFallback: false,
    cloudPrompt: null,
    maskedText: "",
    parseFailed: false,
    notice: null,
  };
}

describe("order line extraction", () => {
  it("does not copy a buyer name into the product field when PII is present", () => {
    expect(inferProduct("1 mug for Jane Doe", true)).toBe("item (details kept on device)");
  });

  it("takes quantity from the order verb, not from a phone number", () => {
    expect(inferQuantity("Jane Doe, 555-123-4567, send 3 to 12 Example St")).toBe(3);
  });

  it("omits buyer details from the post-stream generate prompt", async () => {
    const calls: string[] = [];
    const provider: RouterProvider = {
      async classifyOnDevice() {
        throw new Error("not used");
      },
      async classifyInCloud() {
        throw new Error("not used");
      },
      async generatePreferOnDevice(prompt) {
        calls.push(prompt);
        return { rawText: "ok", inferenceSource: "IN_CLOUD" };
      },
    };
    const item = lineItemFromComment("1 mug for Jane Doe", result());
    await generateOrderSheet({
      provider,
      originalComments: ["1 mug for Jane Doe"],
      orders: [item],
      questionCount: 0,
      spamCount: 0,
      otherCount: 0,
    });
    expect(item.product).toBe("item (details kept on device)");
    expect(calls[0]).not.toContain("Jane Doe");
    expect(calls[0]).toContain("item (details kept on device)");
  });

  it("strips a leading 2 × marker and uses it as the quantity", () => {
    const text = "2 × red hoodies please, size M";
    expect(inferQuantity(text)).toBe(2);
    const product = inferProduct(text, false);
    expect(product).not.toMatch(/^[×xX]/);
    expect(product.toLowerCase()).toContain("red hoodies");
    expect(product).not.toBe("item from comment");
  });

  it("strips a leading 2x marker when a space follows x", () => {
    const text = "2x red hoodies please, size M";
    expect(inferQuantity(text)).toBe(2);
    const product = inferProduct(text, false);
    expect(product).not.toMatch(/^[×xX]/);
    expect(product.toLowerCase()).toContain("red hoodies");
  });

  it("does not treat a leading 2x4 dimension as a quantity marker", () => {
    expect(inferQuantity("2x4 lumber")).toBe(1);
    expect(inferProduct("2x4 lumber", false).toLowerCase()).toContain("2x4");
  });

  it("still reads quantity from unit words and order verbs", () => {
    expect(inferQuantity("2 bottles of the sesame oil please!")).toBe(2);
    expect(inferProduct("2 bottles of the sesame oil please!", false).toLowerCase()).toContain("sesame oil");
  });

  it("drops a leading \"I'll take the\" from the product name", () => {
    expect(inferProduct("I'll take the Vintage Coat", false)).toBe("Vintage Coat");
    expect(inferProduct("I want 2 bottles of sesame oil please", false)).toBe("sesame oil");
  });
});
