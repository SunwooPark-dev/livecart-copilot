import { SaleSession } from "../ai/saleSession";
import { SYNTHETIC_FEE, formatUsd, type FeeSettings } from "../show/fees";
import { LongPress, END_SHOW_HOLD_MS } from "../show/longPress";
import {
  computeOverview,
  emptyLot,
  lotStatus,
  moveLot,
  type Lot,
  type LotComputation,
  type LotState,
} from "../show/lots";
import {
  SAMPLE_LOTS,
  SAMPLE_SELLER_NAME,
  SAMPLE_SHOP_NAME,
  SAMPLE_SHOW_TITLE,
  SAMPLE_SHOW_WHEN,
} from "../show/sampleData";
import type { RouterProvider } from "../types";
import { escapeHtml } from "./escape";

export type Screen =
  | "overview"
  | "products"
  | "planner"
  | "profit-check"
  | "show-card"
  | "review"
  | "settings"
  | "comments";

const ROUTES: Record<string, Screen> = {
  "/": "overview",
  "/overview": "overview",
  "/products": "products",
  "/planner": "planner",
  "/profit-check": "profit-check",
  "/show-card": "show-card",
  "/review": "review",
  "/settings": "settings",
  "/comments": "comments",
};

type AppState = {
  screen: Screen;
  lots: Lot[];
  fees: FeeSettings;
  query: string;
  riskOnly: boolean;
  selectedId: string | null;
  excludedIds: Set<string>;
  currentIndex: number;
  live: boolean;
  pendingAction: { type: "set-bep" | "exclude"; id: string } | null;
  notice: string;
  commentDraft: string;
  classifyLive: boolean;
};

const state: AppState = {
  screen: "products",
  lots: SAMPLE_LOTS.map((lot) => ({ ...lot, hookLines: [...lot.hookLines] })),
  fees: { ...SYNTHETIC_FEE },
  query: "",
  riskOnly: false,
  selectedId: null,
  excludedIds: new Set(),
  currentIndex: 0,
  live: false,
  pendingAction: null,
  notice: "",
  commentDraft: "",
  classifyLive: false,
};

const endPress = new LongPress(END_SHOW_HOLD_MS);

function activeLots(): Lot[] {
  return state.lots.filter((lot) => !state.excludedIds.has(lot.id));
}

