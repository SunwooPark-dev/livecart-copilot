import type { FeeRuleVersion } from "./fees";

export type PlanState = "DRAFT" | "CHECKED" | "VERIFIED" | "STALE";
export type SessionState = "SCHEDULED" | "IN_PROGRESS" | "PAUSED" | "COMPLETED" | "CANCELLED";
export type LotOutcomeState = "PENDING" | "SOLD" | "SKIPPED" | "SOLD_REVIEW_REQUIRED" | "VOIDED";
export type SaleEventType = "SALE_RECORDED" | "PRICE_CORRECTED" | "ACTUAL_COST_CONFIRMED" | "SALE_VOIDED";
export type Role = "Owner" | "Operator" | "Viewer";
export type SaveUiState = "Unsaved" | "Saving" | "Saved" | "Save failed" | "Save outcome unknown";

export type Product = {
  workspace_id: string;
  id: string;
  sku: string;
  name: string;
  category: string;
  default_cost: number | null;
  default_target: number | null;
  default_other_cost: number | null;
  row_version: number;
};

export type Show = {
  workspace_id: string;
  id: string;
  title: string;
  currency: string;
  platform: string;
  scheduled_at: string;
  fee_rule: FeeRuleVersion;
  plan_state: PlanState;
  revision: number;
  plan_hash: string;
  last_verified_snapshot_id: string | null;
  last_checked_hash: string | null;
};

export type ShowLot = {
  workspace_id: string;
  id: string;
  show_id: string;
  product_id: string;
  cost_snapshot: number | null;
  other_cost: number | null;
  total_cost: number | null;
  target: number | null;
  position: number;
  qty: number;
  excluded: boolean;
};

export type PlanSnapshot = {
  workspace_id: string;
  id: string;
  show_id: string;
  hash: string;
  created_at: string;
  fee_rule: FeeRuleVersion;
  lots: PlanSnapshotLot[];
};

export type PlanSnapshotLot = {
  workspace_id: string;
  snapshot_id: string;
  show_lot_id: string;
  product_id: string;
  cost_snapshot: number | null;
  other_cost: number | null;
  total_cost: number | null;
  target: number | null;
  position: number;
  qty: number;
  excluded: boolean;
};

export type ShowSession = {
  workspace_id: string;
  id: string;
  show_id: string;
  state: SessionState;
  snapshot_id: string;
  started_at: string | null;
  inventory: Record<string, number>;
};

export type LotOutcome = {
  workspace_id: string;
  session_id: string;
  show_lot_id: string;
  state: LotOutcomeState;
  version: number;
};

export type SaleRecord = {
  workspace_id: string;
  id: string;
  session_id: string;
  show_lot_id: string;
  event_type: SaleEventType;
  qty: number;
  currency: string;
  recorded_price: number | null;
  cost_snapshot: number | null;
  other_cost_snapshot: number | null;
  estimated_profit: number | null;
  confirmed_profit: number | null;
  fee_rule_version_id: string;
  plan_snapshot_id: string;
  actor: string;
  reason: string | null;
  current_record_id: string | null;
  expectedOutcomeVersion: number | null;
  recorded_at: string;
};

export type IdempotencyRecord = {
  workspace_id: string;
  user_id: string;
  operation: string;
  key: string;
  fingerprint: string;
  path: string;
  status: "in_flight" | "completed" | "expired";
  result: unknown;
  operation_id: string;
  expires_at: number;
  access_revoked: boolean;
};

export type OperationRecord = {
  workspace_id: string;
  id: string;
  user_id: string;
  operation: string;
  status: "in_flight" | "completed" | "failed";
  result: unknown;
  created_at: number;
};

export type AuditEvent = {
  workspace_id: string;
  id: string;
  at: string;
  actor: string;
  action: string;
  payload: unknown;
};

export type Actor = {
  workspace_id: string;
  user_id: string;
  role: Role;
};


export type PlanCheck = {
  workspace_id: string;
  id: string;
  show_id: string;
  hash: string;
  checked_at: string;
  actor: string;
  issues: { code: string; message: string }[];
};

export type FeeRuleReviewEvent = {
  workspace_id: string;
  id: string;
  fee_rule_id: string;
  status: "SYNTHETIC_TEST_ONLY" | "UNVERIFIED" | "VERIFIED" | "REVOKED";
  actor: string;
  at: string;
  note?: string;
};

export type InventoryMovement = {
  workspace_id: string;
  id: string;
  session_id: string;
  show_lot_id: string;
  type: "SALE_DEBIT" | "VOID_RESTORE" | "MANUAL_ADJUSTMENT";
  qty: number;
  at: string;
  actor: string;
  sale_record_id: string | null;
};

export type LossConfirmation = {
  workspace_id: string;
  id: string;
  session_id: string;
  show_lot_id: string;
  price: number;
  snapshot_id: string;
  plan_revision: number;
  outcome_version: number;
  issued_at: string;
  expires_at: string;
  used: boolean;
};

export const WRITE_LOCK_ORDER = [
  "workspace",
  "fee_rules",
  "show_plan",
  "products",
  "lots",
  "snapshots_checks",
  "session",
  "outcomes",
  "inventory_movements",
  "sale_records",
  "idempotency_operations",
  "audit",
] as const;

export const LOSS_CONFIRM_TTL_MS = 5 * 60 * 1000;
