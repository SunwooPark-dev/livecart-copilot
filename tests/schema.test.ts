import { describe, expect, it } from "vitest";
import {
  CLOUD_DECISION_SCHEMA,
  DECISION_SCHEMA,
  isDecision,
  parseDecision,
} from "../src/ai/schema";

const valid = {
  intent: "order",
  is_easy: true,
  contains_private_info: false,
  route: "local",
  risk: "low",
} as const;

describe("decision schemas", () => {
  it("omits additionalProperties from the cloud responseSchema", () => {
    expect("additionalProperties" in CLOUD_DECISION_SCHEMA).toBe(false);
  });

  it("keeps additionalProperties: false on the on-device constraint", () => {
    expect(DECISION_SCHEMA.additionalProperties).toBe(false);
  });

  it("rejects extra keys in parsed JSON", () => {
    expect(isDecision({ ...valid, extra: true })).toBe(false);
  });

  it("rejects missing keys in parsed JSON", () => {
    const { risk: _risk, ...rest } = valid;
    expect(isDecision(rest)).toBe(false);
  });

  it("accepts a valid decision via parseDecision", () => {
    expect(parseDecision(JSON.stringify(valid))).toEqual(valid);
  });
});
