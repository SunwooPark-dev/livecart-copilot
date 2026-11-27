import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ROUTER_SYSTEM_PROMPT } from "../src/ai/prompts";

type Fixture = { comments: { text: string }[] };

describe("ROUTER_SYSTEM_PROMPT", () => {
  it("names the four intents and includes few-shot JSON", () => {
    for (const intent of ["order", "question", "spam", "other"]) {
      expect(ROUTER_SYSTEM_PROMPT).toContain(intent);
    }
    expect(ROUTER_SYSTEM_PROMPT).toMatch(/"intent"\s*:/);
    expect(ROUTER_SYSTEM_PROMPT.length).toBeLessThan(2000);
  });

  it("does not copy any full comment from the 200-comment fixture", () => {
    const fixture = JSON.parse(
      readFileSync(new URL("../data/comments-200.json", import.meta.url), "utf8"),
    ) as Fixture;
    for (const comment of fixture.comments) {
      expect(ROUTER_SYSTEM_PROMPT.includes(comment.text)).toBe(false);
    }
  });
});