function parseRoute(): Screen {
  const raw = location.hash.replace(/^#/, "") || "/products";
  const path = raw.startsWith("/") ? raw : `/${raw}`;
  return ROUTES[path] ?? "products";
}

export function goto(screen: Screen): void {
  const path = screen === "overview" ? "/overview" : `/${screen}`;
  if (location.hash !== `#${path}`) location.hash = path;
  state.screen = screen;
  render();
}

function statusLabel(row: LotComputation): string {
  if (row.status === "READY" && row.expectedProfit === 0) return "At break-even";
  if (row.status === "READY") return "Ready";
  if (row.status === "BELOW_BEP") return "Below break-even";
  if (row.status === "MISSING_COST") return "Missing cost";
  if (row.status === "MISSING_PRICE") return "Missing price";
  if (row.status === "OUT_OF_STOCK") return "Out of stock";
  if (row.status === "INVALID_DATA") return "Invalid data";
  if (row.status === "UNKNOWN_FEES") return "Unknown fees";
  return row.status;
}

function statusClass(row: LotComputation): string {
  if (row.status === "READY") return "ok";
  if (row.status === "BELOW_BEP") return "bad";
  if (row.status === "MISSING_COST") return "amber";
  return "neutral";
}

function statusIcon(row: LotComputation): string {
  if (row.status === "READY") return "✓";
  if (row.status === "BELOW_BEP") return "!";
  if (row.status === "MISSING_COST") return "–";
  return "·";
}

function pill(row: LotComputation): string {
  return `<span class="chip ${statusClass(row)}" title="${escapeHtml(row.issues.map((i) => i.message).join("; ") || statusLabel(row))}"><span aria-hidden="true">${statusIcon(row)}</span> ${escapeHtml(statusLabel(row))}</span>`;
}

function tile(lot: Lot): string {
  return `<span class="thumb" aria-hidden="true">${escapeHtml(lot.tile)}</span>`;
}

function navItem(screen: Screen, label: string, icon: string, current: Screen): string {
  const href = screen === "overview" ? "#/overview" : `#/${screen}`;
  return `<a class="nav ${current === screen ? "active" : ""}" href="${href}">${icon}${escapeHtml(label)}</a>`;
}

const ICO = {
  overview: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10l9-7 9 7v10H5V10m4 10v-6h6v6"/></svg>`,
  planner: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16v15H4z M4 10h16 M8 3v6 M16 3v6"/></svg>`,
  products: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7l9-4 9 4-9 4z M3 7v10l9 4 9-4V7 M12 11v10"/></svg>`,
  review: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19V5 M4 19h16 M8 15v-4 M12 15V7 M16 15v-7"/></svg>`,
  settings: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19"/></svg>`,
};

function shell(main: string, opts?: { hideChrome?: boolean }): string {
  if (opts?.hideChrome) return main;
  const s = state.screen;
  return `<div class="shell">
    <aside class="sidebar">
      <div class="brand"><span class="brandmark" aria-hidden="true">L</span>LiveCart</div>
      <div class="workspace"><span class="avatar">VC</span>${escapeHtml(SAMPLE_SHOP_NAME)}<span class="chev">⌄</span></div>
      <div>
        <div class="navlabel">WORKSPACE</div>
        ${navItem("overview", "Overview", ICO.overview, s)}
        ${navItem("planner", "Show Planner", ICO.planner, s)}
        ${navItem("products", "Products", ICO.products, s)}
        ${navItem("review", "Show Review", ICO.review, s)}
        ${navItem("settings", "Settings", ICO.settings, s)}
      </div>
      <div class="sideintro">Profit clarity.<br>Before every show.</div>
      <div class="sidebottom"><span class="avatar">JD</span><div><b>${escapeHtml(SAMPLE_SELLER_NAME)}</b><br><small class="muted">Sample workspace</small></div></div>
    </aside>
    <main class="main">
      <header class="top">
        <div class="crumb"><span>Workspace</span><span aria-hidden="true">/</span><strong>${escapeHtml(titleFor(s))}</strong></div>
        <div class="topright">
          <label class="sr-only" for="global-search">Search</label>
          <input class="search" id="global-search" placeholder="Search products, shows, or SKU" value="${escapeHtml(state.query)}" />
          <span class="sample">SAMPLE DATA</span>
        </div>
      </header>
      <div class="content" id="screen">${main}</div>
    </main>
    <nav class="bottomnav mobileonly" aria-label="Primary">
      <a class="tab ${s === "overview" ? "active" : ""}" href="#/overview">Home</a>
      <a class="tab ${s === "planner" || s === "profit-check" ? "active" : ""}" href="#/planner">Planner</a>
      <a class="tab ${s === "products" ? "active" : ""}" href="#/products">Products</a>
      <a class="tab ${s === "review" ? "active" : ""}" href="#/review">Review</a>
      <a class="tab ${s === "settings" ? "active" : ""}" href="#/settings">Settings</a>
    </nav>
  </div>`;
}

function titleFor(screen: Screen): string {
  const titles: Record<Screen, string> = {
    overview: "Overview",
    products: "Products",
    planner: "Show Planner",
    "profit-check": "Profit Check",
    "show-card": "Show Card",
    review: "Show Review",
    settings: "Settings",
    comments: "Live comments",
  };
  return titles[screen];
}

function screenBody(): string {
  switch (state.screen) {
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
    case "comments":
      return `<div class="panel"><h1>Live comments</h1><p class="muted">The classifier stays available during a show. Open <a href="#/show-card">Show Card</a> for the live cockpit, or use the drawer there.</p></div>`;
    default:
      return renderProducts();
  }
}

function renderOverview(): string {
  const metrics = computeOverview(activeLots(), state.fees);
  return heading(SAMPLE_SHOW_TITLE, `${SAMPLE_SHOW_WHEN} · ${metrics.productCount} products in this show`, previewButton())
    + kpiRow(metrics)
    + attentionBanner(metrics)
    + `<div class="cols"><div class="stack">${sellingTable(metrics, 10)}</div><div class="stack">${attentionList(metrics)}${quickActions()}</div></div>`;
}

function previewButton(): string {
  return `<a class="btn primary" href="#/show-card">Preview Show Plan</a>`;
}

function heading(title: string, sub: string, actions = ""): string {
  return `<div class="heading"><div><div class="eyebrow">LiveCart</div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(sub)}</p></div><div class="headact">${actions}</div></div>`;
}

function kpiRow(metrics: ReturnType<typeof computeOverview>): string {
  return `<section class="metrics" aria-label="Show readiness">
    ${metric("Products", String(metrics.productCount), "In this show")}
    ${metric("Ready to sell", `${metrics.readyCount}/${metrics.productCount}`, "Have cost, price, and margin", "ok")}
    ${metric("Below break-even", String(metrics.belowBreakEvenCount), "Will lose money at target price", metrics.belowBreakEvenCount ? "bad" : "")}
    ${metric("Missing cost", String(metrics.missingCostCount), "Add cost to calculate profit", metrics.missingCostCount ? "amber" : "")}
  </section>`;
}

function metric(label: string, value: string, hint: string, tone = ""): string {
  return `<article class="metric ${tone}"><div class="muted">${escapeHtml(label)}</div><div class="moneybig">${escapeHtml(value)}</div><p class="tiny muted">${escapeHtml(hint)}</p></article>`;
}

function attentionBanner(metrics: ReturnType<typeof computeOverview>): string {
  if (metrics.attentionCount === 0) return "";
  return `<div class="notice" role="status"><span class="noticeicon" aria-hidden="true">!</span><div><b>${metrics.attentionCount} product${metrics.attentionCount === 1 ? "" : "s"} need attention before you go live</b><p class="muted">Review missing costs and any lot priced below break-even.</p></div><a class="btn" href="#/profit-check">Review items</a></div>`;
}

function sellingTable(metrics: ReturnType<typeof computeOverview>, limit?: number): string {
  const rows = (limit ? metrics.rows.slice(0, limit) : metrics.rows)
    .map((row, index) => rowLine(row, index, "planner"))
    .join("");
  return `<section class="panel"><div class="panelhead"><div><h2>Selling Order</h2><p>Products in planned live selling order (${metrics.productCount} total)</p></div><a class="btn" href="#/planner">Edit order</a></div>
    <div class="desktop-table"><table class="table"><thead><tr><th>#</th><th>Product</th><th>Category</th><th>Cost</th><th>Fees</th><th>Min. Sell Price</th><th>Target Live Price</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="summaryline muted tiny">${metrics.readyCount} ready · ${metrics.belowBreakEvenCount} below break-even · ${metrics.missingCostCount} missing cost</div>
  </section>`;
}

function rowLine(row: LotComputation, index: number, mode: "products" | "planner"): string {
  const lot = row.lot;
  const cost = formatUsd(lot.cost);
  const fees = formatUsd(row.fees);
  const min = formatUsd(row.minSellPrice);
  const price = formatUsd(lot.targetPrice);
  const drag = mode === "planner" ? `draggable="true" data-index="${index}"` : "";
  return `<tr ${drag} data-id="${escapeHtml(lot.id)}">
    <td>${index + 1}</td>
    <td>${tile(lot)} <b>${escapeHtml(lot.name)}</b><br><small class="muted">${escapeHtml(lot.sku)}</small></td>
    <td><span class="chip">${escapeHtml(lot.category)}</span></td>
    <td>${mode === "planner" ? moneyInput(lot.id, "cost", lot.cost) : escapeHtml(cost)}</td>
    <td>${escapeHtml(fees)}</td>
    <td>${escapeHtml(min)}</td>
    <td>${mode === "planner" ? moneyInput(lot.id, "targetPrice", lot.targetPrice) : escapeHtml(price)}</td>
    <td>${pill(row)}</td>
  </tr>`;
}

function moneyInput(id: string, field: "cost" | "targetPrice", value: number | null): string {
  const display = value === null || value === undefined ? "" : String(value);
  return `<input class="input money" data-edit="${field}" data-id="${escapeHtml(id)}" value="${escapeHtml(display)}" inputmode="decimal" aria-label="${field === "cost" ? "Cost" : "Target live price"}">`;
}

function attentionList(metrics: ReturnType<typeof computeOverview>): string {
  const items = metrics.rows.filter((row) => !row.ready);
  return `<section class="panel"><div class="panelhead"><h2>Attention Needed</h2><span class="chip">${items.length} items</span></div>
    ${items.map((row) => `<a class="issue" href="#/profit-check"><div>${tile(row.lot)} <b>${escapeHtml(row.lot.name)}</b><br><small class="${statusClass(row)}">${escapeHtml(statusLabel(row))}</small><br><small class="muted">${row.issues[0]?.message ?? ""}</small></div></a>`).join("") || "<p class='muted'>No issues.</p>"}
  </section>`;
}

function quickActions(): string {
  return `<section class="panel"><div class="panelhead"><h2>Quick Actions</h2></div>
    <div class="actionlist">
      <a class="btn" href="#/products?focus=missing">Fix Missing Cost</a>
      <a class="btn" href="#/show-card">Preview Show Card</a>
      <button class="btn" data-action="print-run-sheet" type="button">Export Run Sheet</button>
    </div>
  </section>`;
}

function renderProducts(): string {
  const metrics = computeOverview(state.lots, state.fees);
  const q = state.query.trim().toLowerCase();
  const rows = metrics.rows.filter((row) => {
    if (state.riskOnly && row.ready) return false;
    if (!q) return true;
    const hay = `${row.lot.name} ${row.lot.sku} ${row.lot.category}`.toLowerCase();
    return hay.includes(q);
  });
  return heading("Products", "Search, filter, and inspect cost completeness", `<label class="btn">Import CSV<input type="file" id="csv-input" accept=".csv,text/csv" hidden></label><button class="btn primary" data-action="add-product" type="button">Add product</button>`)
    + kpiRow(metrics)
    + `<div class="filters"><button class="filter ${state.riskOnly ? "active" : ""}" data-action="toggle-risk" type="button">Needs attention</button></div>`
    + `<section class="panel"><div class="desktop-table"><table class="table"><thead><tr><th>Product</th><th>Category</th><th>Cost</th><th>Target price</th><th>Min. sell</th><th>Status</th></tr></thead><tbody>${rows.map((row, i) => rowLine(row, i, "planner")).join("")}</tbody></table></div></section>
      <p class="footnote muted tiny">Fees and break-even are calculated from the current fee rule. Numbers are not copied from a screenshot.</p>`;
}

function renderPlanner(): string {
  const metrics = computeOverview(activeLots(), state.fees);
  return heading(SAMPLE_SHOW_TITLE, `${SAMPLE_SHOW_WHEN} · Drag to change selling order`, `<a class="btn" href="#/profit-check">Profit Check</a>${previewButton()}`)
    + kpiRow(metrics)
    + attentionBanner(metrics)
    + sellingTable(metrics)
    + `<p class="footnote muted tiny">Inline edits update break-even immediately. Profit Check actions are never auto-applied.</p>`;
}

function renderProfitCheck(): string {
  const metrics = computeOverview(activeLots(), state.fees);
  const issues = metrics.rows.filter((row) => !row.ready);
  const pending = state.pendingAction
    ? metrics.rows.find((row) => row.lot.id === state.pendingAction!.id)
    : null;
  return heading("Resolve issues", `${issues.length} lot${issues.length === 1 ? "" : "s"} need a decision before you go live`, previewButton())
    + `<section class="panel"><div class="panelhead"><h2>Profit Check</h2><p>Actions preview first and are never applied automatically.</p></div>
    ${issues.map((row) => profitIssue(row)).join("") || "<p class='muted'>All calculable lots are ready.</p>"}
    ${pending ? previewImpact(pending) : ""}
    </section>`;
}

function profitIssue(row: LotComputation): string {
  const lot = row.lot;
  return `<article class="checkrow" data-id="${escapeHtml(lot.id)}">
    <div>${tile(lot)} <b>${escapeHtml(lot.name)}</b> ${pill(row)}<br>
      <small class="muted">Target ${formatUsd(lot.targetPrice)} · Floor ${formatUsd(row.minSellPrice)} · ${escapeHtml(row.issues[0]?.message ?? "")}</small>
    </div>
    <div class="headact">
      ${row.minSellPrice !== null ? `<button class="btn" type="button" data-action="preview-bep" data-id="${escapeHtml(lot.id)}">Set to break-even</button>` : ""}
      <button class="btn" type="button" data-action="focus-cost" data-id="${escapeHtml(lot.id)}">Review costs</button>
      <button class="btn danger" type="button" data-action="preview-exclude" data-id="${escapeHtml(lot.id)}">Exclude</button>
    </div>
  </article>`;
}

function previewImpact(row: LotComputation): string {
  const action = state.pendingAction!;
  if (action.type === "set-bep" && row.minSellPrice !== null) {
    return `<div class="notice" role="region" aria-live="polite"><b>Preview: set ${escapeHtml(row.lot.name)} to ${formatUsd(row.minSellPrice)}</b><p class="muted">This raises the target to the break-even floor. It will not be applied until you confirm.</p>
      <button class="btn primary" type="button" data-action="confirm-bep" data-id="${escapeHtml(row.lot.id)}">Confirm</button>
      <button class="btn" type="button" data-action="cancel-action">Cancel</button></div>`;
  }
  return `<div class="notice" role="region" aria-live="polite"><b>Preview: exclude ${escapeHtml(row.lot.name)} from this show</b><p class="muted">The product stays in inventory. Confirm to remove it from the selling order.</p>
    <button class="btn danger" type="button" data-action="confirm-exclude" data-id="${escapeHtml(row.lot.id)}">Confirm exclude</button>
    <button class="btn" type="button" data-action="cancel-action">Cancel</button></div>`;
}

function renderShowCard(): string {
  const lots = activeLots();
  const index = Math.min(state.currentIndex, Math.max(0, lots.length - 1));
  const current = lots[index];
  const next = lots[index + 1];
  if (!current) return heading("Show card", "No lots in this show.") + `<a class="btn" href="#/planner">Back to planner</a>`;
  const row = lotStatus(current, state.fees);
  const warn = current.cost === null
    ? `<div class="warn-banner" role="alert">COST REQUIRED — DO NOT SELL</div>`
    : row.belowBreakEven
      ? `<div class="warn-banner" role="alert">BELOW BREAK-EVEN — REVIEW PRICE</div>`
      : "";
  const facts = [current.material, current.size ? `Size ${current.size}` : "", current.condition].filter(Boolean).join(" · ");
  return `<div class="live-shell">
    <header class="top" style="background:#181E22;border-color:#2A3338;color:#F4F6F7">
      <div class="crumb"><strong>LiveCart</strong><span class="muted">Show Card</span><span class="sample">SAMPLE DATA</span></div>
      <button class="btn danger" type="button" id="btn-end-show" aria-describedby="end-help">End show (hold)</button>
    </header>
    <div class="content">
      ${warn}
      <p class="eyebrow">Current lot ${index + 1} of ${lots.length}</p>
      <h1>${escapeHtml(current.name)}</h1>
      <p class="muted">${escapeHtml(current.sku)} · Floor ${formatUsd(row.minSellPrice)}</p>
      <div class="prompter" aria-live="polite">
        <p>${escapeHtml(current.hookLines[0] || "")}</p>
        <p>${escapeHtml(facts || current.hookLines[1] || "")}</p>
        <p><strong>${escapeHtml(current.hookLines[2] || `Ask ${formatUsd(current.targetPrice)}.`)}</strong></p>
      </div>
      ${next ? `<p class="nextup">NEXT UP: #${index + 2} ${escapeHtml(next.name)} (start ${formatUsd(next.targetPrice)})</p>` : `<p class="nextup">No further lots</p>`}
      <div id="classify-panel" class="classify-drawer"></div>
    </div>
    <div class="thumb-zone">
      <button class="btn sold" type="button" data-action="sold" ${current.cost === null ? "disabled" : ""}>Sold</button>
      <button class="btn" type="button" data-action="pass">Pass</button>
      <button class="btn primary" type="button" data-action="next-lot">Next</button>
    </div>
    <p id="end-help" class="sr-only">Press and hold End show for 800 milliseconds to confirm.</p>
  </div>`;
}

function renderReview(): string {
  const metrics = computeOverview(activeLots(), state.fees);
  return heading("Show Review", "Confirmed vs pending profit after the show")
    + kpiRow(metrics)
    + `<section class="panel"><p>Expected profit on calculable lots: <b>${metrics.totalExpectedProfit === null ? "—" : formatUsd(metrics.totalExpectedProfit)}</b></p>
      <p class="muted">Actuals can be entered after the live show. Integrations are out of scope for this phase.</p>
      <button class="btn" type="button" data-action="duplicate-show">Duplicate as new show draft</button>
    </section>`;
}

function renderSettings(): string {
  const f = state.fees;
  return heading("Settings", "Fee rules apply to open shows only, never retroactively to completed shows")
    + `<section class="panel">
      <h2>Fee rule</h2>
      <p class="muted">${escapeHtml(f.source)} Effective ${escapeHtml(f.effectiveDate)}.</p>
      <div class="fields">
        <label class="field">Percent fee <input class="input" id="fee-percent" type="number" step="0.01" min="0" max="99" value="${escapeHtml(String(f.percent * 100))}"> %</label>
        <label class="field">Fixed fee <input class="input" id="fee-fixed" type="number" step="0.01" min="0" value="${escapeHtml(String(f.fixed))}"></label>
        <label class="field">Other costs <input class="input" id="fee-other" type="number" step="0.01" min="0" value="${escapeHtml(String(f.otherCosts))}"></label>
      </div>
      <button class="btn primary" type="button" data-action="save-fees">Save fee rule</button>
      <p class="footnote muted tiny">The default 10% + $0.30 rule is a synthetic example, not a platform policy.</p>
    </section>`;
}

let root: HTMLElement;
let session: SaleSession | null = null;
let onRedraw: (() => void) | null = null;

export function startApp(mount: HTMLElement, opts: { provider: RouterProvider; session: SaleSession }): void {
  root = mount;
  session = opts.session;
  state.screen = parseRoute();
  window.addEventListener("hashchange", () => {
    state.screen = parseRoute();
    render();
  });
  render();
}

function render(): void {
  const hide = state.screen === "show-card";
  root.innerHTML = shell(screenBody(), { hideChrome: hide });
  bind();
  announce();
  onRedraw?.();
}

function announce(): void {
  let live = root.querySelector("[data-aria-live-root]");
  if (!live) {
    live = document.createElement("div");
    live.setAttribute("aria-live", "polite");
    live.setAttribute("data-aria-live-root", "true");
    live.className = "sr-only";
    root.appendChild(live);
  }
  live.textContent = state.notice;
}

function findLot(id: string): Lot | undefined {
  return state.lots.find((lot) => lot.id === id);
}

function updateLot(id: string, patch: Partial<Lot>): void {
  state.lots = state.lots.map((lot) => (lot.id === id ? { ...lot, ...patch } : lot));
  state.notice = "Recalculated";
  render();
}

function bind(): void {
  root.querySelectorAll("a[href^='#/']").forEach((link) => {
    link.addEventListener("click", (event) => {
      const href = (link as HTMLAnchorElement).getAttribute("href") || "";
      const screen = ROUTES[href.replace("#", "")] ;
      if (screen) {
        event.preventDefault();
        goto(screen);
      }
    });
  });
  const search = root.querySelector<HTMLInputElement>("#global-search");
  search?.addEventListener("change", () => {
    state.query = search.value;
    if (state.screen === "products") render();
  });
  root.querySelectorAll<HTMLInputElement>("input[data-edit]").forEach((input) => {
    input.addEventListener("change", () => {
      const id = input.dataset.id;
      const field = input.dataset.edit as "cost" | "targetPrice";
      if (!id) return;
      const raw = input.value.trim();
      const value = raw === "" ? null : Number(raw);
      if (raw !== "" && !Number.isFinite(value)) {
        state.notice = "Enter a valid number";
        render();
        return;
      }
      updateLot(id, { [field]: value });
    });
  });
  root.querySelector("[data-action='toggle-risk']")?.addEventListener("click", () => {
    state.riskOnly = !state.riskOnly;
    render();
  });
  root.querySelector("[data-action='add-product']")?.addEventListener("click", () => {
    const created = emptyLot({ name: "New product", sku: `NEW-${state.lots.length + 1}`, tile: "📦" });
    state.lots = [...state.lots, created];
    state.notice = "Draft added. A lot without cost cannot be Ready.";
    render();
  });
  root.querySelector("#csv-input")?.addEventListener("change", async (event) => {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (file) await importCsv(file);
  });
  root.querySelectorAll("[data-action='preview-bep']").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.pendingAction = { type: "set-bep", id: (btn as HTMLElement).dataset.id || "" };
      render();
    });
  });
  root.querySelectorAll("[data-action='preview-exclude']").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.pendingAction = { type: "exclude", id: (btn as HTMLElement).dataset.id || "" };
      render();
    });
  });
  root.querySelector("[data-action='cancel-action']")?.addEventListener("click", () => {
    state.pendingAction = null;
    render();
  });
  root.querySelector("[data-action='confirm-bep']")?.addEventListener("click", () => {
    const id = state.pendingAction?.id;
    const lot = id ? findLot(id) : undefined;
    if (lot) {
      const floor = lotStatus(lot, state.fees).minSellPrice;
      if (floor !== null) updateLot(lot.id, { targetPrice: floor });
    }
    state.pendingAction = null;
    state.notice = "Target set to break-even";
    render();
  });
  root.querySelector("[data-action='confirm-exclude']")?.addEventListener("click", () => {
    const id = state.pendingAction?.id;
    if (id) state.excludedIds.add(id);
    state.pendingAction = null;
    state.notice = "Lot excluded from this show";
    render();
  });
  root.querySelector("[data-action='focus-cost']")?.addEventListener("click", () => {
    const id = (root.querySelector("[data-action='focus-cost']") as HTMLElement).dataset.id;
    goto("planner");
    queueMicrotask(() => {
      const input = root.querySelector<HTMLInputElement>(`input[data-edit='cost'][data-id='${id}']`);
      input?.focus();
    });
  });
  root.querySelector("[data-action='save-fees']")?.addEventListener("click", () => {
    const percent = Number((root.querySelector("#fee-percent") as HTMLInputElement).value) / 100;
    const fixed = Number((root.querySelector("#fee-fixed") as HTMLInputElement).value);
    const other = Number((root.querySelector("#fee-other") as HTMLInputElement).value);
    state.fees = { ...state.fees, percent, fixed, otherCosts: other };
    state.notice = "Fee rule saved for open shows";
    render();
  });
  root.querySelector("[data-action='print-run-sheet']")?.addEventListener("click", () => window.print());
  root.querySelector("[data-action='duplicate-show']")?.addEventListener("click", () => {
    state.notice = "Draft copied for the next show";
    goto("planner");
  });
  bindPlannerDrag();
  bindShowCard();
}

function bindPlannerDrag(): void {
  let from: number | null = null;
  root.querySelectorAll<HTMLTableRowElement>("tr[draggable='true']").forEach((row) => {
    row.addEventListener("dragstart", () => {
      from = Number(row.dataset.index);
    });
    row.addEventListener("dragover", (event) => event.preventDefault());
    row.addEventListener("drop", (event) => {
      event.preventDefault();
      const to = Number(row.dataset.index);
      if (from === null || Number.isNaN(to)) return;
      state.lots = moveLot(state.lots, from, to);
      from = null;
      render();
    });
  });
}

function bindShowCard(): void {
  const end = root.querySelector<HTMLButtonElement>("#btn-end-show");
  if (end) {
    const onDown = (event: Event) => {
      event.preventDefault();
      endPress.start(performance.now());
      const tick = (now: number) => {
        if (endPress.tick(now) === "fired") {
          state.live = false;
          state.notice = "Show ended";
          goto("review");
          return;
        }
        if (endPress.progress(now) > 0) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    };
    end.addEventListener("pointerdown", onDown);
    end.addEventListener("pointerup", () => endPress.cancel());
    end.addEventListener("pointerleave", () => endPress.cancel());
  }
  root.querySelector("[data-action='next-lot']")?.addEventListener("click", () => {
    state.currentIndex = Math.min(state.currentIndex + 1, activeLots().length - 1);
    render();
  });
  root.querySelector("[data-action='pass']")?.addEventListener("click", () => {
    state.currentIndex = Math.min(state.currentIndex + 1, activeLots().length - 1);
    state.notice = "Lot passed";
    render();
  });
  root.querySelector("[data-action='sold']")?.addEventListener("click", () => {
    const lot = activeLots()[state.currentIndex];
    if (!lot) return;
    const row = lotStatus(lot, state.fees);
    if (row.belowBreakEven && !confirm("This lot is below break-even. Confirm the sale?")) return;
    state.currentIndex = Math.min(state.currentIndex + 1, activeLots().length - 1);
    state.notice = "Sold";
    render();
  });
  const drawer = root.querySelector("#classify-panel");
  if (drawer && session) {
    drawer.innerHTML = `<form id="live-classify" class="composer"><label class="sr-only" for="live-comment">Comment</label>
      <textarea id="live-comment" name="comment" placeholder="Classify a comment (synthetic only)…">${escapeHtml(state.commentDraft)}</textarea>
      <button class="btn primary" type="submit">Classify comment</button>
      <p class="tiny muted" id="classify-status">${session.notice ? escapeHtml(session.notice) : "Comments are masked before any cloud call. The model in use is shown on the result."}</p>
    </form>`;
    drawer.querySelector("#live-classify")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const box = drawer.querySelector<HTMLTextAreaElement>("#live-comment");
      const text = box?.value.trim() ?? "";
      if (!text) return;
      state.commentDraft = "";
      session?.enqueue(text);
    });
  }
}

async function importCsv(file: File): Promise<void> {
  const text = await file.text();
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) {
    state.notice = "CSV needs a header and at least one row";
    render();
    return;
  }
  const header = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const idx = (name: string) => header.indexOf(name);
  const required = ["name", "sku", "cost", "price"];
  if (required.some((name) => idx(name) < 0)) {
    state.notice = "CSV must include name, sku, cost, and price columns";
    render();
    return;
  }
  let added = 0;
  let held = 0;
  const skus = new Set(state.lots.map((lot) => lot.sku.toLowerCase()));
  for (const line of lines.slice(1)) {
    const cols = line.split(",").map((c) => c.trim());
    const sku = cols[idx("sku")] || "";
    if (!sku || skus.has(sku.toLowerCase())) {
      held += 1;
      continue;
    }
    const costRaw = cols[idx("cost")];
    const priceRaw = cols[idx("price")];
    const cost = costRaw === "" ? null : Number(costRaw);
    const price = priceRaw === "" ? null : Number(priceRaw);
    state.lots.push(
      emptyLot({
        name: cols[idx("name")] || "Imported item",
        sku,
        category: idx("category") >= 0 ? cols[idx("category")] || "General" : "General",
        cost: cost !== null && Number.isFinite(cost) ? cost : null,
        targetPrice: price !== null && Number.isFinite(price) ? price : null,
      }),
    );
    skus.add(sku.toLowerCase());
    added += 1;
  }
  state.notice = `Imported ${added} · held ${held} (duplicates or incomplete rows were not overwritten)`;
  render();
}

