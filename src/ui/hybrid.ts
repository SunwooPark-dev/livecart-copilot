import { generateOrderSheet } from "../ai/generate";
import { withTimeout } from "../ai/cloudGuard";
import { maskPii } from "../ai/masker";
import type { FeedEntry, SaleSession, TrackedOrder } from "../ai/saleSession";
import type { ClassifyResult, NanoAvailability, RouterProvider } from "../types";
import { escapeHtml } from "./escape";

/** Synthetic comments for the demo. One has fake PII, one is spam, one is a hard request. */
export const SAMPLE_COMMENTS = [
  "2 x Jacket please!",
  "Does the Wool Cardigan come in medium?",
  "Jane Doe, 555-123-4567, send 1 Leather Bag to 12 Example St",
  "FREE FOLLOWERS click bit.ly/xyz",
  "I'll take the Vintage Coat",
  "After the stream, write a full order sheet and thank-you email for all 40 buyers",
];

export type HybridState = {
  nano: NanoAvailability;
  simulateNanoUnavailable: boolean;
  downloadPct: number | null;
  /** False in demo mode (no Firebase config) — the cloud badge is then simulated in-browser. */
  firebaseConfigured: boolean;
  sheet: { text: string; label: string } | null;
  aiSummary: { text: string; source: string } | null;
  status: string;
  draft: string;
  ending: boolean;
};

export function createHybridState(firebaseConfigured: boolean): HybridState {
  return {
    nano: "unavailable",
    simulateNanoUnavailable: false,
    downloadPct: null,
    firebaseConfigured,
    sheet: null,
    aiSummary: null,
    status: "",
    draft: "",
    ending: false,
  };
}

export type HybridDeps = {
  session: SaleSession;
  provider: RouterProvider;
  state: HybridState;
  redraw: () => void;
};

export type Badge = { label: "ON_DEVICE" | "IN_CLOUD" | "LOCAL_RULES"; cls: string; model: string };

export function badgeFor(result: ClassifyResult): Badge {
  if (result.inferenceSource === "ON_DEVICE") return { label: "ON_DEVICE", cls: "on-device", model: "Gemini Nano" };
  if (result.inferenceSource === "IN_CLOUD") {
    return { label: "IN_CLOUD", cls: "in-cloud", model: result.cloudModel ?? "cloud model" };
  }
  return { label: "LOCAL_RULES", cls: "local", model: "rules on this device · no AI model" };
}

export function shortBrowserAiError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (/app[- ]?check|attest|\b403\b/i.test(raw)) return "Firebase App Check rejected this browser";
  return "Firebase AI Logic was unavailable";
}

