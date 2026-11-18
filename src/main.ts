import { availabilityLabel, probeNanoAvailability } from "./ai/availability";
import { createDemoProvider } from "./ai/demoProvider";
import { createFirebaseProvider } from "./ai/firebaseProvider";
import { generateOrderSheet, type OrderLine } from "./ai/generate";
import { lineItemFromComment } from "./ai/orders";
import { classifyComment } from "./ai/router";
import { initFirebase, isAppCheckFlagOn } from "./config/firebase";
import type { ClassifyResult, NanoAvailability, RouterProvider } from "./types";

type FeedItem = {
  id: number;
  text: string;
  result: ClassifyResult;
};

const SAMPLE_COMMENTS = [
  "2 bottles of the sesame oil please!",
  "Is this gluten free?",
  "Jane Doe, 555-123-4567, send 3 to 12 Example St",
  "FREE FOLLOWERS click bit.ly/xyz",
  "After the stream, write a full order sheet and thank-you email for all 40 buyers",
];

const root = document.querySelector<HTMLDivElement>("#app");
if (!root) throw new Error("#app is missing");

const firebase = initFirebase();
const configured = firebase.configured;
const provider: RouterProvider = configured
  ? createFirebaseProvider(firebase.ai)
  : createDemoProvider();

let nano: NanoAvailability = "unavailable";
let simulateOff = false;
let live = false;
let modelReady = false;
let nextId = 1;
let saleId = 0;
let pending = 0;
const feed: FeedItem[] = [];
const orders: OrderLine[] = [];
let questionCount = 0;
let spamCount = 0;
let otherCount = 0;
const originalComments: string[] = [];
let lastGenerate = "";
let lastGenerateSource = "";
let statusNotice = "";
let draft = "";

async function boot() {
  nano = await probeNanoAvailability();
  render();
}

function render() {
  const box = root!.querySelector<HTMLTextAreaElement>("textarea[name=comment]");
  if (box) draft = box.value;
  const cfgNote = configured
    ? `Firebase project: ready. App Check flag is ${isAppCheckFlagOn() ? "on (S2 wiring still TODO)" : "off (TODO S2)"}.`
    : "Firebase config is not set. This session uses an on-browser demo provider. Nothing leaves this page.";
  const nanoNote = availabilityLabel(nano);

  root!.innerHTML = `
    <header>
      <div>
        <h1>LiveCart Copilot</h1>
        <p>On-device Nano classifies live comments. Easy work and private details stay on the device. Heavy writing goes to cloud Gemini, and only after the text is aggregated or masked.</p>
      </div>
    </header>
    <div class="banner ${configured ? "" : "warning"}">${cfgNote} ${nanoNote}. ${live ? "Live sale in progress." : "Sale is not live."}</div>
    ${statusNotice ? `<div class="banner">${escapeHtml(statusNotice)}</div>` : ""}
    <div class="toolbar">
      <button class="primary" id="btn-start" ${live ? "disabled" : ""}>Start live sale</button>
      <button id="btn-download" ${!live || modelReady || nano === "unavailable" ? "disabled" : ""}>Download on-device model</button>
      <button id="btn-samples" ${!live ? "disabled" : ""}>Replay sample comments</button>
      <button id="btn-end" ${!live ? "disabled" : ""}>End sale and write order sheet</button>
      <label class="toggle"><input type="checkbox" id="toggle-nano" ${simulateOff ? "checked" : ""} /> Simulate Nano unavailable</label>
    </div>
    <div class="grid">
      <section class="panel">
        <h2>Live comments</h2>
        <div class="feed" id="feed">${feed.map(renderComment).join("") || "<p class='notice'>Start the sale, then replay samples or type a comment.</p>"}</div>
        <form class="composer" id="composer">
          <textarea name="comment" placeholder="Type a comment (synthetic only)…" ${!live ? "disabled" : ""}>${escapeHtml(draft)}</textarea>
          <button type="submit" class="primary" ${!live ? "disabled" : ""}>Classify comment</button>
        </form>
      </section>
      <section class="panel">
        <h2>Order list</h2>
        <ul class="order-list">${orders.map((o) => `<li>${escapeHtml(String(o.quantity))} × ${escapeHtml(o.product)}${o.note ? ` — ${escapeHtml(o.note)}` : ""}</li>`).join("") || "<li>No orders yet.</li>"}</ul>
        <p class="notice">Questions: ${questionCount} · Spam hidden: ${spamCount} · Other: ${otherCount}</p>
      </section>
      <section class="panel">
        <h2>Post-stream order sheet</h2>
        ${lastGenerateSource ? `<span class="badge ${lastGenerateSource}">${lastGenerateSource}</span>` : ""}
        <div class="summary">${escapeHtml(lastGenerate) || "End the sale to generate a summary from aggregated, masked totals."}</div>
      </section>
    </div>
    <footer>LiveCart Copilot is a simulated seller console, not a real marketplace. Apache-2.0. Firebase AI Logic hybrid SDK (<code>firebase/ai</code>).</footer>
  `;

  root!.querySelector("#btn-start")?.addEventListener("click", onStart);
  root!.querySelector("#btn-download")?.addEventListener("click", onDownload);
  root!.querySelector("#btn-samples")?.addEventListener("click", () => void replaySamples());
  root!.querySelector("#btn-end")?.addEventListener("click", () => void onEnd());
  root!.querySelector("#toggle-nano")?.addEventListener("change", (e) => {
    simulateOff = (e.target as HTMLInputElement).checked;
    render();
  });
  root!.querySelector("#composer")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const box = root!.querySelector<HTMLTextAreaElement>("textarea[name=comment]");
    const text = box?.value.trim() ?? "";
    if (!text) return;
    draft = "";
    if (box) box.value = "";
    void handleComment(text);
  });
}

