import { describe, expect, it } from "vitest";
import {
  SYNTHETIC_FEE,
  breakEvenPrice,
  ceilMoney,
  estimateFees,
  estimatedNet,
} from "../src/show/fees";
import {
  computeOverview,
  emptyLot,
  lotStatus,
  moveLot,
  statusMatchesMath,
} from "../src/show/lots";
import { SAMPLE_LOTS } from "../src/show/sampleData";

const fees = SYNTHETIC_FEE;

describe("profit engine (spec v1.0, synthetic 10% + $0.30)", () => {
  it("matches the hand-verified Jacket example", () => {
    expect(estimateFees(59, fees)).toBe(6.2);
    expect(breakEvenPrice(28.5, fees)).toBe(32);
    expect(estimatedNet(59, 28.5, fees)).toBe(24.3);
  });

  it("matches the hand-verified Boots example", () => {
    expect(estimateFees(55, fees)).toBe(5.8);
    expect(breakEvenPrice(52.8, fees)).toBe(59);
    expect(estimatedNet(55, 52.8, fees)).toBe(-3.6);
  });

  it("rounds BEP up to the cent and re-verifies no loss", () => {
    const raw = (10 + 0.3) / 0.9;
    expect(raw % 0.01).not.toBe(0);
    const bep = breakEvenPrice(10, fees) as number;
    expect(bep).toBe(ceilMoney(raw));
    expect(bep).toBeGreaterThan(raw - 1e-9);
    expect(estimatedNet(bep, 10, fees)).toBeGreaterThanOrEqual(0);
  });

  it("treats missing cost as unknown, and $0 cost as a real cost", () => {
    expect(breakEvenPrice(null, fees)).toBeNull();
    const zero = breakEvenPrice(0, fees);
    expect(zero).not.toBeNull();
    expect(zero).toBe(ceilMoney(0.3 / 0.9));
  });
});

describe("lot states", () => {
  it("never marks a lot READY when cost is missing", () => {
    const row = lotStatus(emptyLot({ name: "Canvas Tote", cost: null, targetPrice: 29 }), fees);
    expect(row.status).toBe("MISSING_COST");
    expect(row.ready).toBe(false);
    expect(row.minSellPrice).toBeNull();
    expect(row.expectedProfit).toBeNull();
    expect(row.issues.some((issue) => issue.message === "Add product cost to calculate your floor")).toBe(true);
  });

  it("does not treat a confirmed $0 cost as missing", () => {
    const unconfirmed = lotStatus(emptyLot({ name: "Gift", cost: 0, targetPrice: 10, zeroCostConfirmed: false }), fees);
    expect(unconfirmed.status).toBe("INVALID_DATA");
    expect(unconfirmed.ready).toBe(false);
    const confirmed = lotStatus(emptyLot({ name: "Gift", cost: 0, targetPrice: 10, zeroCostConfirmed: true }), fees);
    expect(confirmed.missingCost).toBe(false);
    expect(confirmed.status).toBe("READY");
    expect(confirmed.ready).toBe(true);
  });

  it("marks BELOW_BEP only when the target is actually below the floor", () => {
    const below = lotStatus(emptyLot({ name: "Retro Leather Boots", cost: 52.8, targetPrice: 55 }), fees);
    expect(below.minSellPrice).toBe(59);
    expect(below.status).toBe("BELOW_BEP");
    expect(below.expectedProfit).toBe(-3.6);
    // The mockup bug: a target above the floor must not be flagged Below BEP.
    const above = lotStatus(emptyLot({ name: "Retro Leather Boots", cost: 52.8, targetPrice: 79 }), fees);
    expect(above.minSellPrice).toBe(59);
    expect(above.status).toBe("READY");
    expect(above.belowBreakEven).toBe(false);
    expect(above.ready).toBe(true);
  });

  it("keeps a consistency invariant: status always matches the math", () => {
    const cases = [
      emptyLot({ name: "Jacket", cost: 28.5, targetPrice: 59 }),
      emptyLot({ name: "Boots", cost: 52.8, targetPrice: 55 }),
      emptyLot({ name: "Boots high", cost: 52.8, targetPrice: 79 }),
      emptyLot({ name: "Tote", cost: null, targetPrice: 29 }),
      emptyLot({ name: "Zero", cost: 0, targetPrice: 10, zeroCostConfirmed: true }),
      emptyLot({ name: "Zero?", cost: 0, targetPrice: 10, zeroCostConfirmed: false }),
      emptyLot({ name: "No price", cost: 12, targetPrice: null }),
      emptyLot({ name: "Bad cost", cost: -1, targetPrice: 10 }),
      emptyLot({ name: "Stock", cost: 10, targetPrice: 40, stock: 0 }),
      ...SAMPLE_LOTS,
    ];
    for (const lot of cases) {
      const row = lotStatus(lot, fees);
      expect(statusMatchesMath(row), `${lot.name} status=${row.status}`).toBe(true);
    }
    const overview = computeOverview(SAMPLE_LOTS, fees);
    for (const row of overview.rows) {
      expect(statusMatchesMath(row), row.lot.name).toBe(true);
    }
    expect(overview.totalExpectedProfit === null || overview.calculableCount > 0).toBe(true);
  });

  it("reorders lots for drag-and-drop", () => {
    const moved = moveLot(SAMPLE_LOTS, 0, 2);
    expect(moved[2].id).toBe(SAMPLE_LOTS[0].id);
    expect(moved).toHaveLength(SAMPLE_LOTS.length);
  });
});
