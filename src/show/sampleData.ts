import type { Product } from "./catalog";
import type { Lot } from "./lots";
import { centsToDollars } from "./money";

export const SAMPLE_SHOP_NAME = "Vintage Collective";
export const SAMPLE_SELLER_NAME = "Demo seller";
export const SAMPLE_SHOW_TITLE = "Saturday Vintage Drop";
export const SAMPLE_SHOW_WHEN = "Sat, Mar 15 at 2:00 PM";

type Seed = {
  id: string;
  name: string;
  sku: string;
  category: string;
  tile: string;
  kind: "hook" | "main";
  costCents: number | null;
  defaultTargetCents: number | null;
  material: string;
  size: string;
  condition: string;
};

const SEED: Seed[] = [
  { id: "prod-01", name: "Vintage Denim Jacket", sku: "VDJ-001", category: "Outerwear", tile: "🧥", kind: "hook", costCents: 2850, defaultTargetCents: 5900, material: "Cotton denim", size: "M", condition: "Gently used" },
  { id: "prod-02", name: "Retro Leather Boots", sku: "RLB-002", category: "Footwear", tile: "👢", kind: "main", costCents: 5280, defaultTargetCents: 5500, material: "Leather", size: "8", condition: "Good" },
  { id: "prod-03", name: "Canvas Tote", sku: "CTP-003", category: "Bags", tile: "👜", kind: "main", costCents: null, defaultTargetCents: 2900, material: "Canvas", size: "One size", condition: "Excellent" },
  { id: "prod-04", name: "Striped Knit Polo", sku: "SKP-004", category: "Tops", tile: "👕", kind: "main", costCents: 1800, defaultTargetCents: 3600, material: "Cotton knit", size: "M", condition: "Excellent" },
  { id: "prod-05", name: "Wool Cardigan", sku: "WCD-005", category: "Knitwear", tile: "🧶", kind: "main", costCents: 2200, defaultTargetCents: 4400, material: "Wool", size: "M", condition: "Excellent" },
  { id: "prod-06", name: "Corduroy Cap", sku: "CRC-006", category: "Accessories", tile: "🧢", kind: "main", costCents: 800, defaultTargetCents: 1800, material: "Corduroy", size: "Adjustable", condition: "Excellent" },
  { id: "prod-07", name: "Pleated Midi Skirt", sku: "PMS-007", category: "Bottoms", tile: "👗", kind: "main", costCents: 1650, defaultTargetCents: 3200, material: "Polyester", size: "S", condition: "Like new" },
  { id: "prod-08", name: "Linen Shirt", sku: "LNS-008", category: "Tops", tile: "👔", kind: "hook", costCents: 1400, defaultTargetCents: 2900, material: "Linen", size: "L", condition: "Excellent" },
  { id: "prod-09", name: "Silk Scarf", sku: "SCS-009", category: "Accessories", tile: "🧣", kind: "main", costCents: 780, defaultTargetCents: 900, material: "Silk", size: "Square", condition: "Excellent" },
  { id: "prod-10", name: "Vintage Blazer", sku: "VBL-010", category: "Outerwear", tile: "🧥", kind: "main", costCents: 3000, defaultTargetCents: 6500, material: "Wool blend", size: "40", condition: "Excellent" },
];

export function seedProducts(): Product[] {
  return SEED.map((row) => {
    const priceTalk =
      row.defaultTargetCents === null
        ? "not set"
        : centsToDollars(row.defaultTargetCents).toLocaleString("en-US", { style: "currency", currency: "USD" });
    return {
      id: row.id,
      name: row.name,
      sku: row.sku,
      category: row.category,
      tile: row.tile,
      kind: row.kind,
      costCents: row.costCents,
      defaultTargetCents: row.defaultTargetCents,
      hookLines: [
        `${row.name} — ready for the next drop.`,
        `${row.material}, size ${row.size}, ${row.condition.toLowerCase()}.`,
        `The live price is ${priceTalk}.`,
      ] as [string, string, string],
      material: row.material,
      size: row.size,
      condition: row.condition,
      stock: 1,
      zeroCostConfirmed: false,
    };
  });
}

/** Dollar view of the seed catalog (library defaults). Used by unit tests. */
export const SAMPLE_LOTS: Lot[] = seedProducts().map((product) => ({
  id: product.id,
  productId: product.id,
  name: product.name,
  sku: product.sku,
  category: product.category,
  tile: product.tile,
  kind: product.kind,
  cost: product.costCents === null ? null : centsToDollars(product.costCents),
  targetPrice: product.defaultTargetCents === null ? null : centsToDollars(product.defaultTargetCents),
  hookLines: [...product.hookLines] as [string, string, string],
  material: product.material,
  size: product.size,
  condition: product.condition,
  stock: product.stock,
  zeroCostConfirmed: product.zeroCostConfirmed,
}));
