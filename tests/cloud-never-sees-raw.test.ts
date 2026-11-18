import { describe, expect, it } from "vitest";
import { generateOrderSheet } from "../src/ai/generate";
import { leaksRawSecrets, maskPii } from "../src/ai/masker";
import { classifyComment } from "../src/ai/router";
import type { CloudCallRecord, Decision, RouterProvider } from "../src/types";

const PII_COMMENT = "Jane Doe, 555-123-4567, send 3 to 12 Example St";
const SAFE_COMMENT = "2 bottles of the sesame oil please!";

function recordingProvider(options?: {
  onDeviceDecision?: Decision;
  inCloudDecision?: Decision;
  onDeviceThrows?: boolean;
  inCloudRaw?: string;
}): { provider: RouterProvider; cloudCalls: CloudCallRecord[] } {
  const cloudCalls: CloudCallRecord[] = [];
  const onDeviceDecision: Decision = options?.onDeviceDecision ?? {
    intent: "order",
    is_easy: true,
    contains_private_info: true,
    route: "cloud",
    risk: "medium",
  };
  const inCloudDecision: Decision = options?.inCloudDecision ?? {
    intent: "order",
    is_easy: true,
    contains_private_info: true,
    route: "cloud",
    risk: "medium",
  };
  return {
    cloudCalls,
    provider: {
      async classifyOnDevice() {
        if (options?.onDeviceThrows) {
          throw new Error("Nano unavailable (test)");
        }
        return { rawText: JSON.stringify(onDeviceDecision), inferenceSource: "ON_DEVICE" };
      },
      async classifyInCloud(prompt) {
        cloudCalls.push({ kind: "classify", prompt });
        const rawText = options?.inCloudRaw ?? JSON.stringify(inCloudDecision);
        return { rawText, inferenceSource: "IN_CLOUD" };
      },
      async generatePreferOnDevice(prompt) {
        cloudCalls.push({ kind: "generate", prompt });
        return { rawText: "aggregated order sheet", inferenceSource: "IN_CLOUD" };
      },
    },
  };
}