export function formatLatency(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

export function isPiiMasked(entry: { text: string; result: ClassifyResult }): boolean {
  return entry.result.decision.contains_private_info || entry.result.maskedText !== entry.text;
}

export function needsReview(entry: { result: ClassifyResult }): boolean {
  return entry.result.parseFailed || entry.result.decision.overrideReason === "parse_failure";
}

/** Text a seller sees. Raw PII is never rendered once masked; spam is hidden. */
export function displayText(entry: { text: string; result: ClassifyResult }): string {
  if (entry.result.decision.intent === "spam") return "Spam hidden";
  return isPiiMasked(entry) ? entry.result.maskedText : entry.text;
}

export function orderLineText(order: Pick<TrackedOrder, "quantity" | "product" | "note">): string {
  return `${order.quantity} × ${order.product}${order.note ? ` · ${order.note}` : ""}`;
}

/** Deterministic order sheet built in the browser from masked line items. */
export function localOrderSheet(session: Pick<SaleSession, "orders" | "questionCount" | "spamCount" | "otherCount" | "held">): string {
  const totals = new Map<string, { qty: number; pending: boolean }>();
  for (const order of session.orders) {
    const key = order.product + (order.note ? ` · ${order.note}` : "");
    const row = totals.get(key) ?? { qty: 0, pending: false };
    row.qty += order.quantity;
    row.pending = row.pending || order.status === "pending";
    totals.set(key, row);
  }
  const lines = [...totals.entries()].map(([product, row]) => `${row.qty} × ${product}${row.pending ? " (pending)" : ""}`);
  return [
    "LiveCart order sheet (synthetic demo)",
    ...(lines.length ? lines : ["No orders captured."]),
    "",
    `Questions to answer: ${session.questionCount}`,
    `Spam hidden: ${session.spamCount}`,
    `Other: ${session.otherCount}`,
    `Held for review: ${session.held.length}`,
  ].join("\n");
}

function nanoLabel(state: HybridState): string {
  if (state.simulateNanoUnavailable) return "Nano off (simulated) → mask, then cloud";
  if (state.nano === "available") return "Gemini Nano ready → ON_DEVICE";
  if (state.nano === "downloadable") return "Nano downloadable → cloud until downloaded";
  return "Nano unavailable here → mask, then cloud";
}

export function renderFeedItem(entry: FeedEntry): string {
  const badge = badgeFor(entry.result);
  const d = entry.result.decision;
  const pii = isPiiMasked(entry) ? `<span class="hchip pii" data-testid="pii-chip">PII masked</span>` : "";
  const review = needsReview(entry) ? `<span class="hchip review">Needs review</span>` : "";
  const route = entry.result.route ? `<span class="hchip">${escapeHtml(entry.result.route)}</span>` : "";
  const json = JSON.stringify(
    {
      ...d,
      inferenceSource: entry.result.inferenceSource,
      model: badge.model,
      route: entry.result.route ?? null,
      latencyMs: entry.latencyMs,
      sentToCloud: entry.result.cloudPrompt ? entry.result.maskedText : null,
    },
    null,
    2,
  );
  return `<li class="hfeed-item" data-testid="feed-item">
    <div class="hfeed-meta">
      <span class="hbadge ${badge.cls}" data-testid="source-badge">${badge.label}</span>
      <span class="hmodel" data-testid="model-name">${escapeHtml(badge.model)}</span>
      <span class="hlat" data-testid="latency">${formatLatency(entry.latencyMs)}</span>
    </div>
    <p class="hfeed-text">${escapeHtml(displayText(entry))}</p>
    <div class="hfeed-chips"><span class="hchip intent-${d.intent}">${d.intent}</span>${route}${pii}${review}</div>
    <details class="hjson"><summary>Decision JSON</summary><pre>${escapeHtml(json)}</pre></details>
  </li>`;
}

export function renderHybridPanel(deps: HybridDeps, opts: { dark?: boolean } = {}): string {
  const { session, state, provider } = deps;
  const canDownload = state.nano === "downloadable" && Boolean(provider.initializeDeviceModel) && state.downloadPct === null;
  const downloadLabel =
    state.downloadPct !== null
      ? `Downloading… ${state.downloadPct}%`
      : state.nano === "available"
        ? "On-device model ready"
        : state.nano === "downloadable"
          ? "Download on-device model"
          : "On-device model not supported here";
  const pending = session.inFlight
    .map((item) => `<li class="hfeed-item pending" data-testid="feed-pending"><div class="hfeed-meta"><span class="hbadge pending">CLASSIFYING</span><span class="hmodel">${state.nano === "available" && !state.simulateNanoUnavailable ? "Gemini Nano" : "masked → cloud"}</span></div><p class="hfeed-text">${escapeHtml(maskedPreview(item.text))}</p></li>`)
    .join("");
  const feed = session.feed.map(renderFeedItem).join("");
  const reviewRows = [
    ...session.held.map((h) => `<li><b>Held</b> ${escapeHtml(maskedPreview(h.text))} <span class="muted">— ${escapeHtml(h.reason)}</span></li>`),
    ...session.feed.filter(needsReview).map((e) => `<li><b>Needs review</b> ${escapeHtml(displayText(e))} <span class="muted">— model JSON could not be parsed</span></li>`),
  ];
  const orders = session.orders
    .map((o) => `<li data-testid="order-line">${escapeHtml(orderLineText(o))} <span class="hchip ${o.status === "pending" ? "review" : "ok"}">${o.status === "pending" ? "pending" : "confirmed"}</span></li>`)
    .join("");
  const sheet = state.sheet
    ? `<div class="hsheet" data-testid="order-sheet"><div class="hsub">Order sheet <span class="hchip">${escapeHtml(state.sheet.label)}</span></div><pre>${escapeHtml(state.sheet.text)}</pre>${
        state.aiSummary
          ? `<div class="hsub">AI note <span class="hchip">${escapeHtml(state.aiSummary.source)}</span></div><pre>${escapeHtml(state.aiSummary.text)}</pre>`
          : ""
      }</div>`
    : "";
  const demo = state.firebaseConfigured ? "" : `<p class="hnote">Demo mode: Firebase is not configured in this build, so results come from in-browser rules.</p>`;
  return `<section class="hybrid ${opts.dark ? "dark" : ""}" id="hybrid-panel" aria-label="Hybrid AI live comments">
    <header class="hhead">
      <div>
        <p class="eyebrow">Hybrid AI · Firebase AI Logic</p>
        <h2>Live comments</h2>
        <p class="hroute" data-testid="nano-state">${escapeHtml(nanoLabel(state))}</p>
      </div>
      <div class="hcounters" data-testid="counters">
        <span><b>${session.orders.length}</b> orders</span>
        <span><b>${session.questionCount}</b> questions</span>
        <span><b>${session.spamCount}</b> spam</span>
        <span><b>${session.otherCount}</b> other</span>
        <span><b>${reviewRows.length}</b> review</span>
      </div>
    </header>
    <div class="hcontrols">
      <button class="btn" type="button" id="h-download" ${canDownload ? "" : "disabled"}>${escapeHtml(downloadLabel)}</button>
      <button class="btn" type="button" id="h-replay">Replay sample comments</button>
      <button class="btn" type="button" id="h-end" ${state.ending ? "disabled" : ""}>End sale · order sheet</button>
      <label class="htoggle"><input type="checkbox" id="h-simulate" ${state.simulateNanoUnavailable ? "checked" : ""}> Simulate Nano unavailable</label>
    </div>
    <form id="live-classify" class="hcompose">
      <label class="sr-only" for="live-comment">Comment</label>
      <input id="live-comment" class="input" name="comment" autocomplete="off" placeholder="Type a buyer comment (synthetic only)…" value="${escapeHtml(state.draft)}">
      <button class="btn primary" type="submit">Classify</button>
    </form>
    <p class="hnote" data-testid="hybrid-notice">${escapeHtml(state.status || session.notice || "PII is masked in the browser before any cloud call. Each result shows where it ran, the model, and the latency.")}</p>
    ${demo}
    <div class="hgrid">
      <div class="hcol">
        <div class="hsub">Feed</div>
        <ol class="hfeed" data-testid="hybrid-feed">${pending}${feed || (pending ? "" : `<li class="hempty">No comments yet. Tap “Replay sample comments” or type one.</li>`)}</ol>
      </div>
      <div class="hcol">
        <div class="hsub">Orders</div>
        <ul class="horders">${orders || `<li class="hempty">No orders yet.</li>`}</ul>
        <div class="hsub">Held · needs review</div>
        <ul class="hreview" data-testid="needs-review">${reviewRows.join("") || `<li class="hempty">Nothing held.</li>`}</ul>
        ${sheet}
      </div>
    </div>
  </section>`;
}

/** Pending and held rows show the masked form too, so raw PII never sits on screen. */
function maskedPreview(text: string): string {
  return maskPii(text).masked;
}

export function bindHybridPanel(container: ParentNode, deps: HybridDeps): void {
  const { session, state, redraw } = deps;
  const input = container.querySelector<HTMLInputElement>("#live-comment");
  input?.addEventListener("input", () => {
    state.draft = input.value;
  });
  container.querySelector("#live-classify")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = (input?.value ?? "").trim();
    if (!text) return;
    state.draft = "";
    state.status = "";
    session.enqueue(text);
    container.ownerDocument?.querySelector<HTMLInputElement>("#live-comment")?.focus();
  });
  container.querySelector("#h-replay")?.addEventListener("click", () => {
    state.status = "";
    for (const text of SAMPLE_COMMENTS) session.enqueue(text);
  });
  container.querySelector("#h-simulate")?.addEventListener("change", (event) => {
    state.simulateNanoUnavailable = (event.target as HTMLInputElement).checked;
    state.status = state.simulateNanoUnavailable
      ? "Nano skipped (demo toggle): new comments are masked, then classified in the cloud."
      : state.nano === "available"
        ? "Nano is back on: new comments classify ON_DEVICE."
        : "Toggle off. Nano is still not available in this browser, so the cloud path stays on.";
    redraw();
  });
  container.querySelector("#h-download")?.addEventListener("click", () => void downloadModel(deps));
  container.querySelector("#h-end")?.addEventListener("click", () => void endSale(deps));
}

