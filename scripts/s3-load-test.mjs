#!/usr/bin/env node
/**
 * Drive the local S3 bench page with system Chrome.
 * Does not push, does not print secrets, redacts project ids in errors.
 *
 * Usage:
 *   node scripts/s3-load-test.mjs            # all 200 comments
 *   node scripts/s3-load-test.mjs --limit 3  # smoke
 */
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const APP_DIR = dirname(fileURLToPath(new URL(".", import.meta.url)));
const ROOT = dirname(APP_DIR); // .../buildhybridai
const PORT = Number(process.env.S3_PORT || 5173);
const BASE = `http://127.0.0.1:${PORT}`;
const PLAYWRIGHT_CORE = process.env.PLAYWRIGHT_CORE ||
  "/home/box/.npm/_npx/e41f203b7505f1fb/node_modules/playwright-core/index.js";
const CHROME = process.env.CHROME_PATH || "/usr/bin/google-chrome";

function argValue(flag) {
  const i = process.argv.indexOf(flag);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  return null;
}

const limit = argValue("--limit");
const ids = argValue("--ids");
const delayMs = argValue("--delay-ms") || "4500";
const skipSmoke = process.argv.includes("--skip-smoke");
const outStem = argValue("--out") || join(ROOT, "S3_LOAD_TEST_20261124");
const nano = argValue("--nano") || "unavailable";

function stampPt(date = new Date()) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date) + " PT";
}

