import { findProduct, skuTaken, upsertProduct, type Product } from "./catalog";
import {
  feeCents,
  feeRuleFingerprint,
  floorCents,
  isFeeRuleUsable,
  profitCents,
  simpleHash,
  SYNTHETIC_FEE_RULE,
  type FeeRule,
} from "./fees";
import { computeOverview, lotStatus, type Lot, type LotComputation, type OverviewMetrics } from "./lots";
import { centsToDollars, validCents } from "./money";
import { seedProducts, SAMPLE_SHOW_TITLE } from "./sampleData";

export const STORAGE_KEY = "livecart-copilot-workspace-v2";
const UNDO_LIMIT = 40;

export type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

/** Per-show price and selling order. Independent of later library default-price edits. */
export type ShowLot = {
  id: string;
  productId: string;
  sortIndex: number;
  targetCents: number | null;
};

export type SaleCorrection = {
  recorded_price: number;
  estimated_profit: number;
  plan_snapshot_id: string;
  recorded_at: string;
  reason?: string;
};

export type SaleRecord = {
  show_session_id: string;
  show_lot_id: string;
  plan_snapshot_id: string;
  recorded_price: number | null;
  cost_snapshot: number | null;
  fee_rule_version: string;
  estimated_profit: number | null;
  idempotency_key: string;
  recorded_at: string;
  type: "sold" | "skip";
  corrections: SaleCorrection[];
};

export type PlanSnapshot = {
  id: string;
  hash: string;
  createdAt: string;
  feeRule: FeeRule;
  lots: Array<{
    showLotId: string;
    productId: string;
    name: string;
    sku: string;
    costCents: number | null;
    targetCents: number | null;
  }>;
};

export type ShowSession = {
  id: string;
  title: string;
  lots: ShowLot[];
  verifiedHash: string | null;
  snapshotId: string | null;
  snapshots: PlanSnapshot[];
  sales: SaleRecord[];
  feeRule: FeeRule;
  cardIndex: number;
};

export type Workspace = {
  products: Product[];
  session: ShowSession;
};

export type SaleAttempt = {
  type: "sold" | "skip";
  priceCents?: number | null;
  acknowledgeLoss?: boolean;
  idempotencyKey?: string;
  at?: string;
};

function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function saleIdempotencyKey(sessionId: string, showLotId: string): string {
  return `${sessionId}:${showLotId}`;
}

export function seedWorkspace(): Workspace {
  const products = seedProducts();
  const session: ShowSession = {
    id: "show-sample-saturday-drop",
    title: SAMPLE_SHOW_TITLE,
    lots: products.map((product, index) => ({
      id: `slot-${String(index + 1).padStart(2, "0")}`,
      productId: product.id,
      sortIndex: index,
      targetCents: product.defaultTargetCents,
    })),
    verifiedHash: null,
    snapshotId: null,
    snapshots: [],
    sales: [],
    feeRule: { ...SYNTHETIC_FEE_RULE },
    cardIndex: 0,
  };
  return { products, session };
}

export function showContentKey(workspace: Workspace): string {
  const lots = orderedLots(workspace);
  return JSON.stringify({
    fee: feeRuleFingerprint(workspace.session.feeRule),
    lots: lots.map((lot) => {
      const product = findProduct(workspace.products, lot.productId);
      return {
        showLotId: lot.id,
        productId: lot.productId,
        targetCents: lot.targetCents,
        costCents: product?.costCents ?? null,
        zeroCostConfirmed: product?.zeroCostConfirmed ?? false,
        stock: product?.stock ?? null,
      };
    }),
  });
}

export function showContentHash(workspace: Workspace): string {
  return simpleHash(showContentKey(workspace));
}

export function orderedLots(workspace: Workspace): ShowLot[] {
  return workspace.session.lots.slice().sort((a, b) => a.sortIndex - b.sortIndex);
}

