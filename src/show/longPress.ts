export const END_SHOW_HOLD_MS = 800;

export type LongPressState = "idle" | "holding" | "fired";

export class LongPress {
  readonly requiredMs: number;
  private startedAt: number | null = null;
  private fired = false;
  private cancelled = false;

  constructor(requiredMs = END_SHOW_HOLD_MS) {
    this.requiredMs = requiredMs;
  }

  start(now: number): LongPressState {
    this.startedAt = now;
    this.fired = false;
    this.cancelled = false;
    return "holding";
  }

  cancel(): LongPressState {
    this.cancelled = true;
    this.startedAt = null;
    return "idle";
  }

  /** Progress from 0 to 1 while holding; 0 if idle or cancelled. */
  progress(now: number): number {
    if (this.cancelled || this.startedAt === null) return 0;
    return Math.min(1, Math.max(0, (now - this.startedAt) / this.requiredMs));
  }

  tick(now: number): LongPressState {
    if (this.fired) return "fired";
    if (this.cancelled || this.startedAt === null) return "idle";
    if (now - this.startedAt >= this.requiredMs) {
      this.fired = true;
      this.startedAt = null;
      return "fired";
    }
    return "holding";
  }
}
