import {
  FIXTURE_CURRENCY,
  FIXTURE_PLATFORM,
  FIXTURE_SCHEDULED_AT,
  FIXTURE_SHOW_ID,
  FIXTURE_WORKSPACE_ID,
  SYNTHETIC_PRODUCTS,
} from "../fixtures/synthetic-fixtures";
import type { StorageAdapter, WorkspaceData } from "../storage/adapter";
import { evaluateLot, type EvaluationResult } from "./evaluate";
import { DomainError, ErrorCode } from "./errors";
import { SAMPLE_FEES_V1, feeRuleApplicable, systemClock, type Clock, type FeeRuleVersion } from "./fees";
import { computePlanHash, type HashLot } from "./hash";
import { assertCan, type Permission } from "./roles";
import type {
  Actor,
  InventoryMovement,
  LossConfirmation,
  LotOutcome,
  PlanSnapshot,
  Product,
  SaleEventType,
  SaleRecord,
  Show,
  ShowLot,
  ShowSession,
} from "./types";
import { LOSS_CONFIRM_TTL_MS, WRITE_LOCK_ORDER } from "./types";

export const IDEMPOTENCY_TTL_MS = null; // MVP: no TTL

function nowIso(clock: Clock): string {
  return clock.now().toISOString();
}

function newId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}

function normalizeSku(sku: string): string {
  return sku.trim().toLowerCase();
}

function totalCost(unit: number | null, qty: number): number | null {
  if (unit === null) return null;
  return unit * qty;
}

function hashLots(lots: ShowLot[], products: Product[]): HashLot[] {
  return lots.map((lot) => {
    const product = products.find((row) => row.id === lot.product_id);
    return {
      show_lot_id: lot.id,
      product_id: lot.product_id,
      position: lot.position,
      qty: lot.qty,
      cost_snapshot: lot.cost_snapshot,
      other_cost: lot.other_cost,
      total_cost: lot.total_cost,
      target: lot.target,
      excluded: lot.excluded,
      displayed_name: product?.name ?? "",
      displayed_sku: product?.sku ?? "",
    };
  });
}

function currentHash(data: WorkspaceData, show: Show): string {
  const lots = data.lots.filter((lot) => lot.show_id === show.id);
  return computePlanHash({
    show_id: show.id,
    currency: show.currency,
    platform: show.platform,
    scheduled_at: show.scheduled_at,
    fee_rule_version_id: show.fee_rule.id,
    fee_rule_content_hash: show.fee_rule.content_hash,
    lots: hashLots(lots, data.products),
  });
}

function refreshPlanState(show: Show, data: WorkspaceData): void {
  const hash = currentHash(data, show);
  if (show.plan_state === "VERIFIED" && show.plan_hash !== hash) show.plan_state = "STALE";
  else if (show.plan_state === "CHECKED" && show.last_checked_hash !== hash) show.plan_state = "DRAFT";
  show.plan_hash = hash;
}

function includedLots(data: WorkspaceData, showId: string): ShowLot[] {
  return data.lots.filter((lot) => lot.show_id === showId && !lot.excluded).sort((a, b) => a.position - b.position);
}

function evalLot(show: Show, lot: ShowLot): EvaluationResult {
  return evaluateLot({
    cost_cents: lot.cost_snapshot,
    other_cost_cents: lot.other_cost,
    target_cents: lot.target,
    qty: lot.qty,
    excluded: lot.excluded,
    feeRule: show.fee_rule,
    scheduled_at: show.scheduled_at,
  });
}

function fingerprint(path: string, body: unknown): string {
  return `${path}::${JSON.stringify(body)}`;
}

export function seedWorkspaceData(workspace_id = FIXTURE_WORKSPACE_ID): WorkspaceData {
  const products: Product[] = SYNTHETIC_PRODUCTS.map((row) => ({
    workspace_id,
    id: row.id,
    sku: row.sku,
    name: row.name,
    category: row.category,
    default_cost: row.cost_cents,
    default_target: row.default_target_cents,
    default_other_cost: row.other_cost_cents,
    row_version: 1,
  }));
  const lots: ShowLot[] = SYNTHETIC_PRODUCTS.map((row, index) => ({
    workspace_id,
    id: `slot-${String(index + 1).padStart(2, "0")}`,
    show_id: FIXTURE_SHOW_ID,
    product_id: row.id,
    cost_snapshot: row.cost_cents,
    other_cost: row.other_cost_cents,
    total_cost: totalCost(row.cost_cents, row.qty),
    target: row.default_target_cents,
    position: index,
    qty: row.qty,
    excluded: false,
  }));
  const fee_rule: FeeRuleVersion = { ...SAMPLE_FEES_V1, workspace_id };
  const show: Show = {
    workspace_id,
    id: FIXTURE_SHOW_ID,
    title: "Saturday Vintage Drop",
    currency: FIXTURE_CURRENCY,
    platform: FIXTURE_PLATFORM,
    scheduled_at: FIXTURE_SCHEDULED_AT,
    fee_rule,
    plan_state: "DRAFT",
    revision: 1,
    plan_hash: "",
    last_verified_snapshot_id: null,
    last_checked_hash: null,
  };
  const data: WorkspaceData = {
    products,
    shows: [show],
    lots,
    snapshots: [],
    sessions: [],
    outcomes: [],
    sales: [],
    idempotency: [],
    operations: [],
    audit: [],
    feeProfiles: [fee_rule],
    planChecks: [],
    feeRuleReviews: [
      {
        workspace_id,
        id: "fre-sample-fees-v1",
        fee_rule_id: fee_rule.id,
        status: "SYNTHETIC_TEST_ONLY",
        actor: "system",
        at: FIXTURE_SCHEDULED_AT,
        note: "Canonical synthetic fixture rule",
      },
    ],
    inventoryMovements: [],
    lossConfirmations: [],
  };
  show.plan_hash = currentHash(data, show);
  return data;
}

