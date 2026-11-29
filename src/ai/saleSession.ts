import type { ClassifyResult } from "../types";
import { heuristicDecision } from "./demoProvider";
import type { OrderLine } from "./generate";
import { lineItemFromComment, pendingLineFromComment } from "./orders";

export const DEFAULT_IN_FLIGHT = 8;
export const DEFAULT_QUEUE_LENGTH = 32;

export type HeldComment = {
  text: string;
  reason: string;
};

export type TrackedOrder = OrderLine & { id: string };

export type FeedEntry = { id: number; text: string; result: ClassifyResult; latencyMs: number };
export type PendingComment = { id: string; text: string; startedAt: number };

type Job = {
  id: string;
  text: string;
  generation: number;
};

export type SaleSessionOptions = {
  inFlight?: number;
  queueLength?: number;
  classify: (text: string) => Promise<ClassifyResult>;
  onUpdate?: () => void;
  now?: () => number;
};

/**
 * Accepts comments immediately, captures orderish rows before classify,
 * and bounds in-flight classification. Overflow is held, not dropped.
 */
export class SaleSession {
  readonly orders: TrackedOrder[] = [];
  readonly held: HeldComment[] = [];
  readonly feed: FeedEntry[] = [];
  /** Comments currently being classified (shown as "classifying…" in the live feed). */
  readonly inFlight: PendingComment[] = [];
  readonly originalComments: string[] = [];
  questionCount = 0;
  spamCount = 0;
  otherCount = 0;
  notice = "";
  generation = 0;

  private readonly inFlightCap: number;
  private readonly queueCap: number;
  private readonly classify: (text: string) => Promise<ClassifyResult>;
  private readonly onUpdate?: () => void;
  private readonly now: () => number;
  private readonly queue: Job[] = [];
  /** Accepted comments waiting for a classify slot after the bounded queue is full. */
  private readonly overflow: Job[] = [];
  private active = 0;
  private nextFeedId = 1;
  private nextOrderId = 1;
  private idleWaiters: Array<() => void> = [];

  constructor(options: SaleSessionOptions) {
    this.inFlightCap = options.inFlight ?? DEFAULT_IN_FLIGHT;
    this.queueCap = options.queueLength ?? DEFAULT_QUEUE_LENGTH;
    this.classify = options.classify;
    this.onUpdate = options.onUpdate;
    this.now = options.now ?? (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  }

  /** Jobs in the bounded classify queue (in-flight + waiting, not overflow). */
  classifyBacklog(): number {
    return this.active + this.queue.length;
  }

  /** Unfinished work, including overflow that will be classified when a slot opens. */
  pendingWork(): number {
    return this.active + this.queue.length + this.overflow.length;
  }

  enqueue(text: string): void {
    const trimmed = text.trim();
    if (!trimmed) return;
    const id = String(this.nextOrderId++);
    const generation = this.generation;
    this.originalComments.push(trimmed);
    if (isOrderish(trimmed)) {
      this.orders.push({ ...pendingLineFromComment(trimmed), id });
    }
    const job: Job = { id, text: trimmed, generation };
    if (this.active < this.inFlightCap) {
      this.active += 1;
      void this.run(job);
    } else if (this.queue.length < this.queueCap) {
      this.queue.push(job);
      this.notice = `Classify queue ${this.queue.length}/${this.queueCap} (${this.active} in flight). Comment accepted.`;
    } else {
      this.overflow.push(job);
      this.notice = `Classify queue full (${this.inFlightCap} in flight, ${this.queueCap} waiting, ${this.overflow.length} deferred). Comment accepted; it will classify when a slot opens.`;
    }
    this.onUpdate?.();
  }

  reset(): void {
    this.generation += 1;
    this.queue.splice(0, this.queue.length);
    this.overflow.splice(0, this.overflow.length);
    this.orders.splice(0, this.orders.length);
    this.held.splice(0, this.held.length);
    this.feed.splice(0, this.feed.length);
    this.inFlight.splice(0, this.inFlight.length);
    this.originalComments.splice(0, this.originalComments.length);
    this.questionCount = 0;
    this.spamCount = 0;
    this.otherCount = 0;
    this.notice = "";
  }

  /** Resolves when in-flight work, the bounded queue, and deferred overflow have drained. */
  drain(): Promise<void> {
    if (this.active === 0 && this.queue.length === 0) return Promise.resolve();
    return new Promise((resolve) => {
      this.idleWaiters.push(resolve);
    });
  }

  private async run(job: Job): Promise<void> {
    const startedAt = this.now();
    this.inFlight.push({ id: job.id, text: job.text, startedAt });
    try {
      const result = await this.classify(job.text);
      const latencyMs = Math.max(0, Math.round(this.now() - startedAt));
      if (job.generation === this.generation) this.applySuccess(job, { ...result, latencyMs });
    } catch (error) {
      if (job.generation === this.generation) {
        const reason = error instanceof Error ? error.message : String(error);
        this.held.push({ text: job.text, reason });
        this.notice = `Could not classify a comment (${reason}). It is listed under held comments. Pending orders were kept.`;
      }
    } finally {
      const index = this.inFlight.findIndex((item) => item.id === job.id && item.startedAt === startedAt);
      if (index >= 0) this.inFlight.splice(index, 1);
      this.finishJob();
      this.onUpdate?.();
    }
  }

  private finishJob(): void {
    const next = this.queue.shift() ?? this.overflow.shift();
    if (next) {
      void this.run(next);
      return;
    }
    this.active = Math.max(0, this.active - 1);
    if (this.active === 0 && this.queue.length === 0 && this.overflow.length === 0) {
      const waiters = this.idleWaiters.splice(0, this.idleWaiters.length);
      for (const resolve of waiters) resolve();
    }
  }

  private applySuccess(job: Job, result: ClassifyResult): void {
    this.feed.unshift({ id: this.nextFeedId++, text: job.text, result, latencyMs: result.latencyMs ?? 0 });
    const intent = result.decision.intent;
    if (intent === "order") {
      const confirmed: TrackedOrder = {
        ...lineItemFromComment(job.text, result),
        id: job.id,
        status: "confirmed",
      };
      const existing = this.orders.find((order) => order.id === job.id);
      if (existing) Object.assign(existing, confirmed);
      else this.orders.push(confirmed);
    } else {
      const index = this.orders.findIndex((order) => order.id === job.id);
      if (index >= 0) this.orders.splice(index, 1);
      if (intent === "question") this.questionCount += 1;
      else if (intent === "spam") this.spamCount += 1;
      else this.otherCount += 1;
    }
    const label = result.route ?? result.inferenceSource;
    this.notice = result.notice ?? `Classified via ${label}.`;
  }
}

export function isOrderish(text: string): boolean {
  return heuristicDecision(text).intent === "order";
}
