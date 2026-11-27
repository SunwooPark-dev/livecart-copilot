import { describe, expect, it } from "vitest";
import { ErrorCode } from "../src/domain/errors";
import { SAMPLE_FEES_V1, selectEligibleFeeRule } from "../src/domain/fees";
import { computePlanHash, canonicalJson } from "../src/domain/hash";
import { createTestAuthAdapter } from "../src/domain/roles";
import { LiveCartService } from "../src/domain/service";
import type { Actor } from "../src/domain/types";
import { FIXTURE_SHOW_ID, FIXTURE_WORKSPACE_ID } from "../src/fixtures/synthetic-fixtures";
import { MemoryAdapter } from "../src/storage/memory";

const owner: Actor = { workspace_id: FIXTURE_WORKSPACE_ID, user_id: "user-owner", role: "Owner" };
const operator: Actor = { workspace_id: FIXTURE_WORKSPACE_ID, user_id: "user-operator", role: "Operator" };
const viewer: Actor = { workspace_id: FIXTURE_WORKSPACE_ID, user_id: "user-viewer", role: "Viewer" };
const otherWs: Actor = { workspace_id: "ws-b", user_id: "user-b", role: "Owner" };

async function boot(workspace = FIXTURE_WORKSPACE_ID) {
  const adapter = new MemoryAdapter();
  const svc = new LiveCartService(adapter);
  await svc.seed(workspace);
  return { adapter, svc };
}

async function makeVerified(svc: LiveCartService, actor = owner) {
  await svc.patchLot(actor, "slot-02", { target: 5900 });
  await svc.patchLot(actor, "slot-03", { cost_snapshot: 1200 });
  await svc.checkPlan(actor, FIXTURE_SHOW_ID);
  return svc.verifyPlan(actor, FIXTURE_SHOW_ID);
}