export type LossConfirm = { confirmation_id?: string; price?: number; snapshot_id?: string };

export class LiveCartService {
  constructor(
    private readonly adapter: StorageAdapter,
    private readonly clock: Clock = systemClock,
  ) {}

  async seed(workspace_id = FIXTURE_WORKSPACE_ID): Promise<void> {
    await this.adapter.save(workspace_id, seedWorkspaceData(workspace_id));
  }

  async restore(workspace_id: string, data: WorkspaceData): Promise<void> {
    await this.adapter.save(workspace_id, data);
  }

  async load(workspace_id: string): Promise<WorkspaceData> {
    return this.adapter.load(workspace_id);
  }

  async withWrite<T>(workspace_id: string, actor: Actor, permission: Permission, fn: (data: WorkspaceData) => T): Promise<T> {
    assertWorkspaceActor(actor, workspace_id);
    assertCan(actor, permission);
    void WRITE_LOCK_ORDER;
    const run = async (tx: StorageAdapter) => {
      const data = await tx.load(workspace_id);
      const result = fn(data);
      await tx.save(workspace_id, data);
      return result;
    };
    return this.adapter.locked(workspace_id, run);
  }

  evaluateShow(data: WorkspaceData, showId: string): EvaluationResult[] {
    const show = mustShow(data, showId);
    return includedLots(data, showId).map((lot) => evalLot(show, lot));
  }

  profitSubtotal(data: WorkspaceData, showId: string): number | null {
    const rows = this.evaluateShow(data, showId);
    const known = rows.filter((row) => row.profit_cents !== null);
    if (known.length === 0) return null;
    return known.reduce((sum, row) => sum + (row.profit_cents as number), 0);
  }

  async checkPlan(actor: Actor, showId: string): Promise<WorkspaceData> {
    return this.withWrite(actor.workspace_id, actor, "verify", (data) => {
      const show = mustShow(data, showId);
      this.assertFeeApplicable(show);
      const hash = currentHash(data, show);
      show.plan_hash = hash;
      show.last_checked_hash = hash;
      show.plan_state = "CHECKED";
      const issues = includedLots(data, showId).flatMap((lot) => evalLot(show, lot).issues);
      data.planChecks.push({
        workspace_id: actor.workspace_id,
        id: newId("chk"),
        show_id: showId,
        hash,
        checked_at: nowIso(this.clock),
        actor: actor.user_id,
        issues,
      });
      audit(data, actor, "check_plan", { showId, hash }, this.clock);
      return data;
    });
  }

  async verifyPlan(actor: Actor, showId: string): Promise<PlanSnapshot> {
    return this.withWrite(actor.workspace_id, actor, "verify", (data) => {
      const show = mustShow(data, showId);
      this.assertFeeApplicable(show);
      const hash = currentHash(data, show);
      if (show.plan_state === "STALE") {
        throw new DomainError(ErrorCode.STALE_CANNOT_VERIFY_DIRECTLY, "A stale plan must be checked before it can be verified");
      }
      if (show.plan_state !== "CHECKED" || show.last_checked_hash !== hash) {
        throw new DomainError(ErrorCode.PLAN_NOT_VERIFIED, "Plan must be in CHECKED state on the current hash before verify");
      }
      const rows = includedLots(data, showId);
      if (rows.length === 0) throw new DomainError(ErrorCode.PLAN_NOT_VERIFIED, "Empty plan cannot be verified");
      for (const lot of rows) {
        if (!evalLot(show, lot).eligibility.canVerify) {
          throw new DomainError(ErrorCode.PLAN_NOT_VERIFIED, `Lot ${lot.id} is not eligible to verify`);
        }
      }
      const snapshot: PlanSnapshot = {
        workspace_id: actor.workspace_id,
        id: newId("snap"),
        show_id: showId,
        hash,
        created_at: nowIso(this.clock),
        fee_rule: structuredClone(show.fee_rule),
        lots: rows.map((lot) => ({
          workspace_id: actor.workspace_id,
          snapshot_id: "",
          show_lot_id: lot.id,
          product_id: lot.product_id,
          cost_snapshot: lot.cost_snapshot,
          other_cost: lot.other_cost,
          total_cost: lot.total_cost,
          target: lot.target,
          position: lot.position,
          qty: lot.qty,
          excluded: lot.excluded,
        })),
      };
      snapshot.lots.forEach((lot) => {
        lot.snapshot_id = snapshot.id;
      });
      data.snapshots.push(snapshot);
      show.plan_state = "VERIFIED";
      show.plan_hash = hash;
      show.last_verified_snapshot_id = snapshot.id;
      audit(data, actor, "verify_plan", { showId, snapshotId: snapshot.id }, this.clock);
      return snapshot;
    });
  }