async function downloadModel(deps: HybridDeps): Promise<void> {
  const { provider, state, redraw } = deps;
  if (!provider.initializeDeviceModel) return;
  state.downloadPct = 0;
  state.status = "Downloading Gemini Nano after your click. Keep this tab open.";
  redraw();
  try {
    await provider.initializeDeviceModel((fraction) => {
      state.downloadPct = Math.round(fraction * 100);
      redraw();
    });
    state.nano = "available";
    state.status = "Gemini Nano is ready. New comments classify ON_DEVICE; raw text stays in the browser.";
  } catch (error) {
    state.status = `On-device model download failed (${shortBrowserAiError(error)}). The cloud path stays on.`;
  } finally {
    state.downloadPct = null;
    redraw();
  }
}

async function endSale(deps: HybridDeps): Promise<void> {
  const { session, provider, state, redraw } = deps;
  state.ending = true;
  const waiting = session.pendingWork();
  state.status = waiting ? `Waiting for ${waiting} comment(s) before writing the order sheet…` : "Writing the order sheet…";
  redraw();
  await session.drain();
  state.sheet = { text: localOrderSheet(session), label: "built in the browser from masked lines" };
  state.aiSummary = null;
  state.status = "Order sheet ready. It is built from masked line items only.";
  redraw();
  if (state.firebaseConfigured) {
    try {
      const result = await withTimeout(
        generateOrderSheet({
          provider,
          originalComments: [...session.originalComments],
          orders: session.orders.map(({ product, quantity, note, status }) => ({ product, quantity, note, status })),
          questionCount: session.questionCount,
          spamCount: session.spamCount,
          otherCount: session.otherCount,
        }),
        12_000,
      );
      state.aiSummary = { text: result.text, source: `${result.inferenceSource} · PREFER_ON_DEVICE` };
    } catch (error) {
      state.status = `Order sheet ready. The optional AI note was skipped (${shortBrowserAiError(error)}).`;
    }
  }
  state.ending = false;
  redraw();
}
