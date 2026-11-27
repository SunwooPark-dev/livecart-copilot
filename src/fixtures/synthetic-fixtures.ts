/**
 * Canonical 10-lot synthetic fixture (spec v1.1.1 §7).
 * Expected values are independently derived from:
 *   percentageFee = ceilDiv(price_cents * 1000, 10000)
 *   fee           = percentageFee + 30
 *   BEP           = ceilDiv((cost + 0 + 30) * 10000, 9000)
 *   profit        = price - cost - fee
 * and match 별오's hand verification ($112.00 seed / $129.40 after fixes).
 */
import { SAMPLE_FEES_V1 } from "../domain/fees";

export const FIXTURE_WORKSPACE_ID = "ws-demo";
export const FIXTURE_SHOW_ID = "show-sample-saturday-drop";
export const FIXTURE_CURRENCY = "USD" as const;
export const FIXTURE_PLATFORM = "synthetic";
export const FIXTURE_SCHEDULED_AT = "2026-03-15T21:00:00.000Z";
export const FIXTURE_FEE_RULE = SAMPLE_FEES_V1;

export type FixtureProduct = {
  id: string;
  lot: string;
  sku: string;
  name: string;
  category: string;
  cost_cents: number | null;
  default_target_cents: number | null;
  other_cost_cents: number | null;
  qty: number;
  inventory: number;
  expected_fee_cents: number | null;
  expected_floor_cents: number | null;
  expected_profit_cents: number | null;
  expected_profit_status: "PROFITABLE" | "AT_BREAK_EVEN" | "BELOW_BREAK_EVEN" | "UNKNOWN";
  calculable: boolean;
  eligible: boolean;
};

export const SYNTHETIC_PRODUCTS: FixtureProduct[] = [
  { id: "prod-01", lot: "L01", sku: "VDJ-001", name: "Jacket", category: "Outerwear", cost_cents: 2850, default_target_cents: 5900, other_cost_cents: 0, qty: 1, inventory: 1, expected_fee_cents: 620, expected_floor_cents: 3200, expected_profit_cents: 2430, expected_profit_status: "PROFITABLE", calculable: true, eligible: true },
  { id: "prod-02", lot: "L02", sku: "RLB-002", name: "Boots", category: "Footwear", cost_cents: 5280, default_target_cents: 5500, other_cost_cents: 0, qty: 1, inventory: 1, expected_fee_cents: 580, expected_floor_cents: 5900, expected_profit_cents: -360, expected_profit_status: "BELOW_BREAK_EVEN", calculable: true, eligible: false },
  { id: "prod-03", lot: "L03", sku: "CTP-003", name: "Tote", category: "Bags", cost_cents: null, default_target_cents: 2900, other_cost_cents: 0, qty: 1, inventory: 1, expected_fee_cents: 320, expected_floor_cents: null, expected_profit_cents: null, expected_profit_status: "UNKNOWN", calculable: false, eligible: false },
  { id: "prod-04", lot: "L04", sku: "SKP-004", name: "Knit Polo", category: "Tops", cost_cents: 1670, default_target_cents: 3000, other_cost_cents: 0, qty: 1, inventory: 1, expected_fee_cents: 330, expected_floor_cents: 1889, expected_profit_cents: 1000, expected_profit_status: "PROFITABLE", calculable: true, eligible: true },
  { id: "prod-05", lot: "L05", sku: "VSH-005", name: "Vintage Shirt", category: "Tops", cost_cents: 2020, default_target_cents: 3500, other_cost_cents: 0, qty: 1, inventory: 1, expected_fee_cents: 380, expected_floor_cents: 2278, expected_profit_cents: 1100, expected_profit_status: "PROFITABLE", calculable: true, eligible: true },
  { id: "prod-06", lot: "L06", sku: "DNS-006", name: "Denim Shorts", category: "Bottoms", cost_cents: 2370, default_target_cents: 4000, other_cost_cents: 0, qty: 1, inventory: 1, expected_fee_cents: 430, expected_floor_cents: 2667, expected_profit_cents: 1200, expected_profit_status: "PROFITABLE", calculable: true, eligible: true },
  { id: "prod-07", lot: "L07", sku: "CBL-007", name: "Classic Blazer", category: "Outerwear", cost_cents: 2720, default_target_cents: 4500, other_cost_cents: 0, qty: 1, inventory: 1, expected_fee_cents: 480, expected_floor_cents: 3056, expected_profit_cents: 1300, expected_profit_status: "PROFITABLE", calculable: true, eligible: true },
  { id: "prod-08", lot: "L08", sku: "LBG-008", name: "Leather Bag", category: "Bags", cost_cents: 3070, default_target_cents: 5000, other_cost_cents: 0, qty: 1, inventory: 1, expected_fee_cents: 530, expected_floor_cents: 3445, expected_profit_cents: 1400, expected_profit_status: "PROFITABLE", calculable: true, eligible: true },
  { id: "prod-09", lot: "L09", sku: "WCD-009", name: "Wool Cardigan", category: "Knitwear", cost_cents: 3420, default_target_cents: 5500, other_cost_cents: 0, qty: 1, inventory: 1, expected_fee_cents: 580, expected_floor_cents: 3834, expected_profit_cents: 1500, expected_profit_status: "PROFITABLE", calculable: true, eligible: true },
  { id: "prod-10", lot: "L10", sku: "VCT-010", name: "Vintage Coat", category: "Outerwear", cost_cents: 3740, default_target_cents: 6000, other_cost_cents: 0, qty: 1, inventory: 1, expected_fee_cents: 630, expected_floor_cents: 4189, expected_profit_cents: 1630, expected_profit_status: "PROFITABLE", calculable: true, eligible: true },
];

export const FIXTURE_CALCULABLE_COUNT = 9;
export const FIXTURE_ELIGIBLE_COUNT = 8;
export const FIXTURE_PROFIT_SUBTOTAL_CENTS = 11200;
export const FIXTURE_POST_FIX_SUBTOTAL_CENTS = 12940;

export const EXPECTED = {
  jacket: { cost: 2850, price: 5900, fee: 620, floor: 3200, profit: 2430 },
  boots: { cost: 5280, price: 5500, fee: 580, floor: 5900, profit: -360, atFloorProfit: 0, belowFloorPrice: 5899, belowFloorProfit: -1 },
  zeroCostFloor: 34,
  maxLegalCost: 8_999_970,
  maxLegalFloor: 10_000_000,
  overflowCost: 8_999_971,
  tote: { cost: 1200, price: 2900, floor: 1367, profit: 1380 },
  bootsMargin20: { price: 7586, profit: 1517, marginBps: 2000 },
} as const;