  async patchProduct(actor: Actor, productId: string, patch: Partial<Pick<Product, "default_cost" | "default_target" | "name" | "sku">>): Promise<Product> {
    return this.withWrite(actor.workspace_id, actor, "write_plan", (data) => {
      const product = data.products.find((row) => row.id === productId);
      if (!product) throw new DomainError(ErrorCode.NOT_FOUND, "Product not found");
      const before = JSON.stringify(product);
      if (patch.sku !== undefined) {
        const sku = normalizeSku(patch.sku);
        if (data.products.some((row) => row.id !== productId && normalizeSku(row.sku) === sku)) {
          throw new DomainError(ErrorCode.DUPLICATE_SKU, "Duplicate SKU blocked");
        }
        product.sku = patch.sku.trim();
      }
      if (patch.name !== undefined) product.name = patch.name;
      if (patch.default_cost !== undefined) product.default_cost = patch.default_cost;
      if (patch.default_target !== undefined) product.default_target = patch.default_target;
      if (JSON.stringify(product) === before) return product;
      product.row_version += 1;
      for (const show of data.shows) refreshPlanState(show, data);
      return product;
    });
  }

  async syncCost(actor: Actor, showLotId: string): Promise<ShowLot> {
    return this.withWrite(actor.workspace_id, actor, "sync_cost", (data) => {
      this.assertUnsoldEditable(data, showLotId);
      const lot = mustLot(data, showLotId);
      const product = data.products.find((row) => row.id === lot.product_id);
      if (!product) throw new DomainError(ErrorCode.NOT_FOUND, "Product not found");
      const nextCost = product.default_cost;
      const nextOther = product.default_other_cost;
      if (lot.cost_snapshot === nextCost && lot.other_cost === nextOther) return lot;
      lot.cost_snapshot = nextCost;
      lot.other_cost = nextOther;
      lot.total_cost = totalCost(lot.cost_snapshot, lot.qty);
      bumpRevision(data, lot.show_id);
      return lot;
    });
  }

  async patchLot(
    actor: Actor,
    showLotId: string,
    patch: Partial<Pick<ShowLot, "target" | "cost_snapshot" | "other_cost" | "qty" | "excluded" | "position">>,
  ): Promise<ShowLot> {
    return this.withWrite(actor.workspace_id, actor, "write_plan", (data) => {
      this.assertUnsoldEditable(data, showLotId);
      const lot = mustLot(data, showLotId);
      const before = JSON.stringify(lot);
      if (patch.qty !== undefined) {
        if (!Number.isSafeInteger(patch.qty) || patch.qty <= 0) throw new DomainError(ErrorCode.QTY_INVALID, "Quantity must be a positive integer");
        lot.qty = patch.qty;
        lot.total_cost = totalCost(lot.cost_snapshot, lot.qty);
      }
      if (patch.position !== undefined) {
        if (data.lots.some((row) => row.show_id === lot.show_id && row.id !== lot.id && row.position === patch.position)) {
          throw new DomainError(ErrorCode.POSITION_CONFLICT, "Positions must be unique in a show");
        }
        lot.position = patch.position;
      }
      if (patch.target !== undefined) lot.target = patch.target;
      if (patch.cost_snapshot !== undefined) {
        lot.cost_snapshot = patch.cost_snapshot;
        lot.total_cost = totalCost(lot.cost_snapshot, lot.qty);
      }
      if (patch.other_cost !== undefined) lot.other_cost = patch.other_cost;
      if (patch.excluded !== undefined) lot.excluded = patch.excluded;
      if (JSON.stringify(lot) === before) return lot;
      bumpRevision(data, lot.show_id);
      return lot;
    });
  }

