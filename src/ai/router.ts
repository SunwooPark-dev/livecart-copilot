import type {
  ClassifyResult,
  ClassifyRoute,
  ProviderCallResult,
  InferenceSourceBadge,
  NanoAvailability,
  RouterProvider,
} from "../types";
import { applyRoutingOverride, manualHoldDecision } from "./decide";
import { assertNoRawSecrets, maskPii, type MaskResult } from "./masker";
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
      return await classifyWithNano(commentText, mask, opts.provider);
    } catch (error) {
      const notice = `On-device classifier unavailable (${describeError(error)}). Falling back to masked cloud classify.`;
      return classifyWithMaskedCloud(commentText, mask, opts.provider, notice);
    }
  }

  const notice =
    opts.simulateNanoUnavailable
      ? "On-device model skipped (demo toggle). Classifying masked text in the cloud."
      : opts.nanoAvailability === "downloadable"
        ? "On-device model is not downloaded yet. Classifying masked text in the cloud."
        : "On-device model is not available on this device. Classifying masked text in the cloud.";
  return classifyWithMaskedCloud(commentText, mask, opts.provider, notice);
}

async function classifyWithNano(
  original: string,
  mask: MaskResult,
  provider: RouterProvider,
): Promise<ClassifyResult> {
  const { decision, parseFailed } = await generateDecision(
    () => provider.classifyOnDevice(classifyUserPrompt(original)),
  );
  const applied = finalizeDecision(decision, parseFailed, mask);
  return {
    decision: applied,
    inferenceSource: "ON_DEVICE",
    usedFallback: false,
    cloudPrompt: null,
    maskedText: mask.masked,
    parseFailed,
    cloudModel: null,
    route: "on-device-nano",
    notice: parseFailed
      ? "On-device JSON could not be parsed. Held locally; raw text was not sent to the cloud."
      : null,
  };
}

async function classifyWithMaskedCloud(
  original: string,
  mask: MaskResult,
  provider: RouterProvider,
  notice: string,
): Promise<ClassifyResult> {
  const cloudPrompt = classifyUserPrompt(mask.masked);
  assertNoRawSecrets(original, cloudPrompt);

  const { decision, parseFailed, source, cloudModel, route, detail } = await generateDecision(
    () => provider.classifyInCloud(cloudPrompt),
  );
  const applied = finalizeDecision(decision, parseFailed, mask);
  const modelNote = cloudModel ? ` Model: ${cloudModel}.` : "";
  const fallbackNote = detail && route !== "local-rules" ? ` Fallback after: ${detail}.` : "";
  return {
    decision: applied,
    inferenceSource: source,
    usedFallback: true,
    cloudPrompt,
    maskedText: mask.masked,
    parseFailed,
    cloudModel: cloudModel ?? null,
    route: route ?? (source === "NONE" ? "local-rules" : undefined),
    notice: parseFailed
      ? `${notice} Cloud JSON could not be parsed. Held for review.`
      : source === "NONE"
        ? `Local rules (on this device, no AI model) classified this comment because the cloud path was ${detail ? `unavailable (${detail})` : "saturated"}. Raw text never left the browser.`
        : `${notice}${modelNote}${fallbackNote}`,
  };
}

async function generateDecision(
  call: () => Promise<ProviderCallResult>,
): Promise<{
  decision: ReturnType<typeof parseDecision>;
  parseFailed: boolean;
  source: InferenceSourceBadge;
  cloudModel?: string | null;
  route?: ClassifyRoute;
  detail?: string;
}> {
  let source: InferenceSourceBadge = "NONE";
  let cloudModel: string | null | undefined;
  let route: ClassifyRoute | undefined;
  let detail: string | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await call();
    source = result.inferenceSource;
    cloudModel = result.cloudModel;
    route = result.route;
    detail = result.detail;
    try {
      return { decision: parseDecision(result.rawText), parseFailed: false, source, cloudModel, route, detail };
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
    cloudModel,
    route,
    detail,
  };
}

export function normalizeInferenceSource(value: string | undefined | null): InferenceSourceBadge {
  if (!value) return "NONE";
  const normalized = value.toUpperCase().replace(/-/g, "_");
  if (normalized === "ON_DEVICE") return "ON_DEVICE";
  if (normalized === "IN_CLOUD") return "IN_CLOUD";
  return "NONE";
}

function finalizeDecision(
  decision: ReturnType<typeof parseDecision>,
  parseFailed: boolean,
  mask: MaskResult,
) {
  if (parseFailed) {
    const hold = manualHoldDecision();
    return mask.containsPrivateInfo
      ? { ...hold, contains_private_info: true, risk: "high" as const }
      : hold;
  }
  const withLocalPii = mask.containsPrivateInfo
    ? { ...decision, contains_private_info: true }
    : decision;
  return applyRoutingOverride(withLocalPii);
}

function describeError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "unknown error";
}
