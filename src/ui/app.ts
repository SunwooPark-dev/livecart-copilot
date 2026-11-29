import { SaleSession } from "../ai/saleSession";
import { evaluateLot, displayProfit, type EvaluationResult } from "../domain/evaluate";
import { formatCents, parseMoney } from "../domain/money";
import { LiveCartService } from "../domain/service";
import type { Actor, Show, ShowLot } from "../domain/types";
import { FIXTURE_SHOW_ID, FIXTURE_WORKSPACE_ID } from "../fixtures/synthetic-fixtures";
import { SAMPLE_SELLER_NAME as SELLER, SAMPLE_SHOP_NAME as SHOP } from "../show/sampleData";
import { LongPress, END_SHOW_HOLD_MS } from "../show/longPress";
import { LocalStorageAdapter } from "../storage/localStorage";
import { MemoryAdapter } from "../storage/memory";
import type { WorkspaceData } from "../storage/adapter";
import { escapeHtml } from "./escape";
import { badgeFor, bindHybridPanel, formatLatency, renderHybridPanel, type HybridDeps, type HybridState } from "./hybrid";
import type { RouterProvider } from "../types";

export type Screen =
  | "overview"
  | "products"
  | "planner"
  | "profit-check"
  | "show-card"
  | "review"
  | "settings";

const ROUTES: Record<string, Screen> = {
  "/": "planner",
  "/planner": "planner",
  "/products": "products",
  "/profit-check": "profit-check",
  "/show-card": "show-card",
  "/overview": "overview",
  "/review": "review",
  "/settings": "settings",
};

const OWNER: Actor = { workspace_id: FIXTURE_WORKSPACE_ID, user_id: "user-owner", role: "Owner" };

type UiState = {
  screen: Screen;
  query: string;
  riskOnly: boolean;
  notice: string;
  cardIndex: number;
  salePrice: string;
  pendingFocus: string | null;
  commentDraft: string;
};

const ui: UiState = {
  screen: "planner",
  query: "",
  riskOnly: false,
  notice: "",
  cardIndex: 0,
  salePrice: "",
  pendingFocus: null,
  commentDraft: "",
};

const undoStack: WorkspaceData[] = [];
let writeQueue: Promise<void> = Promise.resolve();

function enqueueWrite(fn: () => Promise<void>): Promise<void> {
  const run = writeQueue.then(fn, fn);
  writeQueue = run.then(() => undefined, () => undefined);
  return run;
}

const endPress = new LongPress(END_SHOW_HOLD_MS);

let root: HTMLElement;
let hybrid: HybridDeps | null = null;
let svc: LiveCartService;
let workspace: WorkspaceData;
let onRedraw: (() => void) | null = null;

function storage(): Pick<Storage, "getItem" | "setItem"> {
  try {
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    /* ignore */
  }
  const mem = new Map<string, string>();
  return {
    getItem: (key) => mem.get(key) ?? null,
    setItem: (key, value) => {
      mem.set(key, value);
    },
  };
}

export function startApp(
  mount: HTMLElement,
  opts: { session: SaleSession; provider?: RouterProvider; hybridState?: HybridState },
): void {
  root = mount;
  if (opts.provider && opts.hybridState) {
    hybrid = { session: opts.session, provider: opts.provider, state: opts.hybridState, redraw: () => refresh() };
  }
  const adapter = typeof window !== "undefined" ? new LocalStorageAdapter(storage()) : new MemoryAdapter();
  svc = new LiveCartService(adapter);
  ui.screen = parseRoute();
  void boot();
  window.addEventListener("hashchange", () => {
    ui.screen = parseRoute();
    render();
  });
}

async function boot(): Promise<void> {
  workspace = await svc.load(OWNER.workspace_id);
  if (!workspace.shows.length) {
    await svc.seed(OWNER.workspace_id);
    workspace = await svc.load(OWNER.workspace_id);
  }
  render();
}

export function refresh(): void {
  if (root) render();
}

export function goto(screen: Screen): void {
  const hash = screen === "planner" ? "#/planner" : `#/${screen}`;
  if (location.hash !== hash) location.hash = hash;
  else {
    ui.screen = screen;
    render();
  }
}


function currentSalePrice(lot: ShowLot): number | null {
  const raw = ui.salePrice || (lot.target === null ? "" : (lot.target / 100).toFixed(2));
  if (!raw.trim()) return null;
  const parsed = parseMoney(raw);
  if (parsed === null || Number.isNaN(parsed)) return null;
  return parsed;
}