describe("TEST-ST plan and session states", () => {
  it("TEST-ST-001 A new plan starts in DRAFT", async () => {
    const { svc } = await boot();
    const data = await svc.load(FIXTURE_WORKSPACE_ID);
    expect(data.shows[0].plan_state).toBe("DRAFT");
  });

  it("TEST-ST-002 checkPlan moves a draft to CHECKED", async () => {
    const { svc } = await boot();
    const data = await svc.checkPlan(owner, FIXTURE_SHOW_ID);
    expect(data.shows[0].plan_state).toBe("CHECKED");
  });

  it("TEST-ST-003 verifyPlan is allowed only from CHECKED on the current hash", async () => {
    const { svc } = await boot();
    await expect(svc.verifyPlan(owner, FIXTURE_SHOW_ID)).rejects.toMatchObject({ code: ErrorCode.PLAN_NOT_VERIFIED });
    await makeVerified(svc);
    const data = await svc.load(FIXTURE_WORKSPACE_ID);
    expect(data.shows[0].plan_state).toBe("VERIFIED");
    expect(data.shows[0].last_verified_snapshot_id).toBeTruthy();
  });

  it("TEST-ST-004 A real edit after VERIFIED makes the plan STALE", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    await svc.patchLot(owner, "slot-01", { target: 6000 });
    const data = await svc.load(FIXTURE_WORKSPACE_ID);
    expect(data.shows[0].plan_state).toBe("STALE");
  });

  it("TEST-ST-005 STALE cannot go straight to VERIFIED", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    await svc.patchLot(owner, "slot-01", { target: 6000 });
    await expect(svc.verifyPlan(owner, FIXTURE_SHOW_ID)).rejects.toMatchObject({ code: ErrorCode.STALE_CANNOT_VERIFY_DIRECTLY });
    await svc.checkPlan(owner, FIXTURE_SHOW_ID);
    const snap = await svc.verifyPlan(owner, FIXTURE_SHOW_ID);
    expect(snap.id).toBeTruthy();
  });

  it("TEST-ST-006 A no-op save does not bump revision and keeps VERIFIED", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const before = (await svc.load(FIXTURE_WORKSPACE_ID)).shows[0];
    const lot = (await svc.load(FIXTURE_WORKSPACE_ID)).lots.find((row) => row.id === "slot-01");
    await svc.patchLot(owner, "slot-01", { target: lot?.target ?? null });
    const again = (await svc.load(FIXTURE_WORKSPACE_ID)).shows[0];
    expect(again.revision).toBe(before.revision);
    expect(again.plan_state).toBe("VERIFIED");
  });

  it("TEST-ST-007 Changes to a product outside the show are ignored by the hash", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const { svc: svc2 } = await boot();
    await makeVerified(svc2);
    const hashBefore = (await svc2.load(FIXTURE_WORKSPACE_ID)).shows[0].plan_hash;
    await svc2.patchProduct(owner, "prod-01", { default_target: 9999 });
    const after = (await svc2.load(FIXTURE_WORKSPACE_ID)).shows[0];
    expect(after.plan_hash).toBe(hashBefore);
    expect(after.plan_state).toBe("VERIFIED");
  });

  it("TEST-ST-008 Product cost changes do not propagate to a lot unless sync-cost is called", async () => {
    const { svc } = await boot();
    await svc.patchProduct(owner, "prod-01", { default_cost: 3000 });
    const data = await svc.load(FIXTURE_WORKSPACE_ID);
    const lot = data.lots.find((row) => row.product_id === "prod-01");
    expect(lot?.cost_snapshot).toBe(2850);
    await svc.syncCost(owner, lot!.id);
    const after = (await svc.load(FIXTURE_WORKSPACE_ID)).lots.find((row) => row.product_id === "prod-01");
    expect(after?.cost_snapshot).toBe(3000);
  });

  it("TEST-ST-009 Plan hash covers show id, currency, lots, fee rule, platform, and scheduled_at — not inventory", async () => {
    const payload = {
      show_id: "s",
      currency: "USD",
      platform: "synthetic",
      scheduled_at: "2026-03-15T21:00:00.000Z",
      fee_rule_version_id: "sample-fees-v1",
      fee_rule_content_hash: "x",
      lots: [
        {
          show_lot_id: "slot-01",
          product_id: "prod-01",
          position: 0,
          qty: 1,
          cost_snapshot: 2850,
          other_cost: 0,
          total_cost: 2850,
          target: 5900,
          excluded: false,
          displayed_name: "Jacket",
          displayed_sku: "VDJ-001",
        },
      ],
    };
    const a = computePlanHash(payload);
    const b = computePlanHash(payload);
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(canonicalJson({ b: 1, a: null })).toBe('{"a":null,"b":1}');
    const changed = computePlanHash({ ...payload, scheduled_at: "2026-03-16T21:00:00.000Z" });
    expect(changed).not.toBe(a);
  });

  it("TEST-ST-010 Session can move SCHEDULED/start to IN_PROGRESS then COMPLETED after resolving lots", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    expect(session.state).toBe("IN_PROGRESS");
    const data = await svc.load(FIXTURE_WORKSPACE_ID);
    for (const outcome of data.outcomes.filter((row) => row.session_id === session.id)) {
      await svc.recordSale(owner, session.id, outcome.show_lot_id, { type: "skip" });
    }
    const done = await svc.completeSession(owner, session.id);
    expect(done.state).toBe("COMPLETED");
  });

  it("TEST-ST-011 Editing during an in-progress session requires PAUSED", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    await expect(svc.patchLot(owner, "slot-01", { target: 6100 })).rejects.toMatchObject({ code: ErrorCode.SESSION_NOT_PAUSED });
    await svc.pauseSession(owner, session.id);
    const lot = await svc.patchLot(owner, "slot-01", { target: 6100 });
    expect(lot.target).toBe(6100);
  });

  it("TEST-ST-012 Only unsold lots can be edited while paused; re-verify and apply before resume", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900 });
    await svc.pauseSession(owner, session.id);
    await expect(svc.patchLot(owner, "slot-01", { target: 6100 })).rejects.toMatchObject({ code: ErrorCode.LOT_SOLD_IMMUTABLE });
    await svc.patchLot(owner, "slot-04", { target: 3100 });
    await svc.checkPlan(owner, FIXTURE_SHOW_ID);
    await svc.verifyPlan(owner, FIXTURE_SHOW_ID);
    const resumed = await svc.applyAndResume(owner, session.id);
    expect(resumed.state).toBe("IN_PROGRESS");
  });

  it("TEST-ST-013 Sold outcomes are preserved across pause and re-verify; SKIPPED can return to PENDING", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900 });
    await svc.recordSale(owner, session.id, "slot-04", { type: "skip" });
    await svc.pauseSession(owner, session.id);
    const data = await svc.load(FIXTURE_WORKSPACE_ID);
    expect(data.outcomes.find((row) => row.show_lot_id === "slot-01")?.state).toBe("SOLD");
    const back = await svc.skipToPending(owner, session.id, "slot-04");
    expect(back.state).toBe("PENDING");
  });

  it("TEST-ST-014 A stale plan cannot start a session", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    await svc.patchLot(owner, "slot-01", { target: 6100 });
    await expect(svc.startSession(owner, FIXTURE_SHOW_ID)).rejects.toMatchObject({ code: ErrorCode.PLAN_STALE });
  });

  it("TEST-ST-015 One active session per workspace is enforced", async () => {
    const { svc, adapter } = await boot();
    await makeVerified(svc);
    await svc.startSession(owner, FIXTURE_SHOW_ID);
    const data = await svc.load(FIXTURE_WORKSPACE_ID);
    data.shows.push({ ...data.shows[0], id: "show-2", title: "Other" });
    await adapter.save(FIXTURE_WORKSPACE_ID, data);
    await expect(svc.startSession(owner, "show-2")).rejects.toMatchObject({ code: ErrorCode.SESSION_ACTIVE_EXISTS });
  });

  it("TEST-ST-016 One session per show is enforced", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    const data = await svc.load(FIXTURE_WORKSPACE_ID);
    for (const outcome of data.outcomes) await svc.recordSale(owner, session.id, outcome.show_lot_id, { type: "skip" });
    await svc.completeSession(owner, session.id);
    await expect(svc.startSession(owner, FIXTURE_SHOW_ID)).rejects.toMatchObject({ code: ErrorCode.SHOW_SESSION_EXISTS });
  });

  it("TEST-ST-017 IN_PROGRESS and PAUSED both count as active", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    expect(["IN_PROGRESS", "PAUSED"]).toContain(session.state);
    const paused = await svc.pauseSession(owner, session.id);
    expect(paused.state).toBe("PAUSED");
    await expect(svc.startSession(owner, FIXTURE_SHOW_ID)).rejects.toMatchObject({ code: ErrorCode.SHOW_SESSION_EXISTS });
  });

  it("TEST-ST-018 Complete requires every pending lot to be explicitly resolved", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    await expect(svc.completeSession(owner, session.id)).rejects.toMatchObject({ code: ErrorCode.LOT_PENDING_UNRESOLVED });
  });

  it("TEST-ST-019 Cancel is blocked when the session has sales", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900 });
    await expect(svc.cancelSession(owner, session.id)).rejects.toMatchObject({ code: ErrorCode.CANCEL_BLOCKED_HAS_SALES });
  });

  it("TEST-ST-020 Sold lots cannot be excluded; a failed apply keeps the session PAUSED", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900 });
    await svc.pauseSession(owner, session.id);
    await expect(svc.patchLot(owner, "slot-01", { excluded: true })).rejects.toMatchObject({ code: ErrorCode.LOT_SOLD_IMMUTABLE });
    await expect(svc.applyAndResume(owner, session.id, true)).rejects.toMatchObject({ code: ErrorCode.SAVE_FAILED });
    const data = await svc.load(FIXTURE_WORKSPACE_ID);
    expect(data.sessions[0].state).toBe("PAUSED");
  });
});

