import type { Decision, InferenceSourceBadge, RouterProvider } from "../types";
import { applyRoutingOverride } from "./decide";
import { heuristicDecision } from "./demoProvider";

/** Free-tier hosted demo: 15 cloud calls per minute. */
export const DEFAULT_RPM = 15;
export const DEFAULT_TIMEOUT_MS = 8000;
export const DEFAULT_MAX_ATTEMPTS = 3;
export const DEFAULT_BREAKER_FAILURES = 5;
export const DEFAULT_BREAKER_WINDOW = 10;
export const DEFAULT_COOLDOWN_MS = 5000;

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

export type CloudGuardOptions = {
  /** Cloud calls per minute. `Infinity` disables spacing. Default 15. */
  rpm?: number;
  /** Hard timeout around each cloud generateContent. Default 8000. */
  timeoutMs?: number;
  /** Total attempts including the first. Default 3. */
  maxAttempts?: number;
  /** Open the breaker after this many failures inside the window. Default 5. */
  breakerFailures?: number;
  /** How many recent cloud outcomes to remember. Default 10. */
  breakerWindow?: number;
  /** How long the breaker stays open before one probe. Default 5000. */
  cooldownMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
};

export class TimeoutError extends Error {
  status = 408;
  constructor(ms: number) {
    super(`TIMEOUT after ${ms}ms`);
    this.name = "TimeoutError";
  }
}

type CloudPayload = { rawText: string; inferenceSource: InferenceSourceBadge; cloudModel?: string | null };

/**
 * Timeout, min-spacing limiter, retry, and circuit breaker for cloud calls.
 * On-device classify is not rate-limited or retried here.
 */
export class CloudGuard {
  readonly timeoutMs: number;
  readonly maxAttempts: number;
  private readonly rpm: number;
  private readonly cooldownMs: number;
  private readonly breakerFailures: number;
  private readonly breakerWindow: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  private nextSlot = 0;
  private chain: Promise<void> = Promise.resolve();
  private outcomes: boolean[] = [];
  private state: "closed" | "open" | "half" = "closed";
  private openedAt = 0;
  private probeInFlight = false;

  constructor(options: CloudGuardOptions = {}) {
    this.rpm = options.rpm ?? DEFAULT_RPM;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    this.breakerFailures = options.breakerFailures ?? DEFAULT_BREAKER_FAILURES;
    this.breakerWindow = options.breakerWindow ?? DEFAULT_BREAKER_WINDOW;
    this.cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
    this.now = options.now ?? (() => Date.now());
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.random = options.random ?? Math.random;
  }

  /** False when the breaker is open (or a half-open probe is already running). */
  allowCloudClassify(): boolean {
    if (this.state === "open") {
      if (this.now() - this.openedAt < this.cooldownMs) return false;
      this.state = "half";
    }
    if (this.state === "half") {
      if (this.probeInFlight) return false;
      this.probeInFlight = true;
    }
    return true;
  }

  recordSuccess(): void {
    this.outcomes.push(false);
    this.trim();
    this.probeInFlight = false;
    this.state = "closed";
  }

  recordFailure(): void {
    this.outcomes.push(true);
    this.trim();
    const wasHalf = this.state === "half" || this.probeInFlight;
    this.probeInFlight = false;
    const fails = this.outcomes.filter(Boolean).length;
    if (wasHalf || fails >= this.breakerFailures) {
      this.state = "open";
      this.openedAt = this.now();
    }
  }

  async runCloud<T>(fn: () => Promise<T>): Promise<T> {
    let last: unknown;
    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      try {
        return await this.limit(() => withTimeout(fn(), this.timeoutMs));
      } catch (error) {
        last = error;
        if (!isRetryableError(error) || attempt === this.maxAttempts) throw error;
        const base = 200 * 2 ** (attempt - 1);
        const jitter = Math.floor(base * this.random());
        await this.sleep(base + jitter);
      }
    }
    throw last;
  }

  private limit<T>(fn: () => Promise<T>): Promise<T> {
    if (!(this.rpm > 0) || !Number.isFinite(this.rpm)) return fn();
    const gap = 60_000 / this.rpm;
    // Advance the chain after the slot is granted, not after HTTP finishes,
    // so in-flight cloud calls can overlap (spacing is on start time only).
    const granted = this.chain.then(async () => {
      const wait = this.nextSlot - this.now();
      if (wait > 0) await this.sleep(wait);
      this.nextSlot = this.now() + gap;
    });
    this.chain = granted.then(
      () => undefined,
      () => undefined,
    );
    return granted.then(() => fn());
  }

  private trim(): void {
    if (this.outcomes.length > this.breakerWindow) {
      this.outcomes = this.outcomes.slice(-this.breakerWindow);
    }
  }
}

export function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let settled = false;
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      if (!settled) reject(new TimeoutError(ms));
    }, ms);
  });
  const guarded = work.then(
    (value) => {
      settled = true;
      clearTimeout(timer);
      return value;
    },
    (error) => {
      settled = true;
      clearTimeout(timer);
      throw error;
    },
  );
  return Promise.race([guarded, timeout]);
}

export function isRetryableError(error: unknown): boolean {
  const status = readStatus(error);
  return status !== undefined && RETRYABLE_STATUS.has(status);
}

export function readStatus(error: unknown): number | undefined {
  if (typeof error === "object" && error !== null) {
    const rec = error as Record<string, unknown>;
    for (const key of ["status", "statusCode"]) {
      if (typeof rec[key] === "number") return rec[key] as number;
    }
  }
  const msg = error instanceof Error ? error.message : String(error);
  if (/TIMEOUT/i.test(msg)) return 408;
  if (/quota|rate.?limit|resource.?exhausted|too many requests/i.test(msg)) return 429;
  const match = msg.match(/\b(408|429|500|502|503|504|401|403)\b/);
  if (match) return Number(match[1]);
  return undefined;
}

/**
 * Wrap cloud methods with the guard. On-device classify is unchanged.
 * While the breaker is open, classify returns a local heuristic (source NONE)
 * and does not call the base cloud classifier. The router still applies
 * routing override on the parsed decision.
 */
export function wrapRouterProvider(base: RouterProvider, options?: CloudGuardOptions): RouterProvider {
  const guard = new CloudGuard(options);
  return {
    classifyOnDevice: (prompt) => base.classifyOnDevice(prompt),
    async classifyInCloud(prompt) {
      if (!guard.allowCloudClassify()) {
        return heuristicPayload(prompt);
      }
      try {
        const result = await guard.runCloud(() => base.classifyInCloud(prompt));
        guard.recordSuccess();
        return result;
      } catch (error) {
        guard.recordFailure();
        throw error;
      }
    },
    generatePreferOnDevice: (prompt) => guard.runCloud(() => base.generatePreferOnDevice(prompt)),
    initializeDeviceModel: base.initializeDeviceModel
      ? (onProgress) => base.initializeDeviceModel!(onProgress)
      : undefined,
  };
}

function heuristicPayload(prompt: string): CloudPayload {
  const applied = applyRoutingOverride(heuristicDecision(prompt));
  const decision: Decision = {
    intent: applied.intent,
    is_easy: applied.is_easy,
    contains_private_info: applied.contains_private_info,
    route: applied.route,
    risk: applied.risk,
  };
  return { rawText: JSON.stringify(decision), inferenceSource: "NONE" };
}