  async includeProduct(actor: Actor, showId: string, productId: string): Promise<ShowLot> {
    return this.withWrite(actor.workspace_id, actor, "write_plan", (data) => {
      mustShow(data, showId);
      const product = data.products.find((row) => row.id === productId);
      if (!product) throw new DomainError(ErrorCode.NOT_FOUND, "Product not found");
      const existing = data.lots.find((row) => row.show_id === showId && row.product_id === productId);
      if (existing) {
        this.assertUnsoldEditable(data, existing.id);
        if (!existing.excluded) return existing;
        existing.excluded = false;
        bumpRevision(data, showId);
        audit(data, actor, "include_product", { showId, productId, lotId: existing.id, restored: true }, this.clock);
        return existing;
      }
      const active = data.sessions.find((row) => isActive(row.state));
      if (active && active.state !== "PAUSED") {
        throw new DomainError(ErrorCode.SESSION_NOT_PAUSED, "Editing during a live session requires PAUSED");
      }
      const position = data.lots.filter((row) => row.show_id === showId).reduce((max, row) => Math.max(max, row.position), -1) + 1;
      const lot: ShowLot = {
        workspace_id: actor.workspace_id,
        id: newId("slot"),
        show_id: showId,
        product_id: productId,
        cost_snapshot: product.default_cost,
        other_cost: product.default_other_cost,
        total_cost: totalCost(product.default_cost, 1),
        target: product.default_target,
        position,
        qty: 1,
        excluded: false,
      };
      data.lots.push(lot);
      bumpRevision(data, showId);
      audit(data, actor, "include_product", { showId, productId, lotId: lot.id, restored: false }, this.clock);
      return lot;
    });
  }

  async startSession(actor: Actor, showId: string): Promise<ShowSession> {
    return this.withWrite(actor.workspace_id, actor, "start_session", (data) => {
      const show = mustShow(data, showId);
      this.assertFeeApplicable(show);
      if (show.plan_state !== "VERIFIED") {
        throw new DomainError(show.plan_state === "STALE" ? ErrorCode.PLAN_STALE : ErrorCode.PLAN_NOT_VERIFIED, "A verified plan is required to start a session");
      }
      if (data.sessions.some((row) => row.show_id === showId && row.state !== "CANCELLED")) {
        throw new DomainError(ErrorCode.SHOW_SESSION_EXISTS, "One session per show");
      }
      if (data.sessions.some((row) => isActive(row.state))) {
        throw new DomainError(ErrorCode.SESSION_ACTIVE_EXISTS, "One active session per workspace");
      }
      if (!show.last_verified_snapshot_id) throw new DomainError(ErrorCode.PLAN_NOT_VERIFIED, "Missing verified snapshot");
      const session: ShowSession = {
        workspace_id: actor.workspace_id,
        id: newId("sess"),
        show_id: showId,
        state: "IN_PROGRESS",
        snapshot_id: show.last_verified_snapshot_id,
        started_at: nowIso(this.clock),
        inventory: Object.fromEntries(includedLots(data, showId).map((lot) => [lot.id, lot.qty])),
      };
      data.sessions.push(session);
      for (const lot of includedLots(data, showId)) {
        data.outcomes.push({
          workspace_id: actor.workspace_id,
          session_id: session.id,
          show_lot_id: lot.id,
          state: "PENDING",
          version: 1,
        });
      }
      audit(data, actor, "start_session", { sessionId: session.id }, this.clock);
      return session;
    });
  }

  async pauseSession(actor: Actor, sessionId: string): Promise<ShowSession> {
    return this.withWrite(actor.workspace_id, actor, "start_session", (data) => {
      const session = mustSession(data, sessionId);
      if (session.state !== "IN_PROGRESS") throw new DomainError(ErrorCode.SESSION_NOT_PAUSED, "Only an in-progress session can be paused");
      session.state = "PAUSED";
      return session;
    });
  }

  async applyAndResume(actor: Actor, sessionId: string, failApply = false): Promise<ShowSession> {
    return this.withWrite(actor.workspace_id, actor, "start_session", (data) => {
      const session = mustSession(data, sessionId);
      if (session.state !== "PAUSED") throw new DomainError(ErrorCode.SESSION_NOT_PAUSED, "Resume requires a paused session");
      const show = mustShow(data, session.show_id);
      this.assertFeeApplicable(show);
      if (failApply) {
        throw new DomainError(ErrorCode.SAVE_FAILED, "Snapshot apply failed; session stays PAUSED");
      }
      if (show.plan_state !== "VERIFIED" || !show.last_verified_snapshot_id) {
        throw new DomainError(ErrorCode.PLAN_NOT_VERIFIED, "Re-verify and apply a new snapshot before resume");
      }
      session.snapshot_id = show.last_verified_snapshot_id;
      for (const lot of includedLots(data, show.id)) {
        const soldQty = data.sales
          .filter((sale) => sale.session_id === session.id && sale.show_lot_id === lot.id && sale.event_type === "SALE_RECORDED")
          .reduce((sum, sale) => sum + sale.qty, 0)
          - data.sales
            .filter((sale) => sale.session_id === session.id && sale.show_lot_id === lot.id && sale.event_type === "SALE_VOIDED")
            .reduce((sum, sale) => sum + sale.qty, 0);
        session.inventory[lot.id] = Math.max(0, lot.qty - soldQty);
      }
      session.state = "IN_PROGRESS";
      return session;
    });
  }

