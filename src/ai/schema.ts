import type { Decision } from "../types";
import { INTENTS, ROUTES, RISKS } from "../types";

/**
 * Shared property map for the decision JSON.
 * Official hybrid structured-output pattern:
 * https://firebase.google.com/docs/ai-logic/hybrid/web/generate-structured-output
 */
export const DECISION_PROPERTIES = {
  intent: { type: "string", enum: [...INTENTS] },
  is_easy: { type: "boolean" },
  contains_private_info: { type: "boolean" },
  route: { type: "string", enum: [...ROUTES] },
  risk: { type: "string", enum: [...RISKS] },
};

const DECISION_REQUIRED = ["intent", "is_easy", "contains_private_info", "route", "risk"];

/**
 * On-device Prompt API constraint (`responseConstraint`).
 * `additionalProperties` is valid here and is kept so Nano stays strict.
 */
export const DECISION_SCHEMA = {
  type: "object",
  properties: DECISION_PROPERTIES,
  required: [...DECISION_REQUIRED],
  additionalProperties: false,
};

/**
 * Cloud `responseSchema` for the Gemini Developer API (OpenAPI 3.0 subset).
 * Do not send `additionalProperties` — the backend rejects it with HTTP 400
 * ("Unknown name additionalProperties at generation_config.response_schema").
 *
 * Supported schema fields include: enum, items, maxItems, nullable,
 * properties, required (and type). See:
 * https://firebase.google.com/docs/ai-logic/generate-structured-output
 * https://firebase.google.com/docs/reference/js/ai.schemarequest
 *
 * Extra keys are still rejected by `isDecision` after parse.
 */
export const CLOUD_DECISION_SCHEMA = {
  type: "object",
  properties: DECISION_PROPERTIES,
  required: [...DECISION_REQUIRED],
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
    Object.keys(v).every((k) => k in DECISION_PROPERTIES)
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
