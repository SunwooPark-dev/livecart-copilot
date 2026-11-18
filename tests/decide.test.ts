import { describe, expect, it } from "vitest";
import { applyRoutingOverride, manualHoldDecision } from "../src/ai/decide";
import type { Decision } from "../src/types";

const base: Decision = {
  intent: "order",
  is_easy: true,
  contains_private_info: false,
  route: "local",
  risk: "low",
};

describe("applyRoutingOverride", () => {
  it("forces PII + route=cloud back to local", () => {
    const result = applyRoutingOverride({
      ...base,
      contains_private_info: true,
      route: "cloud",
      risk: "low",
    });
    expect(result.route).toBe("local");
    expect(result.overrideApplied).toBe(true);
    expect(result.overrideReason).toBe("pii_or_high_risk");
    expect(result.contains_private_info).toBe(true);
  });

  it("forces high risk + route=cloud back to local even without a PII flag", () => {
    const result = applyRoutingOverride({
      ...base,
      intent: "other",
      is_easy: false,
      contains_private_info: false,
      route: "cloud",
      risk: "high",
    });
    expect(result.route).toBe("local");
    expect(result.overrideApplied).toBe(true);
    expect(result.overrideReason).toBe("pii_or_high_risk");
  });

  it("keeps easy order/question/spam local when the model suggests cloud", () => {
    const result = applyRoutingOverride({
      ...base,
      intent: "question",
      is_easy: true,
      route: "cloud",
    });
    expect(result.route).toBe("local");
    expect(result.overrideApplied).toBe(true);
    expect(result.overrideReason).toBe("easy_local_intent");
  });

  it("allows hard, non-private work to stay on the cloud route", () => {
    const result = applyRoutingOverride({
      intent: "other",
      is_easy: false,
      contains_private_info: false,
      route: "cloud",
      risk: "low",
    });
    expect(result.route).toBe("cloud");
    expect(result.overrideApplied).toBe(false);
    expect(result.overrideReason).toBeNull();
  });

  it("does not apply an override when an easy order already routes locally", () => {
    const result = applyRoutingOverride(base);
    expect(result.route).toBe("local");
    expect(result.overrideApplied).toBe(false);
  });

  it("marks parse failures as a local manual hold", () => {
    const result = manualHoldDecision();
    expect(result.route).toBe("local");
    expect(result.overrideApplied).toBe(true);
    expect(result.overrideReason).toBe("parse_failure");
  });
});
