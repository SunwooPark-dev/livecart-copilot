import { validCents } from "./money";

export type ProductKind = "hook" | "main";

/** Library defaults. A catalog price change must not mutate existing show lots. */
export type Product = {
  id: string;
  name: string;
  sku: string;
  category: string;
  tile: string;
  kind: ProductKind;
  costCents: number | null;
  defaultTargetCents: number | null;
  hookLines: [string, string, string];
  material: string;
  size: string;
  condition: string;
  stock: number | null;
  zeroCostConfirmed: boolean;
};

export function newProductId(): string {
  return `prod-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function emptyProduct(partial?: Partial<Product>): Product {
  return {
    id: newProductId(),
    name: "",
    sku: "",
    category: "General",
    tile: "📦",
    kind: "main",
    costCents: null,
    defaultTargetCents: null,
    hookLines: ["", "", ""],
    material: "",
    size: "",
    condition: "",
    stock: null,
    zeroCostConfirmed: false,
    ...partial,
  };
}

export function findProduct(products: Product[], id: string): Product | undefined {
  return products.find((row) => row.id === id);
}

export function skuTaken(products: Product[], sku: string, exceptId?: string): boolean {
  const key = sku.trim().toLowerCase();
  if (!key) return false;
  return products.some((row) => row.id !== exceptId && row.sku.trim().toLowerCase() === key);
}

export function upsertProduct(products: Product[], product: Product): Product[] {
  const index = products.findIndex((row) => row.id === product.id);
  if (index === -1) return [...products, product];
  const next = products.slice();
  next[index] = product;
  return next;
}

export function effectiveCost(product: Product): number | null {
  if (product.costCents === null) return null;
  if (product.costCents === 0 && !product.zeroCostConfirmed) return null;
  return validCents(product.costCents) ? product.costCents : null;
}
