import { describe, expect, it } from "vitest";
import { generateOrderSheet } from "../src/ai/generate";
import { CONTACT_MASKED_NOTE, UNKNOWN_PRODUCT, inferProduct, inferQuantity, lineItemFromComment } from "../src/ai/orders";
import { localOrderSheet, orderLineText } from "../src/ui/hybrid";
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
    expect(inferProduct("1 mug for Jane Doe", true)).toBe("Mug");
    expect(inferProduct("Jane Doe, 555-123-4567, send 3 to 12 Example St", true)).toBe(UNKNOWN_PRODUCT);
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
    expect(item.product).toBe("Mug");
    expect(item.note).toBe(CONTACT_MASKED_NOTE);
    expect(calls[0]).not.toContain("Jane Doe");
    expect(calls[0]).toContain("1 × Mug · contact masked");
  });

  it("strips a leading 2 × marker and uses it as the quantity", () => {
    const text = "2 × red hoodies please, size M";
    expect(inferQuantity(text)).toBe(2);
    const product = inferProduct(text, false);
    expect(product).not.toMatch(/^[×xX]/);
    expect(product).toBe("Red Hoodie (M)");
  });

  it("strips a leading 2x marker when a space follows x", () => {
    const text = "2x red hoodies please, size M";
    expect(inferQuantity(text)).toBe(2);
    const product = inferProduct(text, false);
    expect(product).not.toMatch(/^[×xX]/);
    expect(product).toBe("Red Hoodie (M)");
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
    expect(inferProduct("I want 2 bottles of sesame oil please", false)).toBe("Sesame Oil");
  });
});

describe("clean product names (filler stripped, size/color kept)", () => {
  const cases: Array<[string, number, string]> = [
    ["2 red hoodies please, size M", 2, "Red Hoodie (M)"],
    ["I'll take 2 red hoodies please, size M", 2, "Red Hoodie (M)"],
    ["pls 1 boots size 9 thx", 1, "Boots (9)"],
    ["Can I get the blue Denim Shorts in medium?", 1, "Blue Denim Shorts (M)"],
    ["Wool Cardigan medium pls", 1, "Wool Cardigan (M)"],
    ["3 boxes", 3, "Box"],
    ["2 x Jacket please!", 2, "Jacket"],
    ["thanks! I'll have one Tote", 1, "Tote"],
  ];
  for (const [text, qty, product] of cases) {
    it(`${text} -> ${qty} × ${product}`, () => {
      expect(inferQuantity(text)).toBe(qty);
      expect(inferProduct(text)).toBe(product);
      expect(inferProduct(text)).not.toMatch(/\b(please|pls|thanks|thx|take)\b/i);
    });
  }
});

describe("masked-contact orders keep the product name", () => {
  it("shows '2 × Mug · contact masked' and never the raw contact", () => {
    const text = "Hi, I'm Jamie Rivers, phone 555-0142, please ship 2 mugs to 12 Example St";
    const line = { ...lineItemFromComment(text, result()), id: "1" };
    expect(orderLineText(line)).toBe("2 × Mug · contact masked");
    expect(orderLineText(line)).not.toMatch(/Jamie|Rivers|555|Example/);
  });

  it("uses catalog product names next to masked contact details", () => {
    const line = lineItemFromComment("Jane Doe, 555-123-4567, send 1 Leather Bag to 12 Example St", result());
    expect(orderLineText(line)).toBe("1 × Leather Bag · contact masked");
  });

  it("falls back to a short 'item · contact masked' only when no product word is left", () => {
    const line = lineItemFromComment("Jane Doe, 555-123-4567, send 3 to 12 Example St", result());
    expect(orderLineText(line)).toBe("3 × item · contact masked");
  });

  it("order sheet aggregates the same clean lines with a single ×", () => {
    const orders = [
      { ...lineItemFromComment("Hi, I'm Jamie Rivers, phone 555-0142, please ship 2 mugs to 12 Example St", result()), id: "1" },
      { ...lineItemFromComment("I'll take 2 red hoodies please, size M", result({ contains_private_info: false })), id: "2" },
    ];
    const sheet = localOrderSheet({ orders, questionCount: 0, spamCount: 0, otherCount: 0, held: [] });
    expect(sheet).toContain("2 × Mug · contact masked");
    expect(sheet).toContain("2 × Red Hoodie (M)");
    expect(sheet).not.toMatch(/Jamie|555|details kept on device/);
    for (const row of sheet.split("\n")) expect((row.match(/×/g) ?? []).length).toBeLessThanOrEqual(1);
  });
});