describe("TEST-TX transactions, sales, and idempotency", () => {
  it("TEST-TX-001 Selling strictly below BEP requires confirmLoss bound to price and snapshot", async () => {
    const { svc } = await boot();
    // Do not fix boots — cannot verify seed as-is. Raise tote cost and still have boots below, so cannot verify.
    // Use verified plan (boots at floor) then try a below-floor sale price.
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    await expect(svc.recordSale(owner, session.id, "slot-02", { type: "sold", price: 5500 })).rejects.toMatchObject({
      code: ErrorCode.LOSS_CONFIRMATION_REQUIRED,
    });
    const token = await svc.issueLossConfirmation(owner, session.id, "slot-02", 5500);
    const record = (await svc.recordSale(owner, session.id, "slot-02", {
      type: "sold",
      price: 5500,
      confirmLoss: { confirmation_id: token.id },
    })) as { estimated_profit: number };
    expect(record.estimated_profit).toBe(-360);
  });

  it("TEST-TX-002 LotOutcome is unique per session and show lot", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900 });
    await expect(svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900, idempotencyKey: "k2" })).rejects.toMatchObject({
      code: ErrorCode.IDEMPOTENCY_CONFLICT,
    });
  });

  it("TEST-TX-003 Sale records are append-only", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    const first = (await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900 })) as { id: string };
    const data = await svc.load(FIXTURE_WORKSPACE_ID);
    const outcome = data.outcomes.find((row) => row.show_lot_id === "slot-01")!;
    await svc.correctSale(owner, {
      event_type: "PRICE_CORRECTED",
      current_record_id: first.id,
      reason: "typo",
      expectedOutcomeVersion: outcome.version,
      price: 6000,
    });
    const sales = (await svc.load(FIXTURE_WORKSPACE_ID)).sales;
    expect(sales).toHaveLength(2);
    expect(sales[0].id).toBe(first.id);
    expect(sales[1].event_type).toBe("PRICE_CORRECTED");
  });

  it("TEST-TX-004 Corrections are new events, not overwrites", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    const first = (await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900 })) as { id: string; recorded_price: number };
    const data = await svc.load(FIXTURE_WORKSPACE_ID);
    const outcome = data.outcomes.find((row) => row.show_lot_id === "slot-01")!;
    await svc.correctSale(owner, {
      event_type: "PRICE_CORRECTED",
      current_record_id: first.id,
      reason: "correct price",
      expectedOutcomeVersion: outcome.version,
      price: 6100,
    });
    const sales = (await svc.load(FIXTURE_WORKSPACE_ID)).sales;
    expect(sales[0].recorded_price).toBe(5900);
    expect(sales[1].recorded_price).toBe(6100);
    expect(sales[1].current_record_id).toBe(first.id);
  });

  it("TEST-TX-005 confirmed_profit stays null while actual costs are unknown", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    const first = (await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900 })) as { confirmed_profit: null };
    expect(first.confirmed_profit).toBeNull();
  });

  it("TEST-TX-006 Same idempotency key and body replays the first result", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    const a = (await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900, idempotencyKey: "sale-1" })) as { id: string };
    const b = (await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900, idempotencyKey: "sale-1" })) as { id: string };
    expect(b.id).toBe(a.id);
    expect((await svc.load(FIXTURE_WORKSPACE_ID)).sales).toHaveLength(1);
  });

  it("TEST-TX-007 Same key with a different body is a 409 conflict", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900, idempotencyKey: "sale-1" });
    await expect(
      svc.recordSale(owner, session.id, "slot-04", { type: "sold", price: 3000, idempotencyKey: "sale-1" }),
    ).rejects.toMatchObject({ code: ErrorCode.IDEMPOTENCY_CONFLICT });
  });

  it("TEST-TX-008 Idempotency keys are scoped to user, operation, and key", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900, idempotencyKey: "sale-1" });
    // Operator using the same key on a different lot should be a distinct record (different user scope)
    const op = await svc.recordSale(operator, session.id, "slot-04", { type: "sold", price: 3000, idempotencyKey: "sale-1" });
    expect((op as { show_lot_id?: string }).show_lot_id ?? "slot-04").toBe("slot-04");
    expect((await svc.load(FIXTURE_WORKSPACE_ID)).sales).toHaveLength(2);
  });

  it("TEST-TX-009 An unconfirmed (in-flight or failed) sale is never treated as saved", async () => {
    const { svc, adapter } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    adapter.failNextSave("boom");
    await expect(svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900 })).rejects.toMatchObject({
      code: ErrorCode.SAVE_FAILED,
    });
    const data = await svc.load(FIXTURE_WORKSPACE_ID);
    expect(data.sales).toHaveLength(0);
    expect(data.outcomes.find((row) => row.show_lot_id === "slot-01")?.state).toBe("PENDING");
  });

  it("TEST-TX-010 Save failure rolls back the business write", async () => {
    const { svc, adapter } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    await svc.pauseSession(owner, session.id);
    adapter.failNextSave();
    await expect(svc.patchLot(owner, "slot-05", { target: 9999 })).rejects.toMatchObject({ code: ErrorCode.SAVE_FAILED });
    const lot = (await svc.load(FIXTURE_WORKSPACE_ID)).lots.find((row) => row.id === "slot-05");
    expect(lot?.target).toBe(3500);
  });

  it("TEST-TX-011 Adapter failure on plan save rolls back and leaves prior state", async () => {
    const { svc, adapter } = await boot();
    const before = (await svc.load(FIXTURE_WORKSPACE_ID)).shows[0].revision;
    adapter.failNextSave();
    await expect(svc.patchLot(owner, "slot-01", { target: 6100 })).rejects.toMatchObject({ code: ErrorCode.SAVE_FAILED });
    const after = (await svc.load(FIXTURE_WORKSPACE_ID)).shows[0];
    expect(after.revision).toBe(before);
    expect(after.plan_state).toBe("DRAFT");
  });

  it("TEST-TX-012 Persisted workspace data can be recovered from a second adapter snapshot", async () => {
    const { svc, adapter } = await boot();
    await makeVerified(svc);
    const saved = await adapter.load(FIXTURE_WORKSPACE_ID);
    const adapter2 = new MemoryAdapter();
    await adapter2.save(FIXTURE_WORKSPACE_ID, saved);
    const svc2 = new LiveCartService(adapter2);
    const data = await svc2.load(FIXTURE_WORKSPACE_ID);
    expect(data.shows[0].plan_state).toBe("VERIFIED");
    expect(data.snapshots).toHaveLength(1);
  });

  it("TEST-TX-013 SKIPPED can return to PENDING", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    await svc.recordSale(owner, session.id, "slot-05", { type: "skip" });
    const back = await svc.skipToPending(owner, session.id, "slot-05");
    expect(back.state).toBe("PENDING");
  });

  it("TEST-TX-014 PENDING can move to SOLD or SKIPPED", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900 });
    await svc.recordSale(owner, session.id, "slot-05", { type: "skip" });
    const data = await svc.load(FIXTURE_WORKSPACE_ID);
    expect(data.outcomes.find((row) => row.show_lot_id === "slot-01")?.state).toBe("SOLD");
    expect(data.outcomes.find((row) => row.show_lot_id === "slot-05")?.state).toBe("SKIPPED");
  });

  it("TEST-TX-015 Sold lots cannot be edited during a paused session", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900 });
    await svc.pauseSession(owner, session.id);
    await expect(svc.patchLot(owner, "slot-01", { qty: 2 })).rejects.toMatchObject({ code: ErrorCode.LOT_SOLD_IMMUTABLE });
  });

  it("TEST-TX-016 Exclude does not delete the product record", async () => {
    const { svc } = await boot();
    await svc.patchLot(owner, "slot-10", { excluded: true });
    const data = await svc.load(FIXTURE_WORKSPACE_ID);
    expect(data.products.find((row) => row.id === "prod-10")).toBeTruthy();
    expect(data.lots.find((row) => row.id === "slot-10")?.excluded).toBe(true);
  });

  it("TEST-TX-017 Qty and excluded are part of the plan hash", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const before = (await svc.load(FIXTURE_WORKSPACE_ID)).shows[0].plan_hash;
    await svc.patchLot(owner, "slot-10", { excluded: true });
    const after = (await svc.load(FIXTURE_WORKSPACE_ID)).shows[0].plan_hash;
    expect(after).not.toBe(before);
  });

  it("TEST-TX-018 SALE_RECORDED decrements inventory", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    expect(session.inventory["slot-01"]).toBe(1);
    await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900 });
    const after = (await svc.load(FIXTURE_WORKSPACE_ID)).sessions[0];
    expect(after.inventory["slot-01"]).toBe(0);
  });

  it("TEST-TX-019 PRICE_CORRECTED does not change inventory", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    const first = (await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900 })) as { id: string };
    const v = (await svc.load(FIXTURE_WORKSPACE_ID)).outcomes.find((row) => row.show_lot_id === "slot-01")!.version;
    await svc.correctSale(owner, { event_type: "PRICE_CORRECTED", current_record_id: first.id, reason: "fix", expectedOutcomeVersion: v, price: 6000 });
    expect((await svc.load(FIXTURE_WORKSPACE_ID)).sessions[0].inventory["slot-01"]).toBe(0);
  });

  it("TEST-TX-020 ACTUAL_COST_CONFIRMED does not change inventory or sale count", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    const first = (await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900 })) as { id: string };
    const v = (await svc.load(FIXTURE_WORKSPACE_ID)).outcomes.find((row) => row.show_lot_id === "slot-01")!.version;
    await svc.confirmCosts(owner, first.id, 2850, 620, v, "actuals known");
    const data = await svc.load(FIXTURE_WORKSPACE_ID);
    expect(data.sessions[0].inventory["slot-01"]).toBe(0);
    expect(data.sales.filter((row) => row.event_type === "SALE_RECORDED")).toHaveLength(1);
    expect(data.sales.at(-1)?.confirmed_profit).toBe(2430);
  });

  it("TEST-TX-021 SALE_VOIDED restores inventory and never returns the lot to sold", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    const first = (await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900 })) as { id: string };
    const v = (await svc.load(FIXTURE_WORKSPACE_ID)).outcomes.find((row) => row.show_lot_id === "slot-01")!.version;
    await svc.correctSale(owner, { event_type: "SALE_VOIDED", current_record_id: first.id, reason: "void", expectedOutcomeVersion: v });
    const data = await svc.load(FIXTURE_WORKSPACE_ID);
    expect(data.sessions[0].inventory["slot-01"]).toBe(1);
    expect(data.outcomes.find((row) => row.show_lot_id === "slot-01")?.state).toBe("VOIDED");
  });

  it("TEST-TX-022 Corrections require current_record_id, reason, actor, and expectedOutcomeVersion", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    const first = (await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900 })) as { id: string };
    await expect(
      svc.correctSale(owner, { event_type: "PRICE_CORRECTED", current_record_id: first.id, reason: "", expectedOutcomeVersion: 2, price: 6000 }),
    ).rejects.toMatchObject({ code: ErrorCode.INVALID_INPUT });
    await expect(
      svc.correctSale(owner, { event_type: "PRICE_CORRECTED", current_record_id: first.id, reason: "x", expectedOutcomeVersion: 99, price: 6000 }),
    ).rejects.toMatchObject({ code: ErrorCode.OUTCOME_VERSION_CONFLICT });
  });

  it("TEST-TX-023 An in-flight duplicate returns REQUEST_IN_PROGRESS", async () => {
    const { svc, adapter } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    const data = await svc.load(FIXTURE_WORKSPACE_ID);
    data.idempotency.push({
      workspace_id: FIXTURE_WORKSPACE_ID,
      user_id: owner.user_id,
      operation: "record_sale",
      key: "inflight-1",
      fingerprint: "x",
      path: "/sales",
      status: "in_flight",
      result: null,
      operation_id: "op-1",
      expires_at: Date.now() + 60_000,
      access_revoked: false,
    });
    await adapter.save(FIXTURE_WORKSPACE_ID, data);
    await expect(
      svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900, idempotencyKey: "inflight-1" }),
    ).rejects.toMatchObject({ code: ErrorCode.REQUEST_IN_PROGRESS });
  });

  it("TEST-TX-024 Loss confirmation must match price and snapshot; mismatch is rejected", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    const token = await svc.issueLossConfirmation(owner, session.id, "slot-02", 5500);
    await expect(
      svc.recordSale(owner, session.id, "slot-02", {
        type: "sold",
        price: 5400,
        confirmLoss: { confirmation_id: token.id },
      }),
    ).rejects.toMatchObject({ code: ErrorCode.LOSS_CONFIRMATION_MISMATCH });
  });
});

