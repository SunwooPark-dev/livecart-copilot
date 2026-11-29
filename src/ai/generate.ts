import type { GenerateResult, RouterProvider } from "../types";
import { assertNoRawSecrets, maskPii } from "./masker";
import { orderSheetPrompt } from "./prompts";
import { normalizeInferenceSource } from "./router";

export type OrderLine = {
  product: string;
  quantity: number;
  note?: string;
  /** Pending rows were captured before classify finished. */
  status?: "pending" | "confirmed";
};

export type GenerateOptions = {
  provider: RouterProvider;
  /** Original comments from the stream, used only to verify masking. */
  originalComments: string[];
  orders: OrderLine[];
  questionCount: number;
  spamCount: number;
  otherCount: number;
};

/**
 * Post-stream generation (order sheet / summary).
 * Uses InferenceMode.PREFER_ON_DEVICE, but the prompt is built only from
 * aggregated counts and already-masked fields — never raw comments.
 */
export async function generateOrderSheet(opts: GenerateOptions): Promise<GenerateResult> {
  const aggregated = buildAggregatedInput(opts);
  for (const original of opts.originalComments) {
    assertNoRawSecrets(original, aggregated);
  }
  const prompt = orderSheetPrompt(aggregated);
  for (const original of opts.originalComments) {
    assertNoRawSecrets(original, prompt);
  }
  const result = await opts.provider.generatePreferOnDevice(prompt);
  return {
    text: result.rawText,
    inferenceSource: normalizeInferenceSource(result.inferenceSource),
    prompt,
  };
}

export function buildAggregatedInput(opts: Omit<GenerateOptions, "provider">): string {
  const lines =
    opts.orders.length === 0
      ? "- (no orders captured)"
      : opts.orders
          .map((o) => {
            const note = o.note ? ` · ${maskPii(o.note).masked}` : "";
            const status = o.status === "pending" ? "pending" : "confirmed";
            return `- ${o.quantity} × ${maskPii(o.product).masked}${note} [${status}]`;
          })
          .join("\n");
  return [
    "Aggregated live-sale totals (PII already removed):",
    `Orders: ${opts.orders.length}`,
    `Questions: ${opts.questionCount}`,
    `Spam hidden: ${opts.spamCount}`,
    `Other: ${opts.otherCount}`,
    "Line items:",
    lines,
  ].join("\n");
}
