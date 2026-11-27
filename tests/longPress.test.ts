import { describe, expect, it } from "vitest";
import { END_SHOW_HOLD_MS, LongPress } from "../src/show/longPress";

describe("long-press end show", () => {
  it("does not fire if the press is released early", () => {
    const press = new LongPress(END_SHOW_HOLD_MS);
    expect(press.start(0)).toBe("holding");
    expect(press.tick(END_SHOW_HOLD_MS - 1)).toBe("holding");
    expect(press.cancel()).toBe("idle");
    expect(press.tick(END_SHOW_HOLD_MS + 200)).toBe("idle");
  });

  it("fires only after the required hold", () => {
    const press = new LongPress(END_SHOW_HOLD_MS);
    press.start(1_000);
    expect(press.tick(1_000 + END_SHOW_HOLD_MS - 1)).toBe("holding");
    expect(press.progress(1_000 + END_SHOW_HOLD_MS - 1)).toBeLessThan(1);
    expect(press.tick(1_000 + END_SHOW_HOLD_MS)).toBe("fired");
    expect(press.tick(1_000 + END_SHOW_HOLD_MS + 50)).toBe("fired");
  });
});
