import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { ENGINE_VERSION, PLAN_HASH_SCHEMA } from "./money";

export function sha256Hex(input: string): string {
  return bytesToHex(sha256(utf8ToBytes(input)));
}
export function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "number") {
    if (!Number.isInteger(value)) {
      throw new TypeError("canonicalJson requires integer numbers");
    }
    return JSON.stringify(value);
  }
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "undefined") return "null";
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  if (typeof value === "object") {
    const keys = Object.keys(value as object).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  throw new TypeError("unsupported canonical value");
}

export function fnv1aHex(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export type HashLot = {
  show_lot_id: string;
  product_id: string;
  position: number;
  qty: number;
  cost_snapshot: number | null;
  other_cost: number | null;
  total_cost: number | null;
  target: number | null;
  excluded: boolean;
  displayed_name: string;
  displayed_sku: string;
};

export type PlanHashInput = {
  schema_version: typeof PLAN_HASH_SCHEMA;
  engine_version: typeof ENGINE_VERSION;
  show_id: string;
  currency: string;
  platform: string;
  scheduled_at: string | null;
  fee_rule_version_id: string;
  fee_rule_content_hash: string;
  lots: HashLot[];
};

export function planHashPayload(input: Omit<PlanHashInput, "schema_version" | "engine_version">): PlanHashInput {
  const lots = input.lots
    .slice()
    .sort((a, b) => a.position - b.position || a.show_lot_id.localeCompare(b.show_lot_id));
  return {
    schema_version: PLAN_HASH_SCHEMA,
    engine_version: ENGINE_VERSION,
    show_id: input.show_id,
    currency: input.currency,
    platform: input.platform,
    scheduled_at: input.scheduled_at,
    fee_rule_version_id: input.fee_rule_version_id,
    fee_rule_content_hash: input.fee_rule_content_hash,
    lots,
  };
}

export function computePlanHash(input: Omit<PlanHashInput, "schema_version" | "engine_version">): string {
  // SHA-256 over the frozen plan-hash-v1 canonical JSON (spec v1.1.1).
  return sha256Hex(canonicalJson(planHashPayload(input)));
}
