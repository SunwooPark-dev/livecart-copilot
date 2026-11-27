import { getGenerativeModel, InferenceMode, type AI, type SchemaRequest } from "firebase/ai";
import { CLOUD_MODEL } from "../config/firebase";
import type { RouterProvider } from "../types";
import { DEFAULT_TIMEOUT_MS, withTimeout, wrapRouterProvider, type CloudGuardOptions } from "./cloudGuard";
import { ROUTER_SYSTEM_PROMPT } from "./prompts";
import { normalizeInferenceSource } from "./router";
import { CLOUD_DECISION_SCHEMA, DECISION_SCHEMA } from "./schema";

/**
 * Real Firebase AI Logic provider. Model construction matches the official
 * hybrid structured-output sample (inCloudParams + onDeviceParams together).
 */
export function createFirebaseProvider(ai: AI, options?: CloudGuardOptions): RouterProvider {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const structuredCloud = {
    model: CLOUD_MODEL,
    systemInstruction: ROUTER_SYSTEM_PROMPT,
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: CLOUD_DECISION_SCHEMA as SchemaRequest,
    },
  };

  const onDeviceParams = {
    promptOptions: { responseConstraint: DECISION_SCHEMA as SchemaRequest },
    createOptions: {
      initialPrompts: [
        {
          role: "system" as const,
          content: [{ type: "text" as const, value: ROUTER_SYSTEM_PROMPT }],
        },
      ],
    },
  };

  const routerOnDevice = getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_ON_DEVICE,
    inCloudParams: structuredCloud,
    onDeviceParams,
  });

  const routerInCloud = getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_IN_CLOUD,
    inCloudParams: structuredCloud,
  });

  const generator = getGenerativeModel(ai, {
    mode: InferenceMode.PREFER_ON_DEVICE,
    inCloudParams: { model: CLOUD_MODEL },
    onDeviceParams: {
      createOptions: {
        initialPrompts: [
          {
            role: "system" as const,
            content: [
              {
                type: "text" as const,
                value: "Write a concise post-stream order sheet from aggregated, masked data only.",
              },
            ],
          },
        ],
      },
    },
  });

  const raw: RouterProvider = {
    async classifyOnDevice(prompt) {
      const result = await withTimeout(routerOnDevice.generateContent(prompt), timeoutMs);
      return {
        rawText: result.response.text(),
        inferenceSource: normalizeInferenceSource(result.response.inferenceSource) || "ON_DEVICE",
      };
    },
    async classifyInCloud(prompt) {
      const result = await routerInCloud.generateContent(prompt);
      return {
        rawText: result.response.text(),
        inferenceSource: normalizeInferenceSource(result.response.inferenceSource) || "IN_CLOUD",
      };
    },
    async generatePreferOnDevice(prompt) {
      const result = await generator.generateContent(prompt);
      return {
        rawText: result.response.text(),
        inferenceSource: normalizeInferenceSource(result.response.inferenceSource),
      };
    },
    async initializeDeviceModel(onProgress) {
      // Official: call after a user gesture, before the first on-device request.
      await routerOnDevice.initializeDeviceModel((fraction) => {
        onProgress?.(fraction);
      });
    },
  };

  // Limiter, retry, and breaker wrap cloud methods only. On-device already timed out above.
  return wrapRouterProvider(raw, options);
}