export function includedProducts(workspace: Workspace): Product[] {
  return orderedLots(workspace)
    .map((lot) => findProduct(workspace.products, lot.productId))
    .filter((row): row is Product => Boolean(row));
}

export function excludedProducts(workspace: Workspace): Product[] {
  const inShow = new Set(workspace.session.lots.map((lot) => lot.productId));
  return workspace.products.filter((product) => !inShow.has(product.id));
}

export function toLotView(product: Product, targetCents: number | null, showLotId?: string): Lot {
  return {
    id: showLotId ?? product.id,
    productId: product.id,
    name: product.name,
    sku: product.sku,
    category: product.category,
    tile: product.tile,
    kind: product.kind,
    cost: product.costCents === null ? null : centsToDollars(product.costCents),
    targetPrice: targetCents === null ? null : centsToDollars(targetCents),
    hookLines: [...product.hookLines] as [string, string, string],
    material: product.material,
    size: product.size,
    condition: product.condition,
    stock: product.stock,
    zeroCostConfirmed: product.zeroCostConfirmed,
  };
}

export function showLotViews(workspace: Workspace): Lot[] {
  return orderedLots(workspace).flatMap((lot) => {
    const product = findProduct(workspace.products, lot.productId);
    return product ? [toLotView(product, lot.targetCents, lot.id)] : [];
  });
}

export function showStats(workspace: Workspace): OverviewMetrics {
  return computeOverview(showLotViews(workspace), workspace.session.feeRule);
}

export function rowForLot(workspace: Workspace, showLotId: string): LotComputation | null {
  const lot = workspace.session.lots.find((row) => row.id === showLotId);
  const product = lot ? findProduct(workspace.products, lot.productId) : undefined;
  if (!lot || !product) return null;
  return lotStatus(toLotView(product, lot.targetCents, lot.id), workspace.session.feeRule);
}

export function isVerified(workspace: Workspace): boolean {
  if (!workspace.session.verifiedHash) return false;
  if (!isFeeRuleUsable(workspace.session.feeRule)) return false;
  const stats = showStats(workspace);
  return (
    workspace.session.verifiedHash === showContentHash(workspace) &&
    stats.productCount > 0 &&
    stats.attentionCount === 0
  );
}

export function issuesBlockVerification(workspace: Workspace): boolean {
  if (!isFeeRuleUsable(workspace.session.feeRule)) return true;
  const stats = showStats(workspace);
  return stats.productCount === 0 || stats.attentionCount > 0;
}

function cloneWorkspace(workspace: Workspace): Workspace {
  return structuredClone(workspace);
}

export type Store = {
  current(): Workspace;
  replace(next: Workspace, opts?: { recordUndo?: boolean; notice?: string }): Workspace;
  mutate(fn: (draft: Workspace) => Workspace | void, opts?: { recordUndo?: boolean; notice?: string }): Workspace;
  undo(): Workspace | null;
  canUndo(): boolean;
  notice: string;
  persist(): void;
};

export function createStore(storage: StorageLike | null, initial?: Workspace): Store {
  let workspace = initial ? cloneWorkspace(initial) : loadWorkspace(storage);
  const undoStack: Workspace[] = [];
  const store: Store = {
    notice: "",
    current: () => workspace,
    replace(next, opts) {
      if (opts?.recordUndo !== false) pushUndo(undoStack, workspace);
      workspace = cloneWorkspace(next);
      if (opts?.notice !== undefined) store.notice = opts.notice;
      store.persist();
      return workspace;
    },
    mutate(fn, opts) {
      if (opts?.recordUndo !== false) pushUndo(undoStack, workspace);
      const draft = cloneWorkspace(workspace);
      const result = fn(draft);
      workspace = result ?? draft;
      if (opts?.notice !== undefined) store.notice = opts.notice;
      store.persist();
      return workspace;
    },
    undo() {
      const previous = undoStack.pop();
      if (!previous) return null;
      workspace = previous;
      store.notice = "Undone.";
      store.persist();
      return workspace;
    },
    canUndo: () => undoStack.length > 0,
    persist() {
      saveWorkspace(workspace, storage);
    },
  };
  return store;
}

