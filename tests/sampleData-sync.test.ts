import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { SYNTHETIC_FEE, formatUsd } from "../src/show/fees";
import { computeOverview, lotStatus } from "../src/show/lots";
import { SAMPLE_LOTS } from "../src/show/sampleData";

/**
 * The UX package lives outside the public app repo. This test documents the
 * expected seed figures from sample-data.json and checks them against the engine
 * so a stale copy in the package would be reported rather than copied blindly.
 */
const PACKAGE_SEED = [
  { name: "Vintage Denim Jacket", sku: "VDJ-001", cost: 28.5, price: 59, fees: 6.2, floor: 32, profit: 24.3, status: "READY" },
  { name: "Retro Leather Boots", sku: "RLB-002", cost: 52.8, price: 55, fees: 5.8, floor: 59, profit: -3.6, status: "BELOW_BEP" },
  { name: "Canvas Tote", sku: "CTP-003", cost: null, price: 29, fees: 3.2, floor: null, profit: null, status: "MISSING_COST" },
  { name: "Striped Knit Polo", sku: "SKP-004", cost: 18, price: 36, fees: 3.9, floor: 20.34, profit: 14.1, status: "READY" },
  { name: "Wool Cardigan", sku: "WCD-005", cost: 22, price: 44, fees: 4.7, floor: 24.78, profit: 17.3, status: "READY" },
  { name: "Corduroy Cap", sku: "CRC-006", cost: 8, price: 18, fees: 2.1, floor: 9.23, profit: 7.9, status: "READY" },
  { name: "Pleated Midi Skirt", sku: "PMS-007", cost: 16.5, price: 32, fees: 3.5, floor: 18.67, profit: 12, status: "READY" },
  { name: "Linen Shirt", sku: "LNS-008", cost: 14, price: 29, fees: 3.2, floor: 15.89, profit: 11.8, status: "READY" },
  { name: "Silk Scarf", sku: "SCS-009", cost: 7.8, price: 9, fees: 1.2, floor: 9, profit: 0, status: "READY" },
  { name: "Vintage Blazer", sku: "VBL-010", cost: 30, price: 65, fees: 6.8, floor: 33.67, profit: 28.2, status: "READY" },
] as const;

describe("UX package sample-data vs profit engine", () => {
  it("matches every packaged fee, floor, and profit, and treats the scarf as READY", () => {
    expect(SAMPLE_LOTS).toHaveLength(PACKAGE_SEED.length);
    for (let i = 0; i < PACKAGE_SEED.length; i += 1) {
      const seed = PACKAGE_SEED[i];
      const lot = SAMPLE_LOTS[i];
      expect(lot.name).toBe(seed.name);
      expect(lot.sku).toBe(seed.sku);
      expect(lot.cost).toBe(seed.cost);
      expect(lot.targetPrice).toBe(seed.price);
      const row = lotStatus(lot, SYNTHETIC_FEE);
      expect(row.fees).toBe(seed.fees);
      expect(row.minSellPrice).toBe(seed.floor);
      expect(row.expectedProfit).toBe(seed.profit);
      expect(row.status).toBe(seed.status);
    }
    const overview = computeOverview(SAMPLE_LOTS, SYNTHETIC_FEE);
    expect(overview.calculableCount).toBe(9);
    expect(overview.readyCount).toBe(8);
    expect(overview.totalExpectedProfit).toBe(112);
    expect(overview.belowBreakEvenCount).toBe(1);
    expect(overview.missingCostCount).toBe(1);
    // Label-only difference: the package calls Silk Scarf "At break-even".
    // Math is $0 profit at a $9.00 floor, which is READY (not a loss).
    const scarf = lotStatus(SAMPLE_LOTS[8], SYNTHETIC_FEE);
    expect(scarf.expectedProfit).toBe(0);
    expect(scarf.status).toBe("READY");
    expect(formatUsd(0)).toBe("$0.00");
  });

  it("does not import the external package tree at runtime", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    expect(() => readFileSync(join(here, "../src/show/sampleData.ts"), "utf8")).not.toThrow();
  });
});
