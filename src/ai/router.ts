import type {
  ClassifyResult,
  InferenceSourceBadge,
  NanoAvailability,
  RouterProvider,
} from "../types";
import { applyRoutingOverride, manualHoldDecision } from "./decide";
import { assertNoRawSecrets, maskPii } from "./masker";
import { classifyUserPrompt } from "./prompts";
import { parseDecision } from "./schema";

export type ClassifyOptions = {
  provider: RouterProvider;
  nanoAvailability: NanoAvailability;
  /** Demo toggle: skip Nano even if the device has it. */
  simulateNanoUnavailable?: boolean;
};

/**
 * Comment router.
 *
 * When Nano is available, classification uses InferenceMode.ONLY_ON_DEVICE
 * (raw comment stays on the device). ONLY_ON_DEVICE throws if Nano is
 * missing; the exception is caught and the fallback path runs.
 *
 * Fallback (box, judge device, download pending): heuristic PII mask, then
 * ONLY_IN_CLOUD classify of the *masked* text. PREFER_ON_DEVICE is not used
 * for the router, because the SDK would otherwise send the raw comment to
 * the cloud while the model is downloading or unsupported.
 */
export async function classifyComment(
  commentText: string,
  opts: ClassifyOptions,
): Promise<ClassifyResult> {
  const mask = maskPii(commentText);
  const canUseNano =
    !opts.simulateNanoUnavailable && opts.nanoAvailability === "available";

  if (canUseNano) {
    try {
      return await classifyWithNano(commentText, mask.masked, opts.provider);
    } catch (error) {
      const notice = `On-device classifier unavailable (${describeError(error)}). Falling back to masked cloud classify.`;
      return classifyWithMaskedCloud(commentText, mask.masked, opts.provider, notice);
    }
  }

  const notice =
    opts.simulateNanoUnavailable
      ? "On-device model skipped (demo toggle). Classifying masked text in the cloud."
      : opts.nanoAvailability === "downloadable"
        ? "On-device model is not downloaded yet. Classifying masked text in the cloud."
        : "On-device model is not available on this device. Classifying masked text in the cloud.";
  return classifyWithMaskedCloud(commentText, mask.masked, opts.provider, notice);
}

async function classifyWithNano(
  original: string,
  masked: string,
  provider: RouterProvider,
): Promise<ClassifyResult> {
  const { decision, parseFailed } = await generateDecision(
    () => provider.classifyOnDevice(classifyUserPrompt(original)),
  );
  const applied = parseFailed ? manualHoldDecision() : applyRoutingOverride(decision);
  return {
    decision: applied,
    inferenceSource: "ON_DEVICE",
    usedFallback: false,
    cloudPrompt: null,
    maskedText: masked,
    parseFailed,
    notice: parseFailed
      ? "On-device JSON could not be parsed. Held locally; raw text was not sent to the cloud."
      : null,
  };
}

async function classifyWithMaskedCloud(
  original: string,
  masked: string,
  provider: RouterProvider,
  notice: string,
): Promise<ClassifyResult> {
  const cloudPrompt = classifyUserPrompt(masked);
  assertNoRawSecrets(original, cloudPrompt);

  const { decision, parseFailed, source } = await generateDecision(
    () => provider.classifyInCloud(cloudPrompt),
  );
  const applied = parseFailed ? manualHoldDecision() : applyRoutingOverride(decision);
  if (applied.contains_private_info || applied.risk === "high") {
    // Cloud already ran on masked text only; keep the final route local.
  }
  return {
    decision: applied,
    inferenceSource: source,
    usedFallback: true,
    cloudPrompt,
    maskedText: masked,
    parseFailed,
    notice: parseFailed
      ? `${notice} Cloud JSON could not be parsed. Held locally.`
      : notice,
  };
}

async function generateDecision(
  call: () => Promise<{ rawText: string; inferenceSource: InferenceSourceBadge }>,
): Promise<{
  decision: ReturnType<typeof parseDecision>;
  parseFailed: boolean;
  source: InferenceSourceBadge;
}> {
  let source: InferenceSourceBadge = "NONE";
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await call();
    source = result.inferenceSource;
    try {
      return { decision: parseDecision(result.rawText), parseFailed: false, source };
    } catch {
      // Retry once on the same path. Never escalate a parse failure by
      // sending the raw comment to a different backend.
    }
  }
  return {
    decision: {
      intent: "other",
      is_easy: true,
      contains_private_info: false,
      route: "local",
      risk: "medium",
    },
    parseFailed: true,
    source,
  };
}

export function normalizeInferenceSource(value: string | undefined | null): InferenceSourceBadge {
  if (!value) return "NONE";
  const normalized = value.toUpperCase().replace(/-/g, "_");
  if (normalized === "ON_DEVICE") return "ON_DEVICE";
  if (normalized === "IN_CLOUD") return "IN_CLOUD";
  return "NONE";
}

function describeError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "unknown error";
}