function pushUndo(stack: Workspace[], workspace: Workspace): void {
  stack.push(cloneWorkspace(workspace));
  if (stack.length > UNDO_LIMIT) stack.shift();
}

export function loadWorkspace(storage: StorageLike | null): Workspace {
  if (!storage) return seedWorkspace();
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return seedWorkspace();
    const parsed = JSON.parse(raw) as Workspace;
    if (!parsed?.products?.length || !parsed.session?.id || !Array.isArray(parsed.session.lots)) {
      return seedWorkspace();
    }
    parsed.session.feeRule = { ...SYNTHETIC_FEE_RULE, ...parsed.session.feeRule };
    parsed.session.sales = Array.isArray(parsed.session.sales) ? parsed.session.sales : [];
    parsed.session.snapshots = Array.isArray(parsed.session.snapshots) ? parsed.session.snapshots : [];
    return parsed;
  } catch {
    return seedWorkspace();
  }
}

export function saveWorkspace(workspace: Workspace, storage: StorageLike | null): void {
  if (!storage) return;
  storage.setItem(STORAGE_KEY, JSON.stringify(workspace));
}

export function patchProduct(
  workspace: Workspace,
  productId: string,
  patch: Partial<Product>,
): { workspace: Workspace; changed: boolean; error?: string } {
  const current = findProduct(workspace.products, productId);
  if (!current) return { workspace, changed: false, error: "Product not found" };
  if (patch.sku !== undefined && skuTaken(workspace.products, patch.sku, productId)) {
    return { workspace, changed: false, error: "Duplicate SKU blocked" };
  }
  const nextProduct = { ...current, ...patch, id: current.id };
  if (sameProduct(current, nextProduct)) return { workspace, changed: false };
  const next = cloneWorkspace(workspace);
  next.products = upsertProduct(next.products, nextProduct);
  return { workspace: next, changed: true };
}

function sameProduct(a: Product, b: Product): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function addProductToLibrary(
  workspace: Workspace,
  product: Product,
  includeInShow: boolean,
): { workspace: Workspace; error?: string } {
  if (skuTaken(workspace.products, product.sku)) {
    return { workspace, error: "Duplicate SKU blocked" };
  }
  const next = cloneWorkspace(workspace);
  next.products = [...next.products, product];
  if (includeInShow) {
    next.session.lots = [
      ...next.session.lots,
      {
        id: newId("slot"),
        productId: product.id,
        sortIndex: next.session.lots.length,
        targetCents: product.defaultTargetCents,
      },
    ];
  }
  return { workspace: next };
}

export function includeProduct(workspace: Workspace, productId: string): Workspace {
  if (workspace.session.lots.some((lot) => lot.productId === productId)) return workspace;
  const product = findProduct(workspace.products, productId);
  if (!product) return workspace;
  const next = cloneWorkspace(workspace);
  const max = next.session.lots.reduce((n, lot) => Math.max(n, lot.sortIndex), -1);
  next.session.lots.push({
    id: newId("slot"),
    productId,
    sortIndex: max + 1,
    targetCents: product.defaultTargetCents,
  });
  return next;
}

export function excludeLot(workspace: Workspace, showLotId: string): Workspace {
  const next = cloneWorkspace(workspace);
  next.session.lots = next.session.lots
    .filter((lot) => lot.id !== showLotId)
    .map((lot, index) => ({ ...lot, sortIndex: index }));
  return next;
}

export function setShowTarget(workspace: Workspace, showLotId: string, targetCents: number | null): Workspace {
  const next = cloneWorkspace(workspace);
  next.session.lots = next.session.lots.map((lot) => (lot.id === showLotId ? { ...lot, targetCents } : lot));
  return next;
}

