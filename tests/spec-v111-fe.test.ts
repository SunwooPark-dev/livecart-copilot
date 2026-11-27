import { describe, expect, it } from "vitest";
import { evaluateLot, displayProfit } from "../src/domain/evaluate";
import {
  SAMPLE_FEES_V1,
  computeFee,
  computeFloor,
  computeMarginPrice,
  computeProfit,
  parseG1Rule,
  type FeeRuleVersion,
} from "../src/domain/fees";
import { MAX_CENTS, ceilDiv, parseMoney } from "../src/domain/money";
import {
  EXPECTED,
  FIXTURE_CALCULABLE_COUNT,
  FIXTURE_FEE_RULE,
  FIXTURE_POST_FIX_SUBTOTAL_CENTS,
  FIXTURE_PROFIT_SUBTOTAL_CENTS,
  SYNTHETIC_PRODUCTS,
} from "../src/fixtures/synthetic-fixtures";

function rule(components: FeeRuleVersion["components"], extra: Partial<FeeRuleVersion> = {}): FeeRuleVersion {
  return { ...SAMPLE_FEES_V1, id: "custom", content_hash: "x", components, ...extra };
}

describe("TEST-FE fee engine", () => {
  it("TEST-FE-001 Jacket $28.50 at $59 gives profit $24.30 and BEP $32.00", () => {
    const { cost, price, fee, floor, profit } = EXPECTED.jacket;
    expect(computeFee(price, SAMPLE_FEES_V1)).toEqual({ ok: true, percentageFee: 590, fee });
    expect(computeFloor(cost, 0, SAMPLE_FEES_V1)).toEqual({ ok: true, floor });
    expect(computeProfit(cost, 0, price, SAMPLE_FEES_V1)).toEqual({ ok: true, fee, profit });
  });

  it("TEST-FE-002 Boots profit is -$3.60 at $55", () => {
    const { cost, price, fee, profit } = EXPECTED.boots;
    expect(computeProfit(cost, 0, price, SAMPLE_FEES_V1)).toEqual({ ok: true, fee, profit });
  });

  it("TEST-FE-003 Boots profit is $0.00 at $59", () => {
    expect(computeProfit(EXPECTED.boots.cost, 0, EXPECTED.boots.floor, SAMPLE_FEES_V1)).toEqual({
      ok: true,
      fee: 620,
      profit: EXPECTED.boots.atFloorProfit,
    });
  });

  it("TEST-FE-004 Boots profit is -$0.01 at $58.99", () => {
    expect(computeProfit(EXPECTED.boots.cost, 0, EXPECTED.boots.belowFloorPrice, SAMPLE_FEES_V1)).toEqual({
      ok: true,
      fee: 620,
      profit: EXPECTED.boots.belowFloorProfit,
    });
  });

  it("TEST-FE-005 Confirmed zero cost gives BEP $0.34", () => {
    expect(computeFloor(0, 0, SAMPLE_FEES_V1)).toEqual({ ok: true, floor: EXPECTED.zeroCostFloor });
    const ev = evaluateLot({ cost_cents: 0, other_cost_cents: 0, target_cents: 34, feeRule: SAMPLE_FEES_V1 });
    expect(ev.profitStatus).toBe("AT_BREAK_EVEN");
  });

  it("TEST-FE-006 Cost $89,999.70 gives BEP $100,000.00", () => {
    expect(computeFloor(EXPECTED.maxLegalCost, 0, SAMPLE_FEES_V1)).toEqual({ ok: true, floor: EXPECTED.maxLegalFloor });
  });

  it("TEST-FE-007 Cost $89,999.71 returns NO_SAFE_FLOOR", () => {
    expect(computeFloor(EXPECTED.overflowCost, 0, SAMPLE_FEES_V1)).toEqual({ ok: false, code: "NO_SAFE_FLOOR" });
  });

  it("TEST-FE-008 Tote cost $12 gives BEP $13.67 and profit $13.80 at $29", () => {
    const { cost, price, floor, profit } = EXPECTED.tote;
    expect(computeFloor(cost, 0, SAMPLE_FEES_V1)).toEqual({ ok: true, floor });
    expect(computeProfit(cost, 0, price, SAMPLE_FEES_V1)).toMatchObject({ ok: true, profit });
  });

  it("TEST-FE-009 Seed data has 9 calculable items and a $112.00 subtotal", () => {
    const rows = SYNTHETIC_PRODUCTS.map((product) =>
      evaluateLot({
        cost_cents: product.cost_cents,
        other_cost_cents: product.other_cost_cents,
        target_cents: product.default_target_cents,
        feeRule: FIXTURE_FEE_RULE,
      }),
    );
    for (let i = 0; i < SYNTHETIC_PRODUCTS.length; i += 1) {
      const product = SYNTHETIC_PRODUCTS[i];
      const ev = rows[i];
      expect(ev.fee_cents, product.sku).toBe(product.expected_fee_cents);
      expect(ev.floor_cents, product.sku).toBe(product.expected_floor_cents);
      expect(ev.profit_cents, product.sku).toBe(product.expected_profit_cents);
      expect(ev.profitStatus, product.sku).toBe(product.expected_profit_status);
    }
    const known = rows.filter((row) => row.profit_cents !== null);
    expect(known).toHaveLength(FIXTURE_CALCULABLE_COUNT);
    expect(rows.filter((row) => row.eligibility.canVerify)).toHaveLength(8);
    expect(known.reduce((sum, row) => sum + (row.profit_cents as number), 0)).toBe(FIXTURE_PROFIT_SUBTOTAL_CENTS);
    const afterFixes = SYNTHETIC_PRODUCTS.map((product) => {
      const cost = product.lot === "L03" ? 1200 : product.cost_cents;
      const target = product.lot === "L02" ? 5900 : product.default_target_cents;
      return evaluateLot({ cost_cents: cost, other_cost_cents: 0, target_cents: target, feeRule: FIXTURE_FEE_RULE });
    });
    expect(afterFixes.every((row) => row.eligibility.canVerify)).toBe(true);
    expect(afterFixes.reduce((sum, row) => sum + (row.profit_cents as number), 0)).toBe(FIXTURE_POST_FIX_SUBTOTAL_CENTS);
  });

  it("TEST-FE-010 Subtotal is null when no item is calculable (never $0 for incomputable profit)", () => {
    const ev = evaluateLot({ cost_cents: null, other_cost_cents: 0, target_cents: 2900, feeRule: SAMPLE_FEES_V1 });
    expect(ev.profit_cents).toBeNull();
    expect(ev.profitStatus).toBe("UNKNOWN");
    expect(displayProfit(ev.profit_cents, ev.profitStatus)).toBe("—");
    const allMissing = [ev, ev].filter((row) => row.profit_cents !== null);
    const subtotal = allMissing.length ? allMissing.reduce((s, r) => s + (r.profit_cents as number), 0) : null;
    expect(subtotal).toBeNull();
  });

  it("TEST-FE-011 Null is never treated as 0", () => {
    expect(computeFloor(null, 0, SAMPLE_FEES_V1)).toEqual({ ok: false, code: "MISSING_DATA" });
    expect(computeProfit(null, 0, 5900, SAMPLE_FEES_V1)).toEqual({ ok: false, code: "MISSING_DATA" });
    expect(computeProfit(2850, null, 5900, SAMPLE_FEES_V1)).toEqual({ ok: false, code: "MISSING_DATA" });
    const ev = evaluateLot({ cost_cents: null, other_cost_cents: 0, target_cents: 5900, feeRule: SAMPLE_FEES_V1 });
    expect(ev.eligibility.canVerify).toBe(false);
    expect(ev.profitStatus).toBe("UNKNOWN");
  });

  it("TEST-FE-012 Out of range is rejected, not clamped", () => {
    expect(computeFee(MAX_CENTS + 1, SAMPLE_FEES_V1)).toEqual({ ok: false, code: "INVALID_INPUT" });
    expect(computeFee(-1, SAMPLE_FEES_V1)).toEqual({ ok: false, code: "INVALID_INPUT" });
    expect(computeFloor(MAX_CENTS + 1, 0, SAMPLE_FEES_V1)).toEqual({ ok: false, code: "INVALID_INPUT" });
    expect(Number.isNaN(parseMoney("100000.01"))).toBe(true);
  });

  it("TEST-FE-013 BEP invariant holds: profit(BEP) >= 0 and profit(BEP-1c) < 0 over the cost range", () => {
    for (let cost = 0; cost <= 10_000; cost += 1) {
      const floor = computeFloor(cost, 0, SAMPLE_FEES_V1);
      expect(floor.ok, `cost ${cost}`).toBe(true);
      if (!floor.ok) continue;
      const at = computeProfit(cost, 0, floor.floor, SAMPLE_FEES_V1);
      expect(at.ok && at.profit >= 0, `profit at floor cost=${cost}`).toBe(true);
      if (floor.floor > 0) {
        const below = computeProfit(cost, 0, floor.floor - 1, SAMPLE_FEES_V1);
        expect(below.ok && below.profit < 0, `profit at floor-1 cost=${cost}`).toBe(true);
      }
    }
    expect(ceilDiv(5900 * 1000, 10000)).toBe(590);
  });

  it("TEST-FE-014 A disallowed G1 rule set returns UNSUPPORTED_RULE", () => {
    const twoPct = rule([
      { type: "percentage", bps: 800 },
      { type: "percentage", bps: 290 },
    ]);
    expect(parseG1Rule(twoPct)).toEqual({ ok: false, code: "UNSUPPORTED_RULE" });
    expect(computeFloor(5280, 0, twoPct)).toEqual({ ok: false, code: "UNSUPPORTED_RULE" });
    expect(computeFee(5500, twoPct)).toEqual({ ok: false, code: "UNSUPPORTED_RULE" });
    const withShipping = rule([
      { type: "percentage", bps: 1000 },
      { type: "fixed", cents: 30 },
      { type: "shipping", cents: 100 },
    ]);
    expect(parseG1Rule(withShipping).ok).toBe(false);
    if (!parseG1Rule(withShipping).ok) expect(parseG1Rule(withShipping).code).toBe("UNSUPPORTED_RULE");
    const twoFixed = rule([
      { type: "fixed", cents: 30 },
      { type: "fixed", cents: 15 },
    ]);
    expect(parseG1Rule(twoFixed)).toEqual({ ok: false, code: "UNSUPPORTED_RULE" });
  });

  it("TEST-FE-015 Money input normalization accepts 1,000.00 and .50", () => {
    expect(parseMoney("1,000.00")).toBe(100000);
    expect(parseMoney(".50")).toBe(50);
    expect(parseMoney("$1,000")).toBe(100000);
    expect(parseMoney("")).toBeNull();
    expect(Number.isNaN(parseMoney("12.345"))).toBe(true);
  });

  it("TEST-FE-016 Boots at the $59.00 floor is AT_BREAK_EVEN, distinct from PROFITABLE", () => {
    const ev = evaluateLot({
      cost_cents: EXPECTED.boots.cost,
      other_cost_cents: 0,
      target_cents: EXPECTED.boots.floor,
      feeRule: SAMPLE_FEES_V1,
    });
    expect(ev.profitStatus).toBe("AT_BREAK_EVEN");
    expect(ev.profit_cents).toBe(0);
    expect(ev.eligibility.canVerify).toBe(true);
    expect(ev.eligibility.requiresLossConfirm).toBe(false);
    const jacket = evaluateLot({
      cost_cents: EXPECTED.jacket.cost,
      other_cost_cents: 0,
      target_cents: EXPECTED.jacket.price,
      feeRule: SAMPLE_FEES_V1,
    });
    expect(jacket.profitStatus).toBe("PROFITABLE");
    expect(jacket.profitStatus).not.toBe(ev.profitStatus);
  });

  it("TEST-FE-017 A rate of 100% or more returns UNSUPPORTED_RULE", () => {
    const hundred = rule([{ type: "percentage", bps: 10000 }]);
    expect(parseG1Rule(hundred)).toEqual({ ok: false, code: "UNSUPPORTED_RULE" });
    expect(computeFloor(1000, 0, hundred)).toEqual({ ok: false, code: "UNSUPPORTED_RULE" });
  });

  it("TEST-FE-018 A negative fee component returns INVALID_INPUT", () => {
    const negative = rule([{ type: "percentage", bps: 1000 }, { type: "fixed", cents: -1 }]);
    expect(parseG1Rule(negative)).toEqual({ ok: false, code: "INVALID_INPUT" });
  });

  it("TEST-FE-019 Overflow returns INVALID_INPUT", () => {
    const huge = rule([{ type: "percentage", bps: 1000 }]);
    expect(computeFee(Number.MAX_SAFE_INTEGER, huge).ok).toBe(false);
    if (!computeFee(Number.MAX_SAFE_INTEGER, huge).ok) {
      expect(computeFee(Number.MAX_SAFE_INTEGER, huge).code).toBe("INVALID_INPUT");
    }
  });

  it("TEST-FE-020 Expired fee rule is reported as FEE_RULE_EXPIRED", () => {
    const expired: FeeRuleVersion = {
      ...SAMPLE_FEES_V1,
      effective_from: "2020-01-01T00:00:00.000Z",
      effective_to: "2021-01-01T00:00:00.000Z",
    };
    const ev = evaluateLot({
      cost_cents: 2850,
      other_cost_cents: 0,
      target_cents: 5900,
      feeRule: expired,
      scheduled_at: "2026-03-15T21:00:00.000Z",
    });
    expect(ev.issues.some((row) => row.code === "FEE_RULE_EXPIRED")).toBe(true);
    expect(ev.eligibility.canVerify).toBe(false);
    expect(ev.floorStatus).toBe("INVALID");
  });

  it("TEST-FE-021 EvaluationResult exposes floorStatus, profitStatus, eligibility, and issues", () => {
    const below = evaluateLot({ cost_cents: 5280, other_cost_cents: 0, target_cents: 5500, feeRule: SAMPLE_FEES_V1 });
    expect(below.floorStatus).toBe("KNOWN");
    expect(below.profitStatus).toBe("BELOW_BREAK_EVEN");
    expect(below.eligibility.requiresLossConfirm).toBe(true);
    expect(below.eligibility.canVerify).toBe(false);
    const at = evaluateLot({ cost_cents: 5280, other_cost_cents: 0, target_cents: 5900, feeRule: SAMPLE_FEES_V1 });
    expect(at.profitStatus).toBe("AT_BREAK_EVEN");
    expect(at.eligibility.requiresLossConfirm).toBe(false);
  });

  it("TEST-FE-022 Boots 20% target margin is $75.86 with profit $15.17", () => {
    const priced = computeMarginPrice(EXPECTED.boots.cost, 0, EXPECTED.bootsMargin20.marginBps, SAMPLE_FEES_V1);
    expect(priced).toEqual({ ok: true, floor: EXPECTED.bootsMargin20.price });
    const profit = computeProfit(EXPECTED.boots.cost, 0, EXPECTED.bootsMargin20.price, SAMPLE_FEES_V1);
    expect(profit.ok && profit.profit).toBe(EXPECTED.bootsMargin20.profit);
  });
});