  async completeSession(actor: Actor, sessionId: string): Promise<ShowSession> {
    return this.withWrite(actor.workspace_id, actor, "start_session", (data) => {
      const session = mustSession(data, sessionId);
      if (!isActive(session.state)) throw new DomainError(ErrorCode.SESSION_NOT_PAUSED, "Only an active session can be completed");
      const pending = data.outcomes.filter((row) => row.session_id === sessionId && row.state === "PENDING");
      if (pending.length) throw new DomainError(ErrorCode.LOT_PENDING_UNRESOLVED, "Complete requires every pending lot to be resolved");
      session.state = "COMPLETED";
      return session;
    });
  }

  async cancelSession(actor: Actor, sessionId: string): Promise<ShowSession> {
    return this.withWrite(actor.workspace_id, actor, "cancel_session", (data) => {
      const session = mustSession(data, sessionId);
      if (data.sales.some((sale) => sale.session_id === sessionId && sale.event_type === "SALE_RECORDED")) {
        throw new DomainError(ErrorCode.CANCEL_BLOCKED_HAS_SALES, "Cancel is blocked for a session with sales");
      }
      session.state = "CANCELLED";
      return session;
    });
  }

  async recordSale(
    actor: Actor,
    sessionId: string,
    showLotId: string,
    input: {
      type: "sold" | "skip";
      price?: number | null;
      qty?: number;
      confirmLoss?: LossConfirm | null;
      idempotencyKey?: string;
      path?: string;
    },
  ): Promise<SaleRecord | { skipped: true; outcome: LotOutcome }> {
    return this.idempotent(actor, "record_sale", input.idempotencyKey, input.path ?? "/sales", input, (data) => {
      const session = mustSession(data, sessionId);
      if (!isActive(session.state)) throw new DomainError(ErrorCode.SESSION_NOT_PAUSED, "Sales require an active session");
      const show = mustShow(data, session.show_id);
      const lot = mustLot(data, showLotId);
      const outcome = data.outcomes.find((row) => row.session_id === sessionId && row.show_lot_id === showLotId);
      if (!outcome) throw new DomainError(ErrorCode.NOT_FOUND, "Lot outcome missing");
      if (data.sales.some((sale) => sale.session_id === sessionId && sale.show_lot_id === showLotId && sale.event_type === "SALE_RECORDED") && input.type === "sold") {
        throw new DomainError(ErrorCode.IDEMPOTENCY_CONFLICT, "LotOutcome UNIQUE(session_id, show_lot_id) already has a sale");
      }
      if (outcome.state === "VOIDED") throw new DomainError(ErrorCode.VOIDED_CANNOT_RESELL, "A voided lot never returns to sold");
      if (input.type === "skip") {
        if (outcome.state === "SOLD") throw new DomainError(ErrorCode.LOT_SOLD_IMMUTABLE, "Sold lots cannot be skipped");
        outcome.state = "SKIPPED";
        outcome.version += 1;
        return { skipped: true as const, outcome };
      }
      const ev = evalLot(show, lot);
      const price = input.price ?? lot.target;
      if (price === null) throw new DomainError(ErrorCode.MISSING_DATA, "Sale price is required");
      const soldEval = evaluateLot({
        cost_cents: lot.cost_snapshot,
        other_cost_cents: lot.other_cost,
        target_cents: price,
        qty: lot.qty,
        feeRule: show.fee_rule,
        scheduled_at: show.scheduled_at,
      });
      if (soldEval.eligibility.requiresLossConfirm) {
        this.consumeLossConfirmation(data, actor, session, lot, outcome, price, input.confirmLoss ?? null);
      }
      const saleQty = input.qty ?? lot.qty;
      if (!Number.isSafeInteger(saleQty) || saleQty <= 0) throw new DomainError(ErrorCode.QTY_INVALID, "Sale qty must be a positive integer");
      const available = session.inventory[showLotId] ?? lot.qty;
      if (saleQty > available) throw new DomainError(ErrorCode.QTY_INVALID, "Sale qty exceeds remaining inventory");
      const record: SaleRecord = {
        workspace_id: actor.workspace_id,
        id: newId("sale"),
        session_id: sessionId,
        show_lot_id: showLotId,
        event_type: "SALE_RECORDED",
        qty: saleQty,
        currency: show.currency,
        recorded_price: price,
        cost_snapshot: lot.cost_snapshot,
        other_cost_snapshot: lot.other_cost,
        estimated_profit: soldEval.profit_cents,
        confirmed_profit: null,
        fee_rule_version_id: show.fee_rule.id,
        plan_snapshot_id: session.snapshot_id,
        actor: actor.user_id,
        reason: null,
        current_record_id: null,
        expectedOutcomeVersion: outcome.version,
        recorded_at: nowIso(this.clock),
      };
      data.sales.push(record);
      session.inventory[showLotId] = available - saleQty;
      moveInventory(data, actor, sessionId, showLotId, "SALE_DEBIT", saleQty, record.id, this.clock);
      outcome.state = session.inventory[showLotId] === 0 ? "SOLD" : "PENDING";
      outcome.version += 1;
      ev.eligibility.canSell;
      return record;
    });
  }