export function applyFloor(workspace: Workspace, showLotId: string): { workspace: Workspace; error?: string } {
  const row = rowForLot(workspace, showLotId);
  if (!row || row.status !== "BELOW_BEP" || row.minSellPrice === null) {
    return { workspace, error: "Floor applies only to lots below break-even" };
  }
  return { workspace: setShowTarget(workspace, showLotId, Math.round(row.minSellPrice * 100)) };
}

export function reorderVisible(
  workspace: Workspace,
  visibleIds: string[],
  movedId: string,
  direction: "up" | "down",
  filterOn: boolean,
): { workspace: Workspace; notice?: string; error?: string } {
  if (filterOn) {
    const index = visibleIds.indexOf(movedId);
    const swapWith = visibleIds[index + (direction === "up" ? -1 : 1)];
    if (index < 0 || !swapWith) {
      return { workspace, notice: "Reorder is limited to the visible list while a filter is on." };
    }
    const lots = orderedLots(workspace);
    const a = lots.find((lot) => lot.id === movedId);
    const b = lots.find((lot) => lot.id === swapWith);
    if (!a || !b) return { workspace, error: "Lot not found" };
    const next = cloneWorkspace(workspace);
    next.session.lots = next.session.lots.map((lot) => {
      if (lot.id === a.id) return { ...lot, sortIndex: b.sortIndex };
      if (lot.id === b.id) return { ...lot, sortIndex: a.sortIndex };
      return lot;
    });
    return { workspace: next, notice: "Reordered within the visible list only." };
  }
  const lots = orderedLots(workspace);
  const index = lots.findIndex((lot) => lot.id === movedId);
  const j = index + (direction === "up" ? -1 : 1);
  if (index < 0 || j < 0 || j >= lots.length) return { workspace };
  const next = cloneWorkspace(workspace);
  const current = lots[index];
  const other = lots[j];
  next.session.lots = next.session.lots.map((lot) => {
    if (lot.id === current.id) return { ...lot, sortIndex: other.sortIndex };
    if (lot.id === other.id) return { ...lot, sortIndex: current.sortIndex };
    return lot;
  });
  return { workspace: next };
}

export function verifyPlan(workspace: Workspace): { workspace: Workspace; error?: string } {
  if (isVerified(workspace)) return { workspace, error: "Verification blocked or already current." };
  if (issuesBlockVerification(workspace)) return { workspace, error: "Verification blocked. Review the current plan." };
  const next = cloneWorkspace(workspace);
  const hash = showContentHash(next);
  const snapshot: PlanSnapshot = {
    id: newId("snap"),
    hash,
    createdAt: new Date().toISOString(),
    feeRule: { ...next.session.feeRule },
    lots: orderedLots(next).map((lot) => {
      const product = findProduct(next.products, lot.productId);
      return {
        showLotId: lot.id,
        productId: lot.productId,
        name: product?.name ?? "",
        sku: product?.sku ?? "",
        costCents: product?.costCents ?? null,
        targetCents: lot.targetCents,
      };
    }),
  };
  next.session.verifiedHash = hash;
  next.session.snapshotId = snapshot.id;
  next.session.snapshots = [...next.session.snapshots, snapshot];
  next.session.cardIndex = 0;
  return { workspace: next };
}