function renderComment(item: FeedItem): string {
  const d = item.result.decision;
  const pii = d.contains_private_info ? `<span class="badge warn">PII held locally</span>` : "";
  const override = d.overrideApplied ? `<span class="badge warn">override: ${d.overrideReason}</span>` : "";
  const shown = d.intent === "spam"
    ? "Spam hidden"
    : d.contains_private_info
      ? item.result.maskedText
      : item.text;
  return `<article class="comment">
    <div class="meta">
      <span class="badge ${item.result.inferenceSource}">${item.result.inferenceSource}</span>
      <span class="badge intent">${d.intent}</span>
      <span class="badge intent">${d.route}</span>
      ${pii}${override}
    </div>
    <div class="text">${escapeHtml(shown)}</div>
    <pre class="decision">${escapeHtml(JSON.stringify(d, null, 2))}</pre>
    ${item.result.notice ? `<p class="notice">${escapeHtml(item.result.notice)}</p>` : ""}
  </article>`;
}

function resetSale() {
  saleId += 1;
  pending = 0;
  feed.splice(0, feed.length);
  orders.splice(0, orders.length);
  questionCount = 0;
  spamCount = 0;
  otherCount = 0;
  originalComments.splice(0, originalComments.length);
  lastGenerate = "";
  lastGenerateSource = "";
  draft = "";
}

async function onStart() {
  resetSale();
  live = true;
  statusNotice = "Live sale started. Classify comments on-device when Nano is ready; otherwise the app masks first, then classifies in the cloud.";
  render();
}

async function onDownload() {
  if (!provider.initializeDeviceModel) {
    statusNotice = "This provider cannot download an on-device model (demo mode or cloud-only).";
    render();
    return;
  }
  statusNotice = "Starting on-device model download. Keep this tab open…";
  render();
  try {
    await provider.initializeDeviceModel((fraction) => {
      statusNotice = `On-device model download: ${Math.round(fraction * 10000) / 100}%`;
      render();
    });
    modelReady = true;
    nano = "available";
    statusNotice = "On-device model is ready. The router will use ONLY_ON_DEVICE.";
  } catch (error) {
    statusNotice = `Model download failed: ${error instanceof Error ? error.message : String(error)}`;
  }
  render();
}

async function replaySamples() {
  for (const text of SAMPLE_COMMENTS) {
    await handleComment(text);
  }
}

async function handleComment(text: string) {
  const currentSale = saleId;
  pending += 1;
  try {
    const result = await classifyComment(text, {
      provider,
      nanoAvailability: modelReady ? "available" : nano,
      simulateNanoUnavailable: simulateOff,
    });
    if (currentSale !== saleId) return;
    originalComments.push(text);
    feed.unshift({ id: nextId++, text, result });
    applyToLists(text, result);
    statusNotice = result.notice ?? `Classified via ${result.inferenceSource}.`;
  } catch (error) {
    if (currentSale !== saleId) return;
    draft = draft || text;
    statusNotice = `Could not classify that comment: ${error instanceof Error ? error.message : String(error)}. The text was kept in the box so you can retry.`;
  } finally {
    if (currentSale === saleId) pending = Math.max(0, pending - 1);
    render();
  }
}

function applyToLists(text: string, result: ClassifyResult) {
  const d = result.decision;
  if (d.intent === "order") {
    orders.push(lineItemFromComment(text, result));
  } else if (d.intent === "question") {
    questionCount += 1;
  } else if (d.intent === "spam") {
    spamCount += 1;
  } else {
    otherCount += 1;
  }
}


async function onEnd() {
  live = false;
  statusNotice = pending > 0 ? `Waiting for ${pending} comment(s) to finish before writing the order sheet…` : statusNotice;
  render();
  const started = saleId;
  while (pending > 0 && saleId === started) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  if (saleId !== started) return;
  try {
    const result = await generateOrderSheet({
      provider,
      originalComments: [...originalComments],
      orders: [...orders],
      questionCount,
      spamCount,
      otherCount,
    });
    lastGenerate = result.text;
    lastGenerateSource = result.inferenceSource;
    statusNotice = `Order sheet written via ${result.inferenceSource}. Prompt used aggregated, masked totals only.`;
  } catch (error) {
    lastGenerate = error instanceof Error ? error.message : String(error);
    lastGenerateSource = "NONE";
    statusNotice = lastGenerate;
  }
  render();
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

void boot();
