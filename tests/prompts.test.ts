import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ROUTER_SYSTEM_PROMPT } from "../src/ai/prompts";

type Fixture = { comments: { text: string }[] };

const FEW_SHOTS: readonly (readonly [input: string, output: string])[] = [
  [
    "Grab 2 jars of mango chutney",
    '{"intent":"order","is_easy":true,"contains_private_info":false,"route":"local","risk":"low"}',
  ],
  [
    "Is the cedar soap fragrance-free?",
    '{"intent":"question","is_easy":true,"contains_private_info":false,"route":"local","risk":"low"}',
  ],
  [
    "Follow me and I'll send paid shoutouts",
    '{"intent":"spam","is_easy":true,"contains_private_info":false,"route":"local","risk":"low"}',
  ],
  [
    "Ship 1 linen scarf to 9 Oak Lane for Dana Cole",
    '{"intent":"order","is_easy":true,"contains_private_info":true,"route":"local","risk":"high"}',
  ],
  [
    "Draft a host recap of the glaze sale for my notebook",
    '{"intent":"other","is_easy":false,"contains_private_info":false,"route":"cloud","risk":"low"}',
  ],
  [
    "Make a box-pack plan from the units sold tonight",
    '{"intent":"other","is_easy":false,"contains_private_info":false,"route":"cloud","risk":"low"}',
  ],
  [
    "Outline a restock note for the fastest honey tins",
    '{"intent":"other","is_easy":false,"contains_private_info":false,"route":"cloud","risk":"low"}',
  ],
  [
    "Write a pinned thanks the host can post when we end",
    '{"intent":"other","is_easy":false,"contains_private_info":false,"route":"cloud","risk":"low"}',
  ],
];

const SELLER_WRITING_CATEGORIES = [
  "recap",
  "packing/fulfillment plan",
  "order sheet",
  "FAQ",
  "restock plan",
  "thank-you script",
  "next-drop teaser",
  "seller notes",
] as const;

function loadFixture(): Fixture {
  return JSON.parse(
    readFileSync(new URL("../data/comments-200.json", import.meta.url), "utf8"),
  ) as Fixture;
}

describe("ROUTER_SYSTEM_PROMPT", () => {
  it("names the four intents and includes few-shot JSON", () => {
    for (const intent of ["order", "question", "spam", "other"]) {
      expect(ROUTER_SYSTEM_PROMPT).toContain(intent);
    }
    expect(ROUTER_SYSTEM_PROMPT).toMatch(/"intent"\s*:/);
    expect(ROUTER_SYSTEM_PROMPT.length).toBeLessThan(2100);
  });

  it("preserves the few-shot examples and their labeled JSON", () => {
    expect(ROUTER_SYSTEM_PROMPT.match(/^In: /gm)).toHaveLength(FEW_SHOTS.length);
    expect(ROUTER_SYSTEM_PROMPT.match(/^Out: /gm)).toHaveLength(FEW_SHOTS.length);
    for (const [input, output] of FEW_SHOTS) {
      expect(ROUTER_SYSTEM_PROMPT).toContain(`In: ${input}\nOut: ${output}`);
    }
  });

  it("keeps seller-writing other categories, including packing and fulfillment plans", () => {
    const otherLine = ROUTER_SYSTEM_PROMPT.split("\n").find((line) => line.startsWith("- other:"));
    expect(otherLine).toBeDefined();
    for (const category of SELLER_WRITING_CATEGORIES) {
      expect(otherLine).toContain(category);
    }
    expect(otherLine).toContain("These are NOT customer orders and NOT buyer questions.");
    expect(ROUTER_SYSTEM_PROMPT).toContain(
      "Seller writing: is_easy=false, route=cloud, risk=low unless private info is present.",
    );
  });

  it("treats a buyer hold-until-a-future-drop inquiry as a question, not an order", () => {
    const questionLine = ROUTER_SYSTEM_PROMPT.split("\n").find((line) =>
      line.startsWith("- question:"),
    );
    expect(questionLine).toContain("a buyer asks about product, shipping, size, ingredients, etc.");
    expect(questionLine).toContain(
      "A buyer asking to hold one item until a future drop is a question, not an order.",
    );
  });

  it("states contains_private_info guidance for a name, phone, email, or address", () => {
    expect(ROUTER_SYSTEM_PROMPT).toContain("contains_private_info");
    expect(ROUTER_SYSTEM_PROMPT).toContain("true if a name, phone, email, or address appears");
    expect(ROUTER_SYSTEM_PROMPT).toContain('"contains_private_info":true');
    expect(ROUTER_SYSTEM_PROMPT).toContain('"contains_private_info":false');
  });

  it("does not copy any verbatim comment from the 200-comment fixture", () => {
    const fixture = loadFixture();
    expect(fixture.comments).toHaveLength(200);
    for (const comment of fixture.comments) {
      expect(comment.text.length).toBeGreaterThan(0);
      expect(ROUTER_SYSTEM_PROMPT.includes(comment.text)).toBe(false);
    }
  });
});
