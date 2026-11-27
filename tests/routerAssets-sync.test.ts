import { describe, expect, it } from "vitest";
import { CLOUD_DECISION_SCHEMA as API_SCHEMA, ROUTER_SYSTEM_PROMPT as API_PROMPT } from "../api/lib/routerAssets";
import { ROUTER_SYSTEM_PROMPT } from "../src/ai/prompts";
import { CLOUD_DECISION_SCHEMA } from "../src/ai/schema";

describe("serverless router assets stay in sync with the app", () => {
  it("matches the system prompt exactly", () => {
    expect(API_PROMPT).toBe(ROUTER_SYSTEM_PROMPT);
  });

  it("matches the cloud decision schema", () => {
    expect(API_SCHEMA).toEqual(CLOUD_DECISION_SCHEMA);
  });
});