  async correctSale(
    actor: Actor,
    input: {
      event_type: Exclude<SaleEventType, "SALE_RECORDED">;
      current_record_id: string;
      reason: string;
      expectedOutcomeVersion: number;
      price?: number;
      actual_cost?: number;
      actual_fee?: number;
    },
  ): Promise<SaleRecord> {
    return this.withWrite(actor.workspace_id, actor, "correct_sale", (data) => {
      if (!input.current_record_id || !input.reason || !actor.user_id || !Number.isSafeInteger(input.expectedOutcomeVersion)) {
        throw new DomainError(ErrorCode.INVALID_INPUT, "Corrections require current_record_id, reason, actor, and expectedOutcomeVersion");
      }
      const current = data.sales.find((row) => row.id === input.current_record_id);
      if (!current) throw new DomainError(ErrorCode.NOT_FOUND, "Current sale record not found");
      const outcome = data.outcomes.find((row) => row.session_id === current.session_id && row.show_lot_id === current.show_lot_id);
      if (!outcome) throw new DomainError(ErrorCode.NOT_FOUND, "Outcome not found");
      if (outcome.version !== input.expectedOutcomeVersion) {
        throw new DomainError(ErrorCode.OUTCOME_VERSION_CONFLICT, "expectedOutcomeVersion does not match");
      }
      const session = mustSession(data, current.session_id);
      const record: SaleRecord = {
        ...current,
        id: newId("sale"),
        event_type: input.event_type,
        current_record_id: current.id,
        actor: actor.user_id,
        reason: input.reason,
        expectedOutcomeVersion: input.expectedOutcomeVersion,
        recorded_at: nowIso(this.clock),
        recorded_price: input.price ?? current.recorded_price,
        confirmed_profit: null,
      };
      if (input.event_type === "PRICE_CORRECTED") {
        // no inventory change
      } else if (input.event_type === "ACTUAL_COST_CONFIRMED") {
        if (input.actual_cost === undefined || input.actual_fee === undefined) {
          record.confirmed_profit = null;
        } else if (record.recorded_price !== null) {
          record.cost_snapshot = input.actual_cost;
          record.confirmed_profit = record.recorded_price - input.actual_cost - (record.other_cost_snapshot ?? 0) - input.actual_fee;
        }
      } else if (input.event_type === "SALE_VOIDED") {
        if (outcome.state === "VOIDED") throw new DomainError(ErrorCode.LOT_VOIDED, "A voided lot never returns to sold");
        session.inventory[current.show_lot_id] = (session.inventory[current.show_lot_id] ?? 0) + current.qty;
        outcome.state = "VOIDED";
        moveInventory(data, actor, current.session_id, current.show_lot_id, "VOID_RESTORE", current.qty, record.id, this.clock);
      }
      data.sales.push(record);
      outcome.version += 1;
      return record;
    });
  }

  async confirmCosts(actor: Actor, recordId: string, actual_cost: number, actual_fee: number, expectedOutcomeVersion: number, reason: string): Promise<SaleRecord> {
    return this.correctSale(actor, {
      event_type: "ACTUAL_COST_CONFIRMED",
      current_record_id: recordId,
      actual_cost,
      actual_fee,
      expectedOutcomeVersion,
      reason,
    });
  }

  async skipToPending(actor: Actor, sessionId: string, showLotId: string): Promise<LotOutcome> {
    return this.withWrite(actor.workspace_id, actor, "record_sale", (data) => {
      const outcome = data.outcomes.find((row) => row.session_id === sessionId && row.show_lot_id === showLotId);
      if (!outcome) throw new DomainError(ErrorCode.NOT_FOUND, "Outcome not found");
      if (outcome.state !== "SKIPPED") throw new DomainError(ErrorCode.INVALID_INPUT, "Only SKIPPED lots can return to PENDING");
      outcome.state = "PENDING";
      outcome.version += 1;
      return outcome;
    });
  }

  async getOperation(actor: Actor, operationId: string): Promise<{ id: string; status: string; result: unknown } | null> {
    assertCan(actor, "read");
    const data = await this.adapter.load(actor.workspace_id);
    return data.operations.find((row) => row.id === operationId) ?? null;
  }