function saleNeedsLossAck(lot: ShowLot): boolean {
  const price = currentSalePrice(lot);
  if (price === null) return false;
  const ev = evaluateLot({
    cost_cents: lot.cost_snapshot,
    other_cost_cents: lot.other_cost,
    target_cents: price,
    qty: lot.qty,
    feeRule: show().fee_rule,
    scheduled_at: show().scheduled_at,
  });
  return ev.eligibility.requiresLossConfirm;
}

function parseRoute(): Screen {
  const raw = location.hash.replace(/^#/, "") || "/";
  return ROUTES[raw] ?? "planner";
}

function show(): Show {
  return workspace.shows.find((row) => row.id === FIXTURE_SHOW_ID) ?? workspace.shows[0];
}

function includedLots(): ShowLot[] {
  const id = show().id;
  return workspace.lots.filter((lot) => lot.show_id === id && !lot.excluded).sort((a, b) => a.position - b.position);
}

function productName(productId: string): { name: string; sku: string; category: string } {
  const product = workspace.products.find((row) => row.id === productId);
  return { name: product?.name ?? "Unknown", sku: product?.sku ?? "", category: product?.category ?? "" };
}

function evalFor(lot: ShowLot): EvaluationResult {
  const current = show();
  return evaluateLot({
    cost_cents: lot.cost_snapshot,
    other_cost_cents: lot.other_cost,
    target_cents: lot.target,
    qty: lot.qty,
    excluded: lot.excluded,
    feeRule: current.fee_rule,
    scheduled_at: current.scheduled_at,
  });
}

function statusLabel(row: EvaluationResult): string {
  if (row.profitStatus === "AT_BREAK_EVEN") return "At break-even";
  if (row.profitStatus === "PROFITABLE") return "Costs covered";
  if (row.profitStatus === "BELOW_BREAK_EVEN") return "Below break-even";
  if (row.issues.some((issue) => issue.code === "MISSING_DATA")) return "Missing data";
  return row.issues[0]?.code ?? "Unknown";
}

function statusClass(row: EvaluationResult): string {
  if (row.profitStatus === "AT_BREAK_EVEN") return "even";
  if (row.profitStatus === "PROFITABLE") return "ok";
  if (row.profitStatus === "BELOW_BREAK_EVEN") return "bad";
  return "amber";
}

function visibleLots(): ShowLot[] {
  const q = ui.query.trim().toLowerCase();
  return includedLots().filter((lot) => {
    const ev = evalFor(lot);
    const meta = productName(lot.product_id);
    if (ui.riskOnly && ev.eligibility.canVerify) return false;
    if (!q) return true;
    return `${meta.name} ${meta.sku}`.toLowerCase().includes(q);
  });
}

function snapshotUndo(): void {
  undoStack.push(structuredClone(workspace));
  if (undoStack.length > 40) undoStack.shift();
}

async function undo(): Promise<void> {
  const previous = undoStack.pop();
  if (!previous) {
    ui.notice = "Nothing to undo.";
    render();
    return;
  }
  await svc.restore(OWNER.workspace_id, previous);
  workspace = await svc.load(OWNER.workspace_id);
  ui.notice = "Undone.";
  render();
}

function parseRouteLabel(screen: Screen): string {
  return {
    planner: "Show Planner",
    products: "Products",
    "profit-check": "Profit Check",
    "show-card": "Show Card",
    overview: "Overview",
    review: "Show Review",
    settings: "Settings",
  }[screen];
}

function shell(main: string, hideChrome = false): string {
  if (hideChrome) return main;
  const s = ui.screen;
  const nav = (screen: Screen, label: string) =>
    `<a class="nav ${s === screen ? "active" : ""}" href="#/${screen}">${escapeHtml(label)}</a>`;
  return `<div class="shell">
    <aside class="sidebar">
      <div class="brand"><span class="brandmark" aria-hidden="true">L</span>LiveCart</div>
      <div class="workspace"><span class="avatar">VC</span>${escapeHtml(SHOP)}<span class="chev">⌄</span></div>
      <div>
        <div class="navlabel">WORKSPACE</div>
        ${nav("overview", "Overview")}
        ${nav("planner", "Show Planner")}
        ${nav("products", "Products")}
        ${nav("profit-check", "Profit Check")}
        ${nav("show-card", "Show Card")}
        ${nav("review", "Show Review")}
        ${nav("settings", "Settings")}
      </div>
      <div class="sideintro">Profit clarity.<br>Before every show.</div>
      <div class="sidebottom"><span class="avatar">JD</span><div><b>${escapeHtml(SELLER)}</b><br><small class="muted">Owner · sample workspace</small></div></div>
    </aside>
    <div class="main">
      <div class="top">
        <div class="crumb"><span class="sample">SAMPLE DATA</span> LiveCart · ${escapeHtml(parseRouteLabel(s))}</div>
        <div class="topright">
          <span class="owner-badge">Owner · sample workspace</span>
          <button class="btn" type="button" data-action="undo" ${undoStack.length ? "" : "disabled"}>Undo</button>
        </div>
      </div>
      <div class="content">${main}</div>
      <nav class="bottomnav" aria-label="Primary">
        ${nav("planner", "Planner")}
        ${nav("profit-check", "Issues")}
        ${nav("show-card", "Card")}
        ${nav("review", "Review")}
      </nav>
    </div>
  </div>`;
}

function heading(title: string, sub: string, actions = ""): string {
  const current = show();
  return `<div class="heading"><div><div class="eyebrow">Revision ${current.revision} · ${escapeHtml(current.plan_state)}</div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(sub)}</p></div><div class="actions">${actions}</div></div>`;
}

function noticeBar(): string {
  if (!ui.notice) return "";
  return `<p class="notice" role="status">${escapeHtml(ui.notice)}</p>`;
}

function moneyField(id: string, cents: number | null, label: string): string {
  const value = cents === null ? "" : (cents / 100).toFixed(2);
  return `<label class="sr-only" for="${escapeHtml(id)}">${escapeHtml(label)}</label>
    <input class="input money" id="${escapeHtml(id)}" data-focus="${escapeHtml(id)}" inputmode="decimal" value="${escapeHtml(value)}" placeholder="0.00">`;
}

function pill(row: EvaluationResult): string {
  return `<span class="chip ${statusClass(row)}">${escapeHtml(statusLabel(row))}</span>`;
}

function metrics(): string {
  const lots = includedLots();
  const rows = lots.map(evalFor);
  const eligible = rows.filter((row) => row.eligibility.canVerify).length;
  const known = rows.filter((row) => row.profit_cents !== null);
  const subtotal = known.length ? known.reduce((sum, row) => sum + (row.profit_cents as number), 0) : null;
  const below = rows.filter((row) => row.profitStatus === "BELOW_BREAK_EVEN").length;
  const missing = rows.filter((row) => row.issues.some((issue) => issue.code === "MISSING_DATA")).length;
  return `<div class="metrics">
    <div class="metric"><span class="title">Included lots</span><strong>${lots.length}</strong><small>In this show</small></div>
    <div class="metric"><span class="title">Costs covered</span><strong class="good">${eligible}/${lots.length}</strong><small>Includes break-even</small></div>
    <div class="metric"><span class="title">Below break-even</span><strong class="bad">${below}</strong><small>Review target price</small></div>
    <div class="metric"><span class="title">Missing data</span><strong>${missing}</strong><small>Unknown, not $0</small></div>
    <div class="metric"><span class="title">Estimated profit</span><strong>${subtotal === null ? "—" : formatCents(subtotal)}</strong><small>${known.length} calculable</small></div>
  </div>`;
}

function renderProducts(): string {
  const rows = workspace.products.filter((product) => {
    const q = ui.query.trim().toLowerCase();
    if (!q) return true;
    return `${product.name} ${product.sku}`.toLowerCase().includes(q);
  });
  const body = rows
    .map((product) => {
      const inShow = workspace.lots.some((lot) => lot.product_id === product.id && !lot.excluded);
      return `<tr>
        <td>${escapeHtml(product.name)}<br><small>${escapeHtml(product.sku)}</small></td>
        <td>${moneyField(`cost-${product.id}`, product.default_cost, "Library cost")}</td>
        <td>${moneyField(`target-${product.id}`, product.default_target, "Default target")}</td>
        <td>${inShow ? "In show" : `<button class="btn" data-action="include-product" data-id="${escapeHtml(product.id)}" type="button">Include</button>`}</td>
      </tr>`;
    })
    .join("");
  return heading("Products", "Library defaults. Changing a catalog price does not rewrite an existing show lot.")
    + noticeBar()
    + `<div class="toolbar"><input class="input" id="search" placeholder="Search products or SKU" value="${escapeHtml(ui.query)}"></div>
      <section class="panel"><div class="data-table-wrap"><table class="data-table"><thead><tr><th>Product</th><th>Cost</th><th>Default target</th><th></th></tr></thead><tbody>${body}</tbody></table></div></section>`;
}

function renderPlanner(): string {
  const filterOn = Boolean(ui.query.trim() || ui.riskOnly);
  const lots = visibleLots();
  const rows = lots
    .map((lot) => {
      const ev = evalFor(lot);
      const meta = productName(lot.product_id);
      return `<tr data-lot="${escapeHtml(lot.id)}">
        <td>
          <button class="btn btn-reorder" data-action="up" data-id="${escapeHtml(lot.id)}" type="button" aria-label="Move up">↑</button>
          <button class="btn btn-reorder" data-action="down" data-id="${escapeHtml(lot.id)}" type="button" aria-label="Move down">↓</button>
        </td>
        <td>${escapeHtml(meta.name)}<br><small>${escapeHtml(meta.sku)}</small></td>
        <td>${moneyField(`lot-cost-${lot.id}`, lot.cost_snapshot, "Show cost")}</td>
        <td>${moneyField(`lot-target-${lot.id}`, lot.target, "Show target")}</td>
        <td>${ev.floor_cents === null ? "—" : formatCents(ev.floor_cents)}</td>
        <td>${displayProfit(ev.profit_cents, ev.profitStatus)}</td>
        <td>${pill(ev)}</td>
        <td><button class="btn" data-action="exclude" data-id="${escapeHtml(lot.id)}" type="button">Exclude</button></td>
      </tr>`;
    })
    .join("");
  const cards = lots
    .map((lot) => {
      const ev = evalFor(lot);
      const meta = productName(lot.product_id);
      return `<article class="lot-card panel" data-lot="${escapeHtml(lot.id)}">
        <header class="lot-card-head">
          <div class="lot-card-order">
            <button class="btn btn-reorder" data-action="up" data-id="${escapeHtml(lot.id)}" type="button" aria-label="Move up">↑</button>
            <button class="btn btn-reorder" data-action="down" data-id="${escapeHtml(lot.id)}" type="button" aria-label="Move down">↓</button>
          </div>
          <div class="lot-card-title"><b>${escapeHtml(meta.name)}</b><small>${escapeHtml(meta.sku)}</small></div>
          ${pill(ev)}
          <button class="btn" data-action="exclude" data-id="${escapeHtml(lot.id)}" type="button">Exclude</button>
        </header>
        <dl class="lot-card-grid">
          <div><dt>Cost</dt><dd>${moneyField(`m-lot-cost-${lot.id}`, lot.cost_snapshot, "Show cost")}</dd></div>
          <div><dt>Target</dt><dd>${moneyField(`m-lot-target-${lot.id}`, lot.target, "Show target")}</dd></div>
          <div><dt>Floor</dt><dd>${ev.floor_cents === null ? "—" : formatCents(ev.floor_cents)}</dd></div>
          <div><dt>Status</dt><dd>${escapeHtml(statusLabel(ev))}</dd></div>
        </dl>
      </article>`;
    })
    .join("");
  return heading(
    "Show Planner",
    "Set the selling order, then review issues and verify the plan.",
    `<button class="btn" data-action="goto-check" type="button">Review issues</button>
     <button class="btn primary" data-action="verify" type="button">Verify plan</button>`,
  )
    + noticeBar()
    + metrics()
    + (filterOn ? `<p class="notice banner warn">A filter is on. Reorder only swaps visible lots.</p>` : "")
    + `<div class="toolbar"><input class="input" id="search" placeholder="Search lots or SKU" value="${escapeHtml(ui.query)}">
        <button class="btn ${ui.riskOnly ? "primary" : ""}" data-action="toggle-risk" type="button">Needs attention</button></div>
      <section class="panel planner-desktop"><div class="data-table-wrap"><table class="data-table"><thead><tr><th>Order</th><th>Lot</th><th>Cost</th><th>Target</th><th>Floor</th><th>Profit</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></section>
      <section class="lot-cards" aria-label="Show lots">${cards}</section>`;
}

function renderProfitCheck(): string {
  const issues = includedLots()
    .map((lot) => ({ lot, ev: evalFor(lot) }))
    .filter((row) => !row.ev.eligibility.canVerify);
  const cards = issues
    .map(({ lot, ev }) => {
      const meta = productName(lot.product_id);
      const floorBtn =
        ev.profitStatus === "BELOW_BREAK_EVEN" && ev.floor_cents !== null
          ? `<button class="btn primary" data-action="set-floor" data-id="${escapeHtml(lot.id)}" type="button">Set to floor ${formatCents(ev.floor_cents)}</button>`
          : "";
      return `<article class="panel issue" data-row="${escapeHtml(lot.id)}">
        <h2>${escapeHtml(meta.name)}</h2>
        <p>${pill(ev)} ${escapeHtml(ev.issues[0]?.message ?? "")}</p>
        <p>Cost ${moneyField(`fix-cost-${lot.id}`, lot.cost_snapshot, "Cost")} · Target ${moneyField(`fix-target-${lot.id}`, lot.target, "Target")}</p>
        ${floorBtn}
      </article>`;
    })
    .join("");
  return heading(
    "Profit Check",
    "Resolve every issue, then verify. A stale plan must be checked again first.",
    `<button class="btn primary" data-action="verify" type="button">Verify plan</button>`,
  )
    + noticeBar()
    + metrics()
    + (cards || `<section class="panel"><p>All included lots are costs-covered or at break-even.</p></section>`);
}

function renderShowCard(): string {
  const current = show();
  const lots = includedLots();
  if (current.plan_state !== "VERIFIED") {
    return heading("Show Card", "Verify a current plan before recording simulated sales.")
      + noticeBar()
      + `<section class="panel"><p>Plan status: <b>${escapeHtml(current.plan_state)}</b>. A stale or draft plan cannot be used to sell.</p>
         <button class="btn primary" data-action="goto-check" type="button">Review plan</button>
         <p class="tiny muted">The live comment router below works without a verified plan.</p></section>`
      + `<div id="classify-panel">${hybridPanel(false)}</div>`;
  }
  if (!lots.length) return heading("Show Card", "No lots in this show.") + noticeBar();
  ui.cardIndex = Math.max(0, Math.min(ui.cardIndex, lots.length - 1));
  const lot = lots[ui.cardIndex];
  const ev = evalFor(lot);
  const meta = productName(lot.product_id);
  const next = lots[ui.cardIndex + 1];
  const outcome = workspace.outcomes.find((row) => row.show_lot_id === lot.id);
  const sold = outcome?.state === "SOLD";
  const skipped = outcome?.state === "SKIPPED";
  const sessionRow = workspace.sessions.find((row) => row.show_id === current.id && (row.state === "IN_PROGRESS" || row.state === "PAUSED" || row.state === "SCHEDULED"));
  const snapshotId = current.last_verified_snapshot_id ?? "—";
  const floor = ev.floor_cents === null ? "unknown" : formatCents(ev.floor_cents);
  const nextBlock = next
    ? `<div class="up-next"><div class="eyebrow">Up next</div><b>${escapeHtml(productName(next.product_id).name)}</b> · floor ${evalFor(next).floor_cents === null ? "—" : formatCents(evalFor(next).floor_cents as number)}</div>`
    : `<div class="up-next">End of the run sheet.</div>`;
  return `<div class="live-shell live-grid ${sold ? "lot-sold" : "lot-unsold"}">
    <div class="live-main">
    ${noticeBar()}
    ${hybridStrip()}
    <p class="eyebrow">LiveCart Show Card · ${escapeHtml(current.plan_state)} · rev ${current.revision}</p>
    <h1>${escapeHtml(meta.name)}</h1>
    <p class="muted">${escapeHtml(meta.sku)} · ${sold ? "SOLD" : skipped ? "SKIPPED" : "UNSOLD"}</p>
    <p class="eyebrow">Do not sell below</p>
    <p class="floor-hero" data-testid="floor-hero">${escapeHtml(floor)}</p>
    <p>Expected profit ${displayProfit(ev.profit_cents, ev.profitStatus)} ${pill(ev)}</p>
    <p class="tiny muted">Session ${escapeHtml(sessionRow?.id ?? "not started")} · Snapshot ${escapeHtml(snapshotId)}</p>
    ${nextBlock}
    <label class="field">Sale price <input class="input" id="sale-price" inputmode="decimal" value="${escapeHtml(ui.salePrice || (lot.target === null ? "" : (lot.target / 100).toFixed(2)))}"></label>
    <label class="checkline" id="loss-ack-line"${saleNeedsLossAck(lot) ? "" : " hidden"}><input id="loss-ack" type="checkbox"> I acknowledge this simulated sale is below break-even. The confirmation is bound to this price and snapshot.</label>
    <div class="card-cta">
      <button class="btn" data-action="prev-lot" type="button">Back</button>
      <button class="btn" data-action="skip-lot" type="button" ${sold || skipped ? "disabled" : ""}>Skip</button>
      <button class="btn sold" data-action="sold" type="button" ${sold || skipped ? "disabled" : ""}>Sold</button>
      <button class="btn primary" data-action="next-lot" type="button">Next</button>
    </div>
    <p class="tiny muted">Press and hold End show for 800ms to finish. Simulated only — no payment is taken.</p>
    <button class="btn" id="end-show" type="button" aria-describedby="end-help">End show</button>
    <p id="end-help" class="sr-only">Press and hold End show for 800 milliseconds to confirm.</p>
    </div>
    <aside class="live-side" id="classify-panel">${hybridPanel(true)}</aside>
  </div>`;
}

function renderOverview(): string {
  return heading("Overview", `${SHOP} · Saturday Vintage Drop`) + noticeBar() + metrics()
    + `<section class="panel"><p>Use Planner → Profit Check → Verify → Show Card. This demo is Owner-only and uses a localStorage adapter, not Postgres.</p>
       <button class="btn primary" data-action="goto-planner" type="button">Open planner</button>
       <button class="btn" data-action="export-pdf" type="button">Export Show Card PDF</button></section>`
    + `<div id="classify-panel">${hybridPanel(false)}</div>`;
}

function hybridPanel(dark: boolean): string {
  return hybrid ? renderHybridPanel(hybrid, { dark }) : "";
}

/** One-line hybrid status at the top of the Show Card, linking to the live feed. */
function hybridStrip(): string {
  if (!hybrid) return "";
  const last = hybrid.session.feed[0];
  const lastText = last
    ? (() => {
        const b = badgeFor(last.result);
        return `Last: <b>${b.label}</b> · ${escapeHtml(b.model)} · ${formatLatency(last.latencyMs)}`;
      })()
    : "No comments yet";
  return `<a class="hstrip" href="#hybrid-panel" data-testid="hybrid-strip">Hybrid AI · ${hybrid.session.feed.length} classified · ${lastText} →</a>`;
}

function renderReview(): string {
  return heading("Show Review", "Confirmed vs estimated profit after the show") + noticeBar() + metrics()
    + `<section class="panel"><p>confirmed_profit stays unknown until actual costs and fees are confirmed. Integrations are out of scope.</p></section>`;
}

function renderSettings(): string {
  const fee = show().fee_rule;
  return heading("Settings", "Fee rules apply to open shows only")
    + noticeBar()
    + `<section class="panel">
        <p><b>${escapeHtml(fee.id)}</b> · ${escapeHtml(fee.verification_status)}</p>
        <p class="muted">${escapeHtml(fee.source)} Effective ${escapeHtml(fee.effectiveDate)}. This is a synthetic example, not a platform policy.</p>
      </section>`;
}

function screenBody(): string {
  switch (ui.screen) {
    case "products":
      return renderProducts();
    case "planner":
      return renderPlanner();
    case "profit-check":
      return renderProfitCheck();
    case "show-card":
      return renderShowCard();
    case "overview":
      return renderOverview();
    case "review":
      return renderReview();
    case "settings":
      return renderSettings();
    default:
      return renderPlanner();
  }
}

function render(): void {
  if (!root || !workspace) return;
  const hide = ui.screen === "show-card" && show().plan_state === "VERIFIED";
  // Live feed updates re-render the screen; keep the comment box focused while typing.
  const active = document.activeElement as HTMLInputElement | null;
  const keepComment = active?.id === "live-comment" ? active.selectionStart ?? active.value.length : null;
  root.innerHTML = shell(screenBody(), hide);
  bind();
  if (keepComment !== null) {
    const box = root.querySelector<HTMLInputElement>("#live-comment");
    if (box) {
      box.focus();
      box.setSelectionRange(keepComment, keepComment);
    }
  }
  if (ui.pendingFocus) {
    const el = root.querySelector<HTMLInputElement>(`[data-focus="${CSS.escape(ui.pendingFocus)}"]`);
    if (el) {
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    }
    ui.pendingFocus = null;
  }
  onRedraw?.();
}

function bind(): void {
  root.querySelector("[data-action='undo']")?.addEventListener("click", () => void undo());
  root.querySelector("[data-action='goto-check']")?.addEventListener("click", () => goto("profit-check"));
  root.querySelector("[data-action='goto-planner']")?.addEventListener("click", () => goto("planner"));
  root.querySelector("[data-action='toggle-risk']")?.addEventListener("click", () => {
    ui.riskOnly = !ui.riskOnly;
    ui.notice = ui.riskOnly ? "Showing lots that need attention." : "";
    render();
  });
  root.querySelector("#search")?.addEventListener("input", (event) => {
    ui.query = (event.target as HTMLInputElement).value;
    // Re-render lists but keep focus on search
    ui.pendingFocus = "search";
    (event.target as HTMLInputElement).id = "search";
    render();
  });
  // search focus id
  const search = root.querySelector<HTMLInputElement>("#search");
  if (search) search.setAttribute("data-focus", "search");

  root.querySelector("[data-action='verify']")?.addEventListener("click", () => void verifyPlan());
  root.querySelector("[data-action='export-pdf']")?.addEventListener("click", () => {
    window.print();
  });

  root.querySelectorAll("[data-action='include-product']").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = (btn as HTMLElement).dataset.id ?? "";
      const meta = workspace.products.find((row) => row.id === id);
      void mutate(
        () => svc.includeProduct(OWNER, show().id, id),
        `${meta?.name ?? id} included in the show from the catalog.`,
      );
    });
  });
  root.querySelectorAll("[data-action='exclude']").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = (btn as HTMLElement).dataset.id ?? "";
      void mutate(() => svc.patchLot(OWNER, id, { excluded: true }), `${id} excluded.`);
    });
  });
  root.querySelectorAll("[data-action='up'], [data-action='down']").forEach((btn) => {
    btn.addEventListener("click", () => void reorder((btn as HTMLElement).dataset.id ?? "", (btn as HTMLElement).dataset.action as "up" | "down"));
  });
  root.querySelectorAll("[data-action='set-floor']").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = (btn as HTMLElement).dataset.id ?? "";
      const ev = evalFor(workspace.lots.find((lot) => lot.id === id)!);
      if (ev.floor_cents === null) return;
      void mutate(() => svc.patchLot(OWNER, id, { target: ev.floor_cents }), `Target set to the safe floor ${formatCents(ev.floor_cents)}.`);
    });
  });

  root.querySelectorAll("input.money").forEach((input) => {
    input.addEventListener("change", () => void commitMoney(input as HTMLInputElement));
    input.addEventListener("keydown", (event) => {
      if ((event as KeyboardEvent).key === "Enter") void commitMoney(input as HTMLInputElement);
    });
  });

  root.querySelector("[data-action='prev-lot']")?.addEventListener("click", () => {
    ui.cardIndex = Math.max(0, ui.cardIndex - 1);
    render();
  });
  root.querySelector("[data-action='next-lot']")?.addEventListener("click", () => {
    ui.cardIndex = Math.min(includedLots().length - 1, ui.cardIndex + 1);
    render();
  });
  root.querySelector("[data-action='skip-lot']")?.addEventListener("click", () => void record("skip"));
  root.querySelector("[data-action='sold']")?.addEventListener("click", () => void record("sold"));
  const sale = root.querySelector<HTMLInputElement>("#sale-price");
  sale?.addEventListener("input", () => {
    ui.salePrice = sale.value;
    const lot = includedLots()[ui.cardIndex];
    const line = root.querySelector<HTMLElement>("#loss-ack-line");
    if (lot && line) line.hidden = !saleNeedsLossAck(lot);
  });

  const end = root.querySelector<HTMLButtonElement>("#end-show");
  if (end) {
    const onDown = (event: PointerEvent) => {
      event.preventDefault();
      endPress.start(Date.now());
      const timer = window.setInterval(() => {
        if (endPress.tick(Date.now()) === "fired") {
          window.clearInterval(timer);
          ui.notice = "Show ended (simulated).";
          goto("review");
        }
      }, 50);
      const stop = () => {
        window.clearInterval(timer);
        endPress.cancel();
      };
      end.addEventListener("pointerup", stop, { once: true });
      end.addEventListener("pointerleave", stop, { once: true });
    };
    end.addEventListener("pointerdown", onDown);
  }

  const panel = root.querySelector("#hybrid-panel");
  if (panel && hybrid) bindHybridPanel(panel, hybrid);
  root.querySelector<HTMLAnchorElement>("[data-testid='hybrid-strip']")?.addEventListener("click", (event) => {
    event.preventDefault();
    root.querySelector("#hybrid-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
}

async function commitMoney(input: HTMLInputElement): Promise<void> {
  const parsed = parseMoney(input.value);
  if (input.value.trim() && (parsed === null || Number.isNaN(parsed))) {
    ui.notice = "Enter a valid amount such as 1,000.00 or .50.";
    ui.pendingFocus = input.id;
    render();
    return;
  }
  const value = input.value.trim() ? parsed : null;
  ui.pendingFocus = input.id;
  if (input.id.startsWith("cost-")) {
    await mutate(() => svc.patchProduct(OWNER, input.id.slice(5), { default_cost: value }), "Library cost saved.");
  } else if (input.id.startsWith("target-")) {
    await mutate(() => svc.patchProduct(OWNER, input.id.slice(7), { default_target: value }), "Library target saved. Existing show lots were not changed.");
  } else if (input.id.startsWith("lot-cost-") || input.id.startsWith("m-lot-cost-")) {
    const id = input.id.startsWith("m-lot-cost-") ? input.id.slice(11) : input.id.slice(9);
    await mutate(() => svc.patchLot(OWNER, id, { cost_snapshot: value }), "Show lot cost updated.");
  } else if (input.id.startsWith("lot-target-") || input.id.startsWith("m-lot-target-") || input.id.startsWith("fix-target-")) {
    const id = input.id.startsWith("m-lot-target-") ? input.id.slice(13) : input.id.slice(11);
    await mutate(() => svc.patchLot(OWNER, id, { target: value }), "Show lot target updated.");
  } else if (input.id.startsWith("fix-cost-")) {
    await mutate(() => svc.patchLot(OWNER, input.id.slice(9), { cost_snapshot: value }), "Show lot cost updated.");
  }
}

async function mutate(fn: () => Promise<unknown>, notice = "Saved."): Promise<void> {
  return enqueueWrite(async () => {
    snapshotUndo();
    try {
      await fn();
      workspace = await svc.load(OWNER.workspace_id);
      ui.notice = notice;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Save failed";
      ui.notice = message;
      console.error("LiveCart mutate failed", error);
    }
    render();
  });
}

async function verifyPlan(): Promise<void> {
  snapshotUndo();
  try {
    const current = show();
    if (current.plan_state !== "CHECKED") {
      await svc.checkPlan(OWNER, current.id);
    }
    const snap = await svc.verifyPlan(OWNER, current.id);
    workspace = await svc.load(OWNER.workspace_id);
    // start a session so sales can be recorded
    const active = workspace.sessions.find((row) => row.show_id === current.id && (row.state === "IN_PROGRESS" || row.state === "PAUSED"));
    if (!active && workspace.shows[0].plan_state === "VERIFIED") {
      try {
        await svc.startSession(OWNER, current.id);
      } catch {
        /* already exists */
      }
      workspace = await svc.load(OWNER.workspace_id);
    }
    ui.notice = `Verified snapshot ${snap.id}.`;
    goto("show-card");
  } catch (error) {
    workspace = await svc.load(OWNER.workspace_id);
    ui.notice = error instanceof Error ? error.message : "Verification blocked.";
    render();
  }
}

async function reorder(id: string, direction: "up" | "down"): Promise<void> {
  const filterOn = Boolean(ui.query.trim() || ui.riskOnly);
  const visible = visibleLots();
  const source = filterOn ? visible : includedLots();
  const index = source.findIndex((lot) => lot.id === id);
  const other = source[index + (direction === "up" ? -1 : 1)];
  if (index < 0 || !other) {
    ui.notice = filterOn ? "Reorder is limited to the visible list while a filter is on." : "Can't move further.";
    render();
    return;
  }
  const posA = workspace.lots.find((lot) => lot.id === id)!.position;
  const posB = other.position;
  await mutate(async () => {
    await svc.patchLot(OWNER, other.id, { position: -1 });
    await svc.patchLot(OWNER, id, { position: posB });
    await svc.patchLot(OWNER, other.id, { position: posA });
  }, filterOn ? "Reordered within the visible list only." : "Selling order updated.");
}

async function record(type: "sold" | "skip"): Promise<void> {
  const lots = includedLots();
  const lot = lots[ui.cardIndex];
  if (!lot) return;
  const active = workspace.sessions.find((row) => row.show_id === show().id && (row.state === "IN_PROGRESS" || row.state === "PAUSED"));
  if (!active) {
    ui.notice = "Start a verified session before recording.";
    render();
    return;
  }
  snapshotUndo();
  try {
    if (active.state === "PAUSED") {
      await svc.applyAndResume(OWNER, active.id);
    }
    if (type === "skip") {
      await svc.recordSale(OWNER, active.id, lot.id, { type: "skip" });
      ui.notice = "Lot skipped (simulated).";
    } else {
      const price = parseMoney(ui.salePrice || (lot.target === null ? "" : (lot.target / 100).toFixed(2)));
      if (price === null || Number.isNaN(price)) throw new Error("Enter a valid sale price.");
      const ev = evaluateLot({
        cost_cents: lot.cost_snapshot,
        other_cost_cents: lot.other_cost,
        target_cents: price,
        qty: lot.qty,
        feeRule: show().fee_rule,
        scheduled_at: show().scheduled_at,
      });
      let confirm: { confirmation_id: string } | undefined;
      if (ev.eligibility.requiresLossConfirm) {
        const ack = root.querySelector<HTMLInputElement>("#loss-ack");
        if (!ack?.checked) throw new Error("Acknowledge the simulated loss to record this result.");
        const token = await svc.issueLossConfirmation(OWNER, active.id, lot.id, price);
        confirm = { confirmation_id: token.id };
      }
      await svc.recordSale(OWNER, active.id, lot.id, { type: "sold", price, confirmLoss: confirm });
      ui.notice = "Synthetic sale recorded.";
    }
    workspace = await svc.load(OWNER.workspace_id);
    ui.salePrice = "";
    ui.cardIndex = Math.min(lots.length - 1, ui.cardIndex + 1); // auto-advance
  } catch (error) {
    workspace = await svc.load(OWNER.workspace_id);
    ui.notice = error instanceof Error ? error.message : "Could not record.";
  }
  render();
}

// silence unused import if shop aliases differ