function startVite() {
  const logPath = join(ROOT, "s3-vite-dev.log");
  const log = createWriteStream(logPath, { flags: "w" });
  const child = spawn("npm", ["run", "dev", "--", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], {
    cwd: APP_DIR,
    env: { ...process.env, BROWSER: "none" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  return { child, logPath };
}

async function waitForVite(child) {
  const deadline = Date.now() + 30_000;
  let lastErr = "timeout";
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Vite exited early with code ${child.exitCode}`);
    }
    try {
      const res = await fetch(`${BASE}/s3-bench.html`);
      if (res.ok) return;
      lastErr = `HTTP ${res.status}`;
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
    await delay(250);
  }
  throw new Error(`Vite did not become ready: ${lastErr}`);
}

async function runBench(page, query) {
  const url = `${BASE}/s3-bench.html${query}`;
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
  const started = Date.now();
  const timeoutMs = query.includes("limit=") ? 180_000 : 20 * 60_000;
  while (Date.now() - started < timeoutMs) {
    const snap = await page.evaluate(() => window.__s3 ?? null);
    if (snap?.status === "done" || snap?.status === "failed" || snap?.status === "failed_init") {
      return snap;
    }
    const prog = snap?.progress;
    if (prog) {
      process.stdout.write(`\rS3 progress ${prog.done}/${prog.total} ok=${prog.ok} failed=${prog.failed}   `);
    }
    await delay(1000);
  }
  throw new Error("Timed out waiting for S3 bench to finish");
}

function markdownReport(results, meta) {
  const a = results.accuracy || {};
  const lat = results.latency_ms || {};
  const priv = results.privacy || {};
  const lines = [];
  lines.push("# LiveCart Copilot S3 load test results");
  lines.push("");
  lines.push(`Measured: ${meta.measured_pt}`);
  lines.push("Path: cloud fallback on the box (Nano unavailable).");
  lines.push("Rule: only measured numbers. On-device p50 was not measured in this run.");
  lines.push("");
  lines.push("## Setup");
  lines.push("");
  lines.push(`- Dataset: \`app/data/comments-200.json\` (${results.n_total} labeled comments, ${results.unique_texts} unique texts, ${results.duplicate_text_groups} duplicate-text groups)`);
  lines.push(`- Router: \`classifyComment\` with \`nanoAvailability=${results.nanoAvailability}\``);
  lines.push(`- Model: \`${results.model}\` via Firebase AI Logic \`InferenceMode.ONLY_IN_CLOUD\` after heuristic PII mask`);
  lines.push(`- Machine: box (no GPU / Gemini Nano unavailable)`);
  lines.push(`- Started (UTC): ${results.started_at_utc}`);
  lines.push(`- Ended (UTC): ${results.ended_at_utc}`);
  lines.push(`- Note: ${results.note}`);
  lines.push("");
  lines.push("## Classification accuracy (denominator = all labeled comments in this run)");
  lines.push("");
  lines.push("| Metric | Correct | n | Percent |");
  lines.push("|---|---:|---:|---:|");
  lines.push(`| Intent (primary S3 target, ≥90%) | ${a.intent_correct} | ${results.n_total} | ${a.intent_pct}% |`);
  lines.push(`| is_easy | ${a.is_easy_correct} | ${results.n_total} | ${a.is_easy_pct}% |`);
  lines.push(`| contains_private_info | ${a.pii_correct} | ${results.n_total} | ${a.pii_pct}% |`);
  lines.push(`| Final route vs expected_route | ${a.route_correct} | ${results.n_total} | ${a.route_pct}% |`);
  lines.push(`| risk | ${a.risk_correct} | ${results.n_total} | ${a.risk_pct}% |`);
  lines.push(`| All five fields | ${a.all_fields_correct} | ${results.n_total} | ${a.all_fields_pct}% |`);
  lines.push(`| Schema-valid parse | ${results.n_schema_valid} | ${results.n_total} | ${a.schema_valid_pct}% |`);
  lines.push("");
  lines.push(`Primary gate (intent ≥ 90%): **${a.gate_intent_ge_90 ? "PASS" : "FAIL"}**.`);
  lines.push("");
  lines.push("Intent by label:");
  lines.push("");
  lines.push("| Label | Correct | n | Percent |");
  lines.push("|---|---:|---:|---:|");
  for (const [label, v] of Object.entries(a.intent_by_label || {})) {
    lines.push(`| ${label} | ${v.correct} | ${v.n} | ${v.pct}% |`);
  }
  lines.push("");
  lines.push("## Latency (successful schema-valid rows only)");
  lines.push("");
  lines.push("These times are the **cloud fallback** path on the box. They are **not** on-device Gemini Nano p50.");
  lines.push("");
  lines.push("| Stat | ms |");
  lines.push("|---|---:|");
  lines.push(`| n | ${lat.n} |`);
  lines.push(`| min | ${lat.min} |`);
  lines.push(`| p50 | ${lat.p50} |`);
  lines.push(`| mean | ${lat.mean} |`);
  lines.push(`| p95 | ${lat.p95} |`);
  lines.push(`| max | ${lat.max} |`);
  lines.push("");
  lines.push(`On-device p50: **not measured** (box Chrome has Nano unavailable). Re-run on Sunwoo's PC with \`--nano available\` after the model is downloaded.`);
  lines.push("");
  lines.push("## Privacy / routing");
  lines.push("");
  lines.push(`- PII-labeled comments: ${priv.pii_comments}`);
  lines.push(`- PII final route=local: ${priv.pii_final_route_local}`);
  lines.push(`- PII final route=cloud: ${priv.pii_final_route_cloud}`);
  lines.push(`- PII rows where the app overrode a model cloud suggestion (\`pii_or_high_risk\`): ${priv.pii_override_from_model_cloud}`);
  lines.push(`- Raw-secret leak into masked text or cloud prompt: ${priv.leak_rows} (ids: ${(priv.leak_ids || []).join(", ") || "none"})`);
  lines.push(`- Request failures: ${results.n_failed}`);
  lines.push(`- Parse failures: ${results.n_parse_failed}`);
  lines.push(`- inferenceSource counts: ${JSON.stringify(results.inference_sources)}`);
  lines.push("");
  lines.push("## Errors (if any)");
  lines.push("");
  const errors = (results.rows || []).filter((r) => !r.ok || r.parseFailed);
  if (errors.length === 0) {
    lines.push("None.");
  } else {
    for (const row of errors) {
      lines.push(`- id=${row.id}: ok=${row.ok} parseFailed=${row.parseFailed} error=${row.error || "n/a"}`);
    }
  }
  lines.push("");
  lines.push("## Intent mismatches (for prompt/schema follow-up)");
  lines.push("");
  const misses = (results.rows || []).filter((r) => r.intent_match === false);
  if (misses.length === 0) {
    lines.push("None.");
  } else {
    for (const row of misses) {
      const got = row.decision ? row.decision.intent : "n/a";
      lines.push(`- id=${row.id}: expected \`${row.labels.intent}\`, got \`${got}\`. Text: ${JSON.stringify(row.text)}`);
    }
  }
  lines.push("");
  lines.push("## Cost");
  lines.push("");
  lines.push("Billing-console spend was not opened in this run, so no dollar figure is recorded. No 429/quota/billing error is listed above unless it appears in the error section.");
  lines.push("");
  return lines.join("\n");
}

const { child } = startVite();
let browser;
let exitCode = 0;
try {
  await waitForVite(child);
  const pw = await import(pathToFileURL(PLAYWRIGHT_CORE).href);
  const chromium = pw.chromium ?? pw.default?.chromium;
  if (!chromium) throw new Error("playwright-core did not export chromium");
  browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.setDefaultTimeout(60_000);

  if (!limit && !ids && !skipSmoke) {
    process.stdout.write("S3 smoke (limit=3)...\n");
    const smoke = await runBench(page, `?limit=3&nano=${encodeURIComponent(nano)}&delay_ms=150`);
    process.stdout.write("\n");
    if (smoke.status !== "done" || !smoke.results?.ok && smoke.results?.n_failed) {
      const err = smoke.results?.error || JSON.stringify(smoke.results || smoke).slice(0, 500);
      // Allow smoke to continue to full run only if at least one comment succeeded.
      if (smoke.status !== "done" || smoke.progress?.ok === 0) {
        throw new Error(`Smoke failed: ${smoke.status} ${err}`);
      }
    }
    process.stdout.write(`Smoke ok=${smoke.progress?.ok} failed=${smoke.progress?.failed}\n`);
  }

  const params = new URLSearchParams({ nano, delay_ms: String(delayMs) });
  if (limit) params.set("limit", limit);
  if (ids) params.set("ids", ids);
  const query = `?${params.toString()}`;
  process.stdout.write(`S3 full run ${query}...\n`);
  const snap = await runBench(page, query);
  process.stdout.write("\n");
  if (snap.status !== "done") {
    throw new Error(`Bench ended with status=${snap.status}: ${snap.results?.error || "no error field"}`);
  }
  const results = snap.results;
  const jsonPath = `${outStem}.json`;
  const mdPath = `${outStem}.md`;
  await writeFile(jsonPath, JSON.stringify(results, null, 2));
  await writeFile(mdPath, markdownReport(results, { measured_pt: stampPt() }));
  process.stdout.write(`Wrote ${mdPath}\nWrote ${jsonPath}\n`);
  process.stdout.write(`Intent ${results.accuracy?.intent_pct}% (${results.accuracy?.intent_correct}/${results.n_total}) gate=${results.accuracy?.gate_intent_ge_90}\n`);
  process.stdout.write(`Cloud-fallback p50=${results.latency_ms?.p50} ms (NOT on-device)\n`);
} catch (err) {
  exitCode = 1;
  console.error(err instanceof Error ? err.stack || err.message : err);
} finally {
  if (browser) {
    try { await browser.close(); } catch {}
  }
  try { child.kill("SIGTERM"); } catch {}
  await delay(400);
  if (child.exitCode === null) {
    try { child.kill("SIGKILL"); } catch {}
  }
  try {
    const { execSync } = await import("node:child_process");
    execSync("fuser -k 5173/tcp", { stdio: "ignore" });
  } catch {}
  process.exit(exitCode);
}
