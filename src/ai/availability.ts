import type { NanoAvailability } from "../types";

type LanguageModelProbe = {
  availability: () => Promise<string>;
};

/**
 * Chrome Prompt API availability, the same signal used in NANO_TEST_20261118.
 * "downloadable" is treated as not-yet-ready for ONLY_ON_DEVICE routing
 * until initializeDeviceModel() finishes after a user gesture.
 */
export async function probeNanoAvailability(): Promise<NanoAvailability> {
  const lm = (globalThis as { LanguageModel?: LanguageModelProbe }).LanguageModel;
  if (!lm || typeof lm.availability !== "function") return "unavailable";
  try {
    const value = await lm.availability();
    if (value === "available") return "available";
    if (value === "downloadable" || value === "downloading") return "downloadable";
    return "unavailable";
  } catch {
    return "unavailable";
  }
}

export function availabilityLabel(value: NanoAvailability): string {
  if (value === "available") return "Nano available";
  if (value === "downloadable") return "Nano downloadable";
  return "Nano unavailable";
}