  /** Domain equivalent of GET /operations/{type}/{key}. */
  async getOperationByTypeAndKey(actor: Actor, type: string, key: string) {
    assertCan(actor, "read");
    const data = await this.adapter.load(actor.workspace_id);
    const rec = data.idempotency.find(
      (row) => row.workspace_id === actor.workspace_id && row.user_id === actor.user_id && row.operation === type && row.key === key,
    );
    if (!rec) return null;
    if (rec.access_revoked) throw new DomainError(ErrorCode.ACCESS_REVOKED, "Replay blocked after access was revoked");
    if (rec.status === "in_flight") throw new DomainError(ErrorCode.REQUEST_IN_PROGRESS, "A matching request is already in flight");
    return { type, key, operation_id: rec.operation_id, status: rec.status, result: rec.result, fingerprint: rec.fingerprint };
  }

  async issueLossConfirmation(
    actor: Actor,
    sessionId: string,
    showLotId: string,
    price: number,
  ): Promise<LossConfirmation> {
    return this.withWrite(actor.workspace_id, actor, "record_sale", (data) => {
      const session = mustSession(data, sessionId);
      const show = mustShow(data, session.show_id);
      const lot = mustLot(data, showLotId);
      const outcome = data.outcomes.find((row) => row.session_id === sessionId && row.show_lot_id === showLotId);
      if (!outcome) throw new DomainError(ErrorCode.NOT_FOUND, "Lot outcome missing");
      const ev = evaluateLot({
        cost_cents: lot.cost_snapshot,
        other_cost_cents: lot.other_cost,
        target_cents: price,
        qty: lot.qty,
        feeRule: show.fee_rule,
        scheduled_at: show.scheduled_at,
      });
      if (!ev.eligibility.requiresLossConfirm) {
        throw new DomainError(ErrorCode.INVALID_INPUT, "Loss confirmation is only issued when the price is strictly below BEP");
      }
      if (actor.role !== "Owner") {
        throw new DomainError(ErrorCode.OBSERVED_EXCEPTION_FORBIDDEN, "Observed-exception sales are Owner-only");
      }
      const issued = nowIso(this.clock);
      const expires = new Date(this.clock.now().getTime() + LOSS_CONFIRM_TTL_MS).toISOString();
      const row: LossConfirmation = {
        workspace_id: actor.workspace_id,
        id: newId("loss"),
        session_id: sessionId,
        show_lot_id: showLotId,
        price,
        snapshot_id: session.snapshot_id,
        plan_revision: show.revision,
        outcome_version: outcome.version,
        issued_at: issued,
        expires_at: expires,
        used: false,
      };
      data.lossConfirmations.push(row);
      return row;
    });
  }

  private consumeLossConfirmation(
    data: WorkspaceData,
    actor: Actor,
    session: ShowSession,
    lot: ShowLot,
    outcome: LotOutcome,
    price: number,
    confirm: LossConfirm | null,
  ): void {
    if (!confirm || !confirm.confirmation_id) {
      throw new DomainError(ErrorCode.LOSS_CONFIRMATION_REQUIRED, "Selling strictly below BEP requires a server-issued confirmation id");
    }
    const row = data.lossConfirmations.find((item) => item.id === confirm.confirmation_id);
    if (!row) throw new DomainError(ErrorCode.LOSS_CONFIRMATION_REQUIRED, "Unknown loss confirmation id");
    if (row.used) throw new DomainError(ErrorCode.LOSS_CONFIRMATION_MISMATCH, "Loss confirmation already used");
    const now = this.clock.now().getTime();
    if (now >= Date.parse(row.expires_at)) {
      throw new DomainError(ErrorCode.LOSS_CONFIRMATION_EXPIRED, "Loss confirmation has expired");
    }
    const show = mustShow(data, session.show_id);
    if (
      row.workspace_id !== actor.workspace_id ||
      row.session_id !== session.id ||
      row.show_lot_id !== lot.id ||
      row.price !== price ||
      row.snapshot_id !== session.snapshot_id ||
      row.plan_revision !== show.revision ||
      row.outcome_version !== outcome.version
    ) {
      throw new DomainError(ErrorCode.LOSS_CONFIRMATION_MISMATCH, "Loss confirmation must match the price, snapshot, and versions");
    }
    row.used = true;
  }

  async listFeeProfiles(actor: Actor): Promise<FeeRuleVersion[]> {
    assertCan(actor, "read");
    const data = await this.adapter.load(actor.workspace_id);
    return data.feeProfiles.filter((row) => row.verification_status === "SYNTHETIC_TEST_ONLY");
  }

  async revokeAccess(actor: Actor, key: string): Promise<void> {
    await this.withWrite(actor.workspace_id, actor, "cancel_session", (data) => {
      for (const row of data.idempotency) {
        if (row.key === key && row.user_id === actor.user_id) row.access_revoked = true;
      }
    });
  }

  private assertFeeApplicable(show: Show): void {
    if (!feeRuleApplicable(show.fee_rule, show.scheduled_at)) {
      throw new DomainError(ErrorCode.FEE_RULE_EXPIRED, "Fee rule is not applicable at scheduled_at");
    }
  }