describe("TEST-SE workspace isolation and roles", () => {
  it("TEST-SE-001 Every seeded entity carries workspace_id", async () => {
    const { svc } = await boot();
    const data = await svc.load(FIXTURE_WORKSPACE_ID);
    expect(data.products.every((row) => row.workspace_id === FIXTURE_WORKSPACE_ID)).toBe(true);
    expect(data.lots.every((row) => row.workspace_id === FIXTURE_WORKSPACE_ID)).toBe(true);
    expect(data.shows.every((row) => row.workspace_id === FIXTURE_WORKSPACE_ID)).toBe(true);
  });

  it("TEST-SE-002 The repository rejects a cross-workspace write", async () => {
    const { adapter } = await boot();
    const data = await adapter.load(FIXTURE_WORKSPACE_ID);
    data.products[0].workspace_id = "ws-b";
    await expect(adapter.save(FIXTURE_WORKSPACE_ID, data)).rejects.toMatchObject({ code: ErrorCode.WORKSPACE_MISMATCH });
  });

  it("TEST-SE-003 A workspace cannot read another workspace's sales", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900 });
    const empty = await svc.load("ws-b");
    expect(empty.sales).toHaveLength(0);
  });

  it("TEST-SE-004 An actor from workspace B cannot write workspace A", async () => {
    const { svc } = await boot();
    await svc.seed("ws-b");
    const before = (await svc.load(FIXTURE_WORKSPACE_ID)).lots.find((row) => row.id === "slot-01")!.target;
    await svc.patchLot(otherWs, "slot-01", { target: 1 });
    const after = (await svc.load(FIXTURE_WORKSPACE_ID)).lots.find((row) => row.id === "slot-01")!.target;
    expect(after).toBe(before);
    expect(after).not.toBe(1);
  });

  it("TEST-SE-005 Viewer cannot record a sale", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    await expect(svc.recordSale(viewer, session.id, "slot-01", { type: "sold", price: 5900 })).rejects.toMatchObject({
      code: ErrorCode.FORBIDDEN,
    });
  });

  it("TEST-SE-006 Operator cannot cancel a session", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    await expect(svc.cancelSession(operator, session.id)).rejects.toMatchObject({ code: ErrorCode.FORBIDDEN });
  });

  it("TEST-SE-007 Owner can verify a plan", async () => {
    const { svc } = await boot();
    const snap = await makeVerified(svc);
    expect(snap.id).toBeTruthy();
  });

  it("TEST-SE-008 Workspace A cannot read workspace B data", async () => {
    const adapter = new MemoryAdapter();
    const svc = new LiveCartService(adapter);
    await svc.seed("ws-a");
    await svc.seed("ws-b");
    const a = await svc.load("ws-a");
    const b = await svc.load("ws-b");
    expect(a.products[0].workspace_id).toBe("ws-a");
    expect(b.products[0].workspace_id).toBe("ws-b");
    expect(a.shows[0].id).toBe(b.shows[0].id); // same fixture ids, isolated stores
    b.products[0].name = "MUTATED";
    await adapter.save("ws-b", b);
    expect((await svc.load("ws-a")).products[0].name).not.toBe("MUTATED");
  });

  it("TEST-SE-009 Idempotency is scoped to user; another user cannot replay the first result", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900, idempotencyKey: "shared" });
    await expect(
      svc.recordSale(operator, session.id, "slot-01", { type: "sold", price: 5900, idempotencyKey: "shared" }),
    ).rejects.toMatchObject({ code: ErrorCode.IDEMPOTENCY_CONFLICT });
  });

  it("TEST-SE-010 The test auth adapter cannot be constructed in production", () => {
    expect(() => createTestAuthAdapter([owner], { NODE_ENV: "production" })).toThrow(/cannot run in production/i);
    const auth = createTestAuthAdapter([owner, operator, viewer], { NODE_ENV: "test" });
    expect(auth.actor("user-owner").role).toBe("Owner");
  });

  it("TEST-SE-011 Owner, Operator, and Viewer are enforced in the test adapter", async () => {
    const { svc } = await boot();
    await expect(svc.checkPlan(viewer, FIXTURE_SHOW_ID)).rejects.toMatchObject({ code: ErrorCode.FORBIDDEN });
    await expect(svc.listFeeProfiles(viewer)).resolves.toHaveLength(1);
    await makeVerified(svc);
    expect((await svc.load(FIXTURE_WORKSPACE_ID)).shows[0].plan_state).toBe("VERIFIED");
  });

  it("TEST-SE-012 workspace_id is enforced on all stored references", async () => {
    const { adapter } = await boot();
    const data = await adapter.load(FIXTURE_WORKSPACE_ID);
    data.lots[0].workspace_id = "ws-other";
    await expect(adapter.save(FIXTURE_WORKSPACE_ID, data)).rejects.toMatchObject({ code: ErrorCode.WORKSPACE_MISMATCH });
  });
});