export function recordSale(
  workspace: Workspace,
  showLotId: string,
  attempt: SaleAttempt,
): { workspace: Workspace; record?: SaleRecord; error?: string; duplicate?: boolean } {
  if (!isVerified(workspace) || !workspace.session.snapshotId) {
    return { workspace, error: "The snapshot is stale or not verified. New records are blocked." };
  }
  const row = rowForLot(workspace, showLotId);
  const lot = workspace.session.lots.find((item) => item.id === showLotId);
  if (!row || !lot || !row.ready) return { workspace, error: "This lot cannot be recorded." };

  const key = attempt.idempotencyKey || saleIdempotencyKey(workspace.session.id, showLotId);
  const existing = workspace.session.sales.find((sale) => sale.idempotency_key === key);
  const at = attempt.at ?? new Date().toISOString();

  if (attempt.type === "skip") {
    if (existing) {
      if (existing.type === "skip" && (existing.corrections?.length ?? 0) === 0) {
        return { workspace, record: existing, duplicate: true };
      }
      const next = cloneWorkspace(workspace);
      const sale = next.session.sales.find((item) => item.idempotency_key === key) as SaleRecord;
      sale.corrections = [
        ...sale.corrections,
        {
          recorded_price: existing.recorded_price ?? 0,
          estimated_profit: existing.estimated_profit ?? 0,
          plan_snapshot_id: workspace.session.snapshotId,
          recorded_at: at,
          reason: "skip",
        },
      ];
      sale.type = "skip";
      sale.recorded_price = null;
      sale.estimated_profit = null;
      sale.plan_snapshot_id = workspace.session.snapshotId;
      return { workspace: next, record: sale };
    }
    const record: SaleRecord = {
      show_session_id: workspace.session.id,
      show_lot_id: showLotId,
      plan_snapshot_id: workspace.session.snapshotId,
      recorded_price: null,
      cost_snapshot: row.lot.cost === null ? null : Math.round(row.lot.cost * 100),
      fee_rule_version: workspace.session.feeRule.version,
      estimated_profit: null,
      idempotency_key: key,
      recorded_at: at,
      type: "skip",
      corrections: [],
    };
    const next = cloneWorkspace(workspace);
    next.session.sales = [...next.session.sales, record];
    return { workspace: next, record };
  }

  const price = attempt.priceCents;
  if (!validCents(price ?? null)) return { workspace, error: "Enter a valid non-negative sale price." };
  const product = findProduct(workspace.products, lot.productId);
  const cost = product?.costCents ?? null;
  if (cost === null || (cost === 0 && !product?.zeroCostConfirmed)) {
    return { workspace, error: "Cost is unknown." };
  }
  const profit = profitCents(cost, price as number, workspace.session.feeRule);
  if (profit === null) return { workspace, error: "Profit cannot be calculated." };
  if (profit < 0 && !attempt.acknowledgeLoss) {
    return { workspace, error: "Acknowledge the simulated loss to record this result." };
  }

  if (existing) {
    if (existing.type === "sold" && existing.recorded_price === price && existing.estimated_profit === profit) {
      return { workspace, record: existing, duplicate: true };
    }
    const next = cloneWorkspace(workspace);
    const sale = next.session.sales.find((item) => item.idempotency_key === key) as SaleRecord;
    sale.corrections = [
      ...sale.corrections,
      {
        recorded_price: price as number,
        estimated_profit: profit,
        plan_snapshot_id: workspace.session.snapshotId,
        recorded_at: at,
      },
    ];
    return { workspace: next, record: sale };
  }

  const record: SaleRecord = {
    show_session_id: workspace.session.id,
    show_lot_id: showLotId,
    plan_snapshot_id: workspace.session.snapshotId,
    recorded_price: price as number,
    cost_snapshot: cost,
    fee_rule_version: workspace.session.feeRule.version,
    estimated_profit: profit,
    idempotency_key: key,
    recorded_at: at,
    type: "sold",
    corrections: [],
  };
  const next = cloneWorkspace(workspace);
  next.session.sales = [...next.session.sales, record];
  return { workspace: next, record };
}

export function saleFor(workspace: Workspace, showLotId: string): SaleRecord | undefined {
  return workspace.session.sales.find((sale) => sale.show_lot_id === showLotId);
}

export function currentSalePrice(record: SaleRecord): number | null {
  if (record.corrections.length) {
    const last = record.corrections[record.corrections.length - 1];
    return last.reason === "skip" ? null : last.recorded_price;
  }
  return record.recorded_price;
}

export function resetWorkspace(): Workspace {
  return seedWorkspace();
}

export { floorCents, feeCents, profitCents };
