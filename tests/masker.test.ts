import { describe, expect, it } from "vitest";
import { leaksRawSecrets, maskPii } from "../src/ai/masker";

describe("maskPii", () => {
  it("leaves an ordinary order comment unchanged", () => {
    const text = "2 bottles of the sesame oil please!";
    const result = maskPii(text);
    expect(result.containsPrivateInfo).toBe(false);
    expect(result.masked).toBe(text);
    expect(result.secrets).toEqual([]);
  });

  it("leaves a product question unchanged", () => {
    const text = "Is this gluten free?";
    const result = maskPii(text);
    expect(result.containsPrivateInfo).toBe(false);
    expect(result.masked).toBe(text);
  });

  it("masks phone, address, and an adjacent full name", () => {
    const text = "Jane Doe, 555-123-4567, send 3 to 12 Example St";
    const result = maskPii(text);
    expect(result.containsPrivateInfo).toBe(true);
    expect(result.masked).not.toContain("555-123-4567");
    expect(result.masked).not.toContain("12 Example St");
    expect(result.masked).not.toContain("Jane Doe");
    expect(result.masked).toContain("[PHONE]");
    expect(result.masked).toContain("[ADDRESS]");
    expect(result.masked).toContain("[NAME]");
    expect(result.secrets).toEqual(expect.arrayContaining(["555-123-4567", "12 Example St", "Jane Doe"]));
  });

  it("masks an email address", () => {
    const text = "Please email the receipt to casey.example@example.com thanks";
    const result = maskPii(text);
    expect(result.containsPrivateInfo).toBe(true);
    expect(result.masked).toContain("[EMAIL]");
    expect(result.masked).not.toContain("casey.example@example.com");
  });

  it("masks a parenthesized phone number", () => {
    const text = "Call me at (555) 123-4567 when it ships";
    const result = maskPii(text);
    expect(result.containsPrivateInfo).toBe(true);
    expect(result.masked).toContain("[PHONE]");
    expect(result.masked).not.toContain("(555) 123-4567");
  });

  it("masks a name introduced in a sentence", () => {
    const text = "My name is Riley Testbuyer and I want 1 mug";
    const result = maskPii(text);
    expect(result.containsPrivateInfo).toBe(true);
    expect(result.masked).toContain("[NAME]");
    expect(result.masked).not.toContain("Riley Testbuyer");
  });

  it("does not treat a spam link as private info", () => {
    const result = maskPii("FREE FOLLOWERS click bit.ly/xyz");
    expect(result.containsPrivateInfo).toBe(false);
  });

  it("reports a leak when the raw phone is still present", () => {
    const original = "Jane Doe, 555-123-4567, send 3 to 12 Example St";
    expect(leaksRawSecrets(original, original)).toBe(true);
    expect(leaksRawSecrets(original, maskPii(original).masked)).toBe(false);
  });

  it("masks a name-only order without other contact details", () => {
    const text = "Jane Doe, send 3 mugs please";
    const result = maskPii(text);
    expect(result.containsPrivateInfo).toBe(true);
    expect(result.masked).not.toContain("Jane Doe");
    expect(result.secrets).toEqual(expect.arrayContaining(["Jane Doe"]));
  });

  it("masks an unformatted 10-digit phone number", () => {
    const text = "Call 5551234567 when it ships";
    const result = maskPii(text);
    expect(result.containsPrivateInfo).toBe(true);
    expect(result.masked).not.toContain("5551234567");
    expect(result.masked).toContain("[PHONE]");
  });

  it("masks a 3-4-4 phone grouping", () => {
    const text = "Reach me at 555-0100-1000 please";
    const result = maskPii(text);
    expect(result.containsPrivateInfo).toBe(true);
    expect(result.masked).not.toContain("555-0100-1000");
  });

  it("redacts the union of overlapping name and email matches", () => {
    const text = "My name is Jane Doe@example.com";
    const result = maskPii(text);
    expect(result.containsPrivateInfo).toBe(true);
    expect(result.masked).not.toContain("Jane");
    expect(result.masked).not.toContain("Doe@example.com");
    expect(leaksRawSecrets(text, result.masked)).toBe(false);
  });

  it("masks a 7-digit local number like 555-0142 (found while recording the demo)", () => {
    const text = "Hi, I'm Jamie Rivers, phone 555-0142, please ship 2 mugs to 12 Example St";
    const result = maskPii(text);
    expect(result.masked).not.toContain("555-0142");
    expect(result.masked).not.toContain("Jamie Rivers");
    expect(result.masked).toContain("[PHONE]");
  });

  it("does not mask catalog product names as people", () => {
    expect(maskPii("send 1 Leather Bag please").masked).toContain("Leather Bag");
    expect(maskPii("2 x 3 jackets").masked).toBe("2 x 3 jackets");
  });
});