  private assertUnsoldEditable(data: WorkspaceData, showLotId: string): void {
    const active = data.sessions.find((row) => isActive(row.state));
    if (!active) return;
    if (active.state !== "PAUSED") {
      throw new DomainError(ErrorCode.SESSION_NOT_PAUSED, "Editing during a live session requires PAUSED");
    }
    const outcome = data.outcomes.find((row) => row.session_id === active.id && row.show_lot_id === showLotId);
    if (outcome?.state === "SOLD") {
      throw new DomainError(ErrorCode.LOT_SOLD_IMMUTABLE, "Sold lots cannot be edited or excluded");
    }
  }

  private async idempotent<T>(
    actor: Actor,
    permission: Permission,
    key: string | undefined,
    path: string,
    body: unknown,
    fn: (data: WorkspaceData) => T,
  ): Promise<T> {
    assertWorkspaceActor(actor, actor.workspace_id);
    assertCan(actor, permission);
    return this.adapter.locked(actor.workspace_id, async (tx) => {
      const data = await tx.load(actor.workspace_id);
      const opId = newId("op");
      if (key) {
        const existing = data.idempotency.find(
          (row) => row.workspace_id === actor.workspace_id && row.user_id === actor.user_id && row.operation === permission && row.key === key,
        );
        const fp = fingerprint(path, body);
        if (existing) {
          if (existing.access_revoked) throw new DomainError(ErrorCode.ACCESS_REVOKED, "Replay blocked after access was revoked");
          if (existing.status === "in_flight") {
            throw new DomainError(ErrorCode.REQUEST_IN_PROGRESS, "A matching request is already in flight");
          }
          if (existing.fingerprint !== fp) {
            throw new DomainError(ErrorCode.IDEMPOTENCY_CONFLICT, "Same idempotency key with a different body");
          }
          return existing.result as T;
        }
        data.idempotency.push({
          workspace_id: actor.workspace_id,
          user_id: actor.user_id,
          operation: permission,
          key,
          fingerprint: fp,
          path,
          status: "in_flight",
          result: null,
          operation_id: opId,
          expires_at: Number.MAX_SAFE_INTEGER,
          access_revoked: false,
        });
        data.operations.push({
          workspace_id: actor.workspace_id,
          id: opId,
          user_id: actor.user_id,
          operation: permission,
          status: "in_flight",
          result: null,
          created_at: Date.now(),
        });
        await tx.save(actor.workspace_id, data);
      }
      try {
        const result = fn(data);
        if (key) {
          const rec = data.idempotency.find((row) => row.key === key && row.user_id === actor.user_id && row.operation === permission);
          if (rec) {
            rec.status = "completed";
            rec.result = result;
          }
          const op = data.operations.find((row) => row.id === opId);
          if (op) {
            op.status = "completed";
            op.result = result;
          }
        }
        await tx.save(actor.workspace_id, data);
        return result;
      } catch (error) {
        throw error;
      }
    });
  }
}

function isActive(state: ShowSession["state"]): boolean {
  return state === "IN_PROGRESS" || state === "PAUSED";
}

function mustShow(data: WorkspaceData, showId: string): Show {
  const show = data.shows.find((row) => row.id === showId);
  if (!show) throw new DomainError(ErrorCode.NOT_FOUND, "Show not found");
  return show;
}

function mustLot(data: WorkspaceData, id: string): ShowLot {
  const lot = data.lots.find((row) => row.id === id);
  if (!lot) throw new DomainError(ErrorCode.NOT_FOUND, "Lot not found");
  return lot;
}

function mustSession(data: WorkspaceData, id: string): ShowSession {
  const session = data.sessions.find((row) => row.id === id);
  if (!session) throw new DomainError(ErrorCode.NOT_FOUND, "Session not found");
  return session;
}

function bumpRevision(data: WorkspaceData, showId: string): void {
  const show = mustShow(data, showId);
  show.revision += 1;
  refreshPlanState(show, data);
}

function audit(data: WorkspaceData, actor: Actor, action: string, payload: unknown, clock: Clock): void {
  data.audit.push({
    workspace_id: actor.workspace_id,
    id: newId("aud"),
    at: nowIso(clock),
    actor: actor.user_id,
    action,
    payload,
  });
}

function moveInventory(
  data: WorkspaceData,
  actor: Actor,
  session_id: string,
  show_lot_id: string,
  type: InventoryMovement["type"],
  qty: number,
  sale_record_id: string | null,
  clock: Clock,
): void {
  data.inventoryMovements.push({
    workspace_id: actor.workspace_id,
    id: newId("inv"),
    session_id,
    show_lot_id,
    type,
    qty,
    at: nowIso(clock),
    actor: actor.user_id,
    sale_record_id,
  });
}

function assertWorkspaceActor(actor: Actor, workspace_id: string): void {
  if (actor.workspace_id !== workspace_id) {
    throw new DomainError(ErrorCode.WORKSPACE_MISMATCH, "Actor workspace does not match");
  }
}

export { isActive };
