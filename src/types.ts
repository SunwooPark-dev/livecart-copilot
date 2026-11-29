export const INTENTS = ["order", "question", "spam", "other"] as const;
export const ROUTES = ["local", "cloud"] as const;
export const RISKS = ["low", "medium", "high"] as const;

export type Intent = (typeof INTENTS)[number];
export type Route = (typeof ROUTES)[number];
export type Risk = (typeof RISKS)[number];

/** Typed decision returned by the on-device or in-cloud classifier. */
export type Decision = {
  intent: Intent;
  is_easy: boolean;
  contains_private_info: boolean;
  route: Route;
  risk: Risk;
};

export type OverrideReason =
  | "pii_or_high_risk"
  | "easy_local_intent"
  | "parse_failure"
  | null;

export type DecisionResult = Decision & {
  overrideApplied: boolean;
  overrideReason: OverrideReason;
};

/** UI / log badge. SDK may return ON_DEVICE or on_device; we normalize. */
export type InferenceSourceBadge = "ON_DEVICE" | "IN_CLOUD" | "NONE";

export type NanoAvailability = "available" | "downloadable" | "unavailable";

export type CloudCallKind = "classify" | "generate";

export type CloudCallRecord = {
  kind: CloudCallKind;
  prompt: string;
};

export type ClassifyResult = {
  decision: DecisionResult;
  /** Where the classifier ran (on-device Nano, or cloud after masking). */
  inferenceSource: InferenceSourceBadge;
  /** True when Nano was skipped or threw and the heuristic+cloud path ran. */
  usedFallback: boolean;
  /** Text actually sent to a cloud classify call, if any. */
  cloudPrompt: string | null;
  /** Masked form of the original comment (same as original if no PII). */
  maskedText: string;
  parseFailed: boolean;
  notice: string | null;
  /** Cloud model that produced the decision, if any (proxy or fallback). */
  cloudModel?: string | null;
  /** Which path answered: on-device-nano, proxy-carbon, proxy-flash-lite, firebase-flash-lite, local-rules. */
  route?: ClassifyRoute;
  /** Wall-clock time for this comment, measured in the browser. */
  latencyMs?: number;
};

export type ClassifyRoute =
  | "on-device-nano"
  | "proxy-carbon"
  | "proxy-flash-lite"
  | "firebase-flash-lite"
  | "local-rules";

export type ProviderCallResult = {
  rawText: string;
  inferenceSource: InferenceSourceBadge;
  cloudModel?: string | null;
  route?: ClassifyRoute;
  /** Short reason chain when a fallback answered (no prompt text, no keys). */
  detail?: string;
};

export type GenerateResult = {
  text: string;
  inferenceSource: InferenceSourceBadge;
  /** Prompt actually sent to the model (always aggregated / masked). */
  prompt: string;
};

export type RouterProvider = {
  classifyOnDevice(prompt: string): Promise<ProviderCallResult>;
  classifyInCloud(prompt: string): Promise<ProviderCallResult>;
  generatePreferOnDevice(prompt: string): Promise<ProviderCallResult>;
  initializeDeviceModel?(onProgress?: (fraction: number) => void): Promise<void>;
};