describe("raw comment text never reaches a cloud call", () => {
  it("sends only masked text when Nano is unavailable", async () => {
    const { provider, cloudCalls } = recordingProvider();
    const result = await classifyComment(PII_COMMENT, {
      provider,
      nanoAvailability: "unavailable",
    });

    expect(result.usedFallback).toBe(true);
    expect(result.inferenceSource).toBe("IN_CLOUD");
    expect(cloudCalls).toHaveLength(1);
    expect(cloudCalls[0].kind).toBe("classify");
    expect(leaksRawSecrets(PII_COMMENT, cloudCalls[0].prompt)).toBe(false);
    expect(cloudCalls[0].prompt).not.toContain("555-123-4567");
    expect(cloudCalls[0].prompt).not.toContain("Jane Doe");
    expect(cloudCalls[0].prompt).not.toContain("12 Example St");
    expect(cloudCalls[0].prompt).toContain("[PHONE]");
    expect(cloudCalls[0].prompt).toBe(result.cloudPrompt);
    expect(result.decision.route).toBe("local");
    expect(result.decision.overrideApplied).toBe(true);
  });

  it("does not call the cloud classifier when Nano handles a PII comment, even if the model suggests route=cloud", async () => {
    const { provider, cloudCalls } = recordingProvider({
      onDeviceDecision: {
        intent: "order",
        is_easy: true,
        contains_private_info: true,
        route: "cloud",
        risk: "low",
      },
    });
    const result = await classifyComment(PII_COMMENT, {
      provider,
      nanoAvailability: "available",
    });

    expect(result.usedFallback).toBe(false);
    expect(result.inferenceSource).toBe("ON_DEVICE");
    expect(result.cloudPrompt).toBeNull();
    expect(cloudCalls.filter((c) => c.kind === "classify")).toHaveLength(0);
    expect(result.decision.route).toBe("local");
    expect(result.decision.overrideApplied).toBe(true);
    expect(result.decision.overrideReason).toBe("pii_or_high_risk");
  });

  it("falls back to masked cloud classify when ONLY_ON_DEVICE throws", async () => {
    const { provider, cloudCalls } = recordingProvider({ onDeviceThrows: true });
    const result = await classifyComment(PII_COMMENT, {
      provider,
      nanoAvailability: "available",
    });

    expect(result.usedFallback).toBe(true);
    expect(cloudCalls).toHaveLength(1);
    expect(leaksRawSecrets(PII_COMMENT, cloudCalls[0].prompt)).toBe(false);
    expect(result.notice ?? "").toMatch(/Falling back/i);
  });

  it("builds the post-stream prompt from aggregated, masked data only", async () => {
    const { provider, cloudCalls } = recordingProvider();
    const result = await generateOrderSheet({
      provider,
      originalComments: [PII_COMMENT, SAFE_COMMENT],
      orders: [
        { product: "sesame oil", quantity: 2 },
        { product: "item from comment", quantity: 3, note: "contact kept on device" },
      ],
      questionCount: 1,
      spamCount: 1,
      otherCount: 0,
    });

    const generateCalls = cloudCalls.filter((c) => c.kind === "generate");
    expect(generateCalls).toHaveLength(1);
    expect(leaksRawSecrets(PII_COMMENT, generateCalls[0].prompt)).toBe(false);
    expect(generateCalls[0].prompt).not.toContain("555-123-4567");
    expect(generateCalls[0].prompt).not.toContain(PII_COMMENT);
    expect(result.prompt).toBe(generateCalls[0].prompt);
    expect(result.prompt).toContain("Aggregated live-sale totals");
  });

  it("masks a secret that slipped into a line item before the cloud generate call", async () => {
    const { provider, cloudCalls } = recordingProvider();
    const result = await generateOrderSheet({
      provider,
      originalComments: [PII_COMMENT],
      orders: [{ product: "sesame oil 555-123-4567", quantity: 1 }],
      questionCount: 0,
      spamCount: 0,
      otherCount: 0,
    });
    const generateCalls = cloudCalls.filter((c) => c.kind === "generate");
    expect(generateCalls).toHaveLength(1);
    expect(leaksRawSecrets(PII_COMMENT, generateCalls[0].prompt)).toBe(false);
    expect(generateCalls[0].prompt).not.toContain("555-123-4567");
    expect(generateCalls[0].prompt).toContain("[PHONE]");
    expect(result.prompt).toBe(generateCalls[0].prompt);
  });

  it("still allows a safe comment's exact wording on the masked fallback path", async () => {
    const { provider, cloudCalls } = recordingProvider({
      inCloudDecision: {
        intent: "order",
        is_easy: true,
        contains_private_info: false,
        route: "local",
        risk: "low",
      },
    });
    await classifyComment(SAFE_COMMENT, {
      provider,
      nanoAvailability: "unavailable",
    });
    expect(cloudCalls[0].prompt).toContain(SAFE_COMMENT);
    expect(maskPii(SAFE_COMMENT).containsPrivateInfo).toBe(false);
  });

  it("keeps independently listed fixture secrets out of the cloud classify prompt", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const data = JSON.parse(
      readFileSync(resolve(import.meta.dirname, "../data/comments-200.json"), "utf8"),
    ) as {
      comments: Array<{ text: string; labels: { contains_private_info: boolean }; secrets?: string[] }>;
    };
    const piiComments = data.comments.filter((c) => c.labels.contains_private_info);
    expect(piiComments).toHaveLength(30);
    const { provider, cloudCalls } = recordingProvider();
    for (const comment of piiComments) {
      await classifyComment(comment.text, {
        provider,
        nanoAvailability: "unavailable",
      });
      const prompt = cloudCalls.at(-1)?.prompt ?? "";
      for (const secret of comment.secrets ?? []) {
        expect(prompt, `leaked ${secret} from: ${comment.text}`).not.toContain(secret);
      }
    }
  });

  it("preserves a locally detected PII flag when the cloud classifier disagrees", async () => {
    const { provider, cloudCalls } = recordingProvider({
      inCloudDecision: {
        intent: "order",
        is_easy: true,
        contains_private_info: false,
        route: "cloud",
        risk: "low",
      },
    });
    const result = await classifyComment(PII_COMMENT, {
      provider,
      nanoAvailability: "unavailable",
    });
    expect(result.decision.contains_private_info).toBe(true);
    expect(result.decision.route).toBe("local");
    expect(leaksRawSecrets(PII_COMMENT, cloudCalls[0].prompt)).toBe(false);
  });
});
