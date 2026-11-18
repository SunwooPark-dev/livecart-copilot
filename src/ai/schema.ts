import type { Decision } from "../types";
import { INTENTS, ROUTES, RISKS } from "../types";

/**
 * Decision JSON schema used for both on-device and in-cloud structured output.
 * Official hybrid pattern (plain JSON schema):
 * https://firebase.google.com/docs/ai-logic/hybrid/web/generate-structured-output
 * - inCloudParams.generationConfig.responseMimeType = "application/json"
 * - inCloudParams.generationConfig.responseSchema = DECISION_SCHEMA
 * - onDeviceParams.promptOptions.responseConstraint = DECISION_SCHEMA
 */
export const DECISION_SCHEMA = {
  type: "object",
  properties: {
    intent: { type: "string", enum: [...INTENTS] },
    is_easy: { type: "boolean" },
    contains_private_info: { type: "boolean" },
    route: { type: "string", enum: [...ROUTES] },
    risk: { type: "string", enum: [...RISKS] },
  },
  required: ["intent", "is_easy", "contains_private_info", "route", "risk"],
  additionalProperties: false,
};

export function parseDecision(raw: string): Decision {
  const value: unknown = JSON.parse(extractJson(raw));
  if (!isDecision(value)) {
    throw new Error("Model output did not match the decision schema");
  }
  return value;
}

export function isDecision(value: unknown): value is Decision {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    INTENTS.includes(v.intent as Decision["intent"]) &&
    typeof v.is_easy === "boolean" &&
    typeof v.contains_private_info === "boolean" &&
    ROUTES.includes(v.route as Decision["route"]) &&
    RISKS.includes(v.risk as Decision["risk"]) &&
    Object.keys(v).every((k) => k in DECISION_SCHEMA.properties)
  );
}

function extractJson(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) return trimmed;
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) return trimmed.slice(start, end + 1);
  return trimmed;
}