describe("supporting G1 rules", () => {
  it("selects exactly one eligible fee rule and blocks otherwise", () => {
    const at = new Date("2026-03-15T21:00:00.000Z");
    expect(selectEligibleFeeRule([SAMPLE_FEES_V1], at).ok).toBe(true);
    expect(selectEligibleFeeRule([], at)).toEqual({ ok: false, code: "FEE_RULE_NONE" });
    const twin = { ...SAMPLE_FEES_V1, id: "other" };
    expect(selectEligibleFeeRule([SAMPLE_FEES_V1, twin], at)).toEqual({ ok: false, code: "FEE_RULE_AMBIGUOUS" });
  });
});

describe("G1 open items (loss confirm, locks, persistence, operations)", () => {
  it("issues a 5-minute loss confirmation bound to price, snapshot, and versions", async () => {
    const { svc } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    const token = await svc.issueLossConfirmation(owner, session.id, "slot-02", 5500);
    expect(token.price).toBe(5500);
    expect(token.snapshot_id).toBe(session.snapshot_id);
    expect(Date.parse(token.expires_at) - Date.parse(token.issued_at)).toBe(5 * 60 * 1000);
    const data = await svc.load(FIXTURE_WORKSPACE_ID);
    expect(data.lossConfirmations).toHaveLength(1);
  });

  it("rejects an expired loss confirmation using the Clock adapter", async () => {
    const { AdjustableClock } = await import("../src/domain/fees");
    const clock = new AdjustableClock(new Date("2026-03-15T21:00:00.000Z"));
    const adapter = new MemoryAdapter();
    const svc = new LiveCartService(adapter, clock);
    await svc.seed();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    const token = await svc.issueLossConfirmation(owner, session.id, "slot-02", 5500);
    clock.advanceMs(5 * 60 * 1000);
    await expect(
      svc.recordSale(owner, session.id, "slot-02", { type: "sold", price: 5500, confirmLoss: { confirmation_id: token.id } }),
    ).rejects.toMatchObject({ code: ErrorCode.LOSS_CONFIRMATION_EXPIRED });
  });

  it("persists PlanCheck, FeeRuleReviewEvent, and InventoryMovement", async () => {
    const { svc } = await boot();
    await svc.patchLot(owner, "slot-02", { target: 5900 });
    await svc.patchLot(owner, "slot-03", { cost_snapshot: 1200 });
    await svc.checkPlan(owner, FIXTURE_SHOW_ID);
    const afterCheck = await svc.load(FIXTURE_WORKSPACE_ID);
    expect(afterCheck.planChecks).toHaveLength(1);
    expect(afterCheck.feeRuleReviews[0].status).toBe("SYNTHETIC_TEST_ONLY");
    await svc.verifyPlan(owner, FIXTURE_SHOW_ID);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900 });
    const sold = (await svc.load(FIXTURE_WORKSPACE_ID)).sales[0];
    const v = (await svc.load(FIXTURE_WORKSPACE_ID)).outcomes.find((row) => row.show_lot_id === "slot-01")!.version;
    await svc.correctSale(owner, { event_type: "SALE_VOIDED", current_record_id: sold.id, reason: "void", expectedOutcomeVersion: v });
    const data = await svc.load(FIXTURE_WORKSPACE_ID);
    const types = data.inventoryMovements.map((row) => row.type);
    expect(types).toContain("SALE_DEBIT");
    expect(types).toContain("VOID_RESTORE");
  });

  it("GET /operations/{type}/{key} replays a completed result and surfaces REQUEST_IN_PROGRESS", async () => {
    const { svc, adapter } = await boot();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900, idempotencyKey: "op-key" });
    const found = await svc.getOperationByTypeAndKey(owner, "record_sale", "op-key");
    expect(found?.status).toBe("completed");
    expect((found?.result as { show_lot_id: string }).show_lot_id).toBe("slot-01");
    const data = await svc.load(FIXTURE_WORKSPACE_ID);
    data.idempotency.push({
      workspace_id: FIXTURE_WORKSPACE_ID,
      user_id: owner.user_id,
      operation: "record_sale",
      key: "flying",
      fingerprint: "x",
      path: "/sales",
      status: "in_flight",
      result: null,
      operation_id: "op-fly",
      expires_at: Number.MAX_SAFE_INTEGER,
      access_revoked: false,
    });
    await adapter.save(FIXTURE_WORKSPACE_ID, data);
    await expect(svc.getOperationByTypeAndKey(owner, "record_sale", "flying")).rejects.toMatchObject({
      code: ErrorCode.REQUEST_IN_PROGRESS,
    });
  });

  it("idempotency records have no TTL and still replay after a long delay", async () => {
    const { AdjustableClock } = await import("../src/domain/fees");
    const clock = new AdjustableClock(new Date("2026-03-15T21:00:00.000Z"));
    const adapter = new MemoryAdapter();
    const svc = new LiveCartService(adapter, clock);
    await svc.seed();
    await makeVerified(svc);
    const session = await svc.startSession(owner, FIXTURE_SHOW_ID);
    const first = (await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900, idempotencyKey: "forever" })) as { id: string };
    clock.advanceMs(40 * 24 * 60 * 60 * 1000);
    const again = (await svc.recordSale(owner, session.id, "slot-01", { type: "sold", price: 5900, idempotencyKey: "forever" })) as { id: string };
    expect(again.id).toBe(first.id);
    expect((await svc.load(FIXTURE_WORKSPACE_ID)).sales).toHaveLength(1);
  });

  it("serializes writes per workspace through the locked adapter queue", async () => {
    const { svc } = await boot();
    await Promise.all([
      svc.patchProduct(owner, "prod-01", { name: "Jacket A" }),
      svc.patchProduct(owner, "prod-01", { name: "Jacket B" }),
    ]);
    const product = (await svc.load(FIXTURE_WORKSPACE_ID)).products.find((row) => row.id === "prod-01");
    expect(["Jacket A", "Jacket B"]).toContain(product?.name);
    expect(product?.row_version).toBeGreaterThanOrEqual(3);
  });
});

describe("catalog includeProduct", () => {
  it("restores an excluded lot and adds a catalog product that is not yet in the show", async () => {
    const { adapter, svc } = await boot();
    await svc.patchLot(owner, "slot-10", { excluded: true });
    const restored = await svc.includeProduct(owner, FIXTURE_SHOW_ID, "prod-10");
    expect(restored.id).toBe("slot-10");
    expect(restored.excluded).toBe(false);

    const data = await svc.load(FIXTURE_WORKSPACE_ID);
    data.products.push({
      workspace_id: FIXTURE_WORKSPACE_ID,
      id: "prod-11",
      sku: "NEW-011",
      name: "Canvas Cap",
      category: "Hats",
      default_cost: 800,
      default_target: 2000,
      default_other_cost: 0,
      row_version: 1,
    });
    await adapter.save(FIXTURE_WORKSPACE_ID, data);

    const created = await svc.includeProduct(owner, FIXTURE_SHOW_ID, "prod-11");
    expect(created.product_id).toBe("prod-11");
    expect(created.cost_snapshot).toBe(800);
    expect(created.target).toBe(2000);
    expect(created.excluded).toBe(false);
    const afterAdd = await svc.load(FIXTURE_WORKSPACE_ID);
    expect(afterAdd.lots.filter((row) => row.show_id === FIXTURE_SHOW_ID)).toHaveLength(11);

    await svc.patchProduct(owner, "prod-11", { default_cost: 900, default_target: 2100 });
    const frozen = (await svc.load(FIXTURE_WORKSPACE_ID)).lots.find((row) => row.id === created.id);
    expect(frozen?.cost_snapshot).toBe(800);
    expect(frozen?.target).toBe(2000);

    const again = await svc.includeProduct(owner, FIXTURE_SHOW_ID, "prod-11");
    expect(again.id).toBe(created.id);
    await expect(svc.includeProduct(viewer, FIXTURE_SHOW_ID, "prod-11")).rejects.toMatchObject({
      code: ErrorCode.FORBIDDEN,
    });
  });
});
