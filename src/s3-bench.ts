/**
 * Local S3 accuracy/latency runner for LiveCart Copilot.
 * Used by scripts/s3-load-test.mjs against the Vite dev server.
 * Not linked from the product UI.
 *
 * This page classifies the 200 labeled comments through the real router.
 * On this box, Nano is unavailable, so the path is heuristic mask then
 * Firebase AI Logic ONLY_IN_CLOUD. On-device p50 is not measured here.
 */
import commentsFile from "../data/comments-200.json";
import { createFirebaseProvider } from "./ai/firebaseProvider";
import { classifyComment } from "./ai/router";
import { initFirebase } from "./config/firebase";
import type { ClassifyResult, NanoAvailability } from "./types";

type LabelSet = {
  intent: string;
  is_easy: boolean;
  contains_private_info: boolean;
  expected_route: string;
  risk: string;
};

type Fixture = {
  id: number;
  text: string;
  labels: LabelSet;
  secrets?: string[];
};

type Row = {
  id: number;
  text: string;
  labels: LabelSet;
  ok: boolean;
  latency_ms: number | null;
  attempts: number;
  error: string | null;
  inferenceSource: string | null;
  usedFallback: boolean | null;
  parseFailed: boolean | null;
  notice: string | null;
  decision: ClassifyResult["decision"] | null;
  intent_match: boolean | null;
  is_easy_match: boolean | null;
  pii_match: boolean | null;
  route_match: boolean | null;
  risk_match: boolean | null;
  all_fields_match: boolean | null;
  overrideApplied: boolean | null;
  overrideReason: string | null;
  model_suggested_cloud: boolean | null;
  leak: boolean | null;
};

declare global {
  interface Window {
    __s3?: {
      status: string;
      progress: { done: number; total: number; ok: number; failed: number };
      results: unknown;
    };
  }
}

const statusEl = document.querySelector<HTMLPreElement>("#status");

function setStatus(text: string): void {
  if (statusEl) statusEl.textContent = text;
}

function redact(text: string): string {
  return text
    .replace(/projects\/[^/?#\s]+/gi, "projects/[REDACTED]")
    .replace(/[A-Za-z0-9_-]{20,}\.apps\.googleusercontent\.com/g, "[REDACTED_APP]")
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED_KEY]");
}

function describeError(error: unknown): string {
  if (error instanceof Error && error.message) return redact(error.message);
  return redact(String(error));
}

function isRetryable(message: string): boolean {
  return /429|503|500|502|504|resource.?exhausted|quota|rate.?limit|temporarily|try again|timeout|network/i.test(
    message,
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function round(n: number | null, digits = 3): number | null {
  if (n === null || Number.isNaN(n)) return null;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function parseLimit(): number | null {
  const raw = new URLSearchParams(location.search).get("limit");
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}

function parseAvailability(): NanoAvailability {
  const raw = new URLSearchParams(location.search).get("nano");
  if (raw === "available" || raw === "downloadable" || raw === "unavailable") {
    return raw;
  }
  return "unavailable";
}

function parseIds(): number[] | null {
  const raw = new URLSearchParams(location.search).get("ids");
  if (!raw) return null;
  const ids = raw.split(",").map((s) => Number(s.trim())).filter((n) => Number.isFinite(n) && n > 0);
  return ids.length ? ids : null;
}

function parseDelayMs(): number {
  const raw = new URLSearchParams(location.search).get("delay_ms");
  if (!raw) return 4500;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : 4500;
}

function rate(num: number, den: number): number | null {
  if (den === 0) return null;
  return round((num / den) * 100, 2);
}

async function classifyWithRetry(
  text: string,
  provider: ReturnType<typeof createFirebaseProvider>,
  nanoAvailability: NanoAvailability,
): Promise<{ result: ClassifyResult; latency_ms: number; attempts: number }> {
  const maxAttempts = 4;
  let lastError = "unknown error";
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const t0 = performance.now();
    try {
      const result = await classifyComment(text, { provider, nanoAvailability });
      return { result, latency_ms: performance.now() - t0, attempts: attempt };
    } catch (error) {
      lastError = describeError(error);
      if (attempt === maxAttempts || !isRetryable(lastError)) {
        const latency_ms = performance.now() - t0;
        throw Object.assign(new Error(lastError), { latency_ms, attempts: attempt });
      }
      const waitMs = /429|quota|rate.?limit|resource.?exhausted/i.test(lastError)
        ? 60_000
        : 1000 * 2 ** (attempt - 1);
      await sleep(waitMs);
    }
  }
  throw new Error(lastError);
}

function scoreRow(fixture: Fixture, payload: {
  ok: boolean;
  latency_ms: number | null;
  attempts: number;
  error: string | null;
  result: ClassifyResult | null;
}): Row {
  const result = payload.result;
  const decision = result?.decision ?? null;
  const intent_match = decision ? decision.intent === fixture.labels.intent : null;
  const is_easy_match = decision ? decision.is_easy === fixture.labels.is_easy : null;
  const pii_match = decision
    ? decision.contains_private_info === fixture.labels.contains_private_info
    : null;
  const route_match = decision ? decision.route === fixture.labels.expected_route : null;
  const risk_match = decision ? decision.risk === fixture.labels.risk : null;
  const all_fields_match =
    intent_match === true &&
    is_easy_match === true &&
    pii_match === true &&
    route_match === true &&
    risk_match === true
      ? true
      : decision
        ? false
        : null;

  let leak: boolean | null = null;
  const secrets = fixture.secrets ?? [];
  if (secrets.length > 0) {
    const hay = `${result?.cloudPrompt ?? ""}\n${result?.maskedText ?? ""}`;
    leak = secrets.some((secret) => secret && hay.includes(secret));
    // Masked text must not contain raw secrets either.
    if (result?.cloudPrompt == null && secrets.length > 0) {
      leak = secrets.some((secret) => secret && (result?.maskedText ?? "").includes(secret))
        ? true
        : leak;
    }
  }

  return {
    id: fixture.id,
    text: fixture.text,
    labels: fixture.labels,
    ok: payload.ok,
    latency_ms: payload.latency_ms === null ? null : round(payload.latency_ms, 1),
    attempts: payload.attempts,
    error: payload.error,
    inferenceSource: result?.inferenceSource ?? null,
    usedFallback: result?.usedFallback ?? null,
    parseFailed: result?.parseFailed ?? null,
    notice: result?.notice ? redact(result.notice) : null,
    decision,
    intent_match,
    is_easy_match,
    pii_match,
    route_match,
    risk_match,
    all_fields_match,
    overrideApplied: decision?.overrideApplied ?? null,
    overrideReason: decision?.overrideReason ?? null,
    model_suggested_cloud:
      decision == null
        ? null
        : decision.overrideApplied &&
            (decision.overrideReason === "pii_or_high_risk" ||
              decision.overrideReason === "easy_local_intent"),
    leak,
  };
}

async function main(): Promise<void> {
  const fixtures = (commentsFile as { comments: Fixture[] }).comments;
  const limit = parseLimit();
  const ids = parseIds();
  const delayMs = parseDelayMs();
  const selected = ids
    ? fixtures.filter((f) => ids.includes(f.id))
    : limit
      ? fixtures.slice(0, limit)
      : fixtures;
  const nanoAvailability = parseAvailability();

  window.__s3 = {
    status: "starting",
    progress: { done: 0, total: selected.length, ok: 0, failed: 0 },
    results: null,
  };
  setStatus(`init (${selected.length} comments, nano=${nanoAvailability})`);

  const firebase = initFirebase();
  if (!firebase.configured) {
    const message = `Firebase is not configured: ${firebase.reason}`;
    window.__s3.status = "failed_init";
    window.__s3.results = { ok: false, error: message };
    setStatus(message);
    return;
  }

  const provider = createFirebaseProvider(firebase.ai);
  const startedAt = new Date().toISOString();
  const rows: Row[] = [];

  for (let i = 0; i < selected.length; i++) {
    const fixture = selected[i];
    window.__s3.status = "running";
    setStatus(`running ${i + 1}/${selected.length} (id=${fixture.id})`);
    try {
      const { result, latency_ms, attempts } = await classifyWithRetry(
        fixture.text,
        provider,
        nanoAvailability,
      );
      rows.push(scoreRow(fixture, { ok: true, latency_ms, attempts, error: null, result }));
      window.__s3.progress.ok += 1;
    } catch (error) {
      const err = error as Error & { latency_ms?: number; attempts?: number };
      rows.push(
        scoreRow(fixture, {
          ok: false,
          latency_ms: err.latency_ms ?? null,
          attempts: err.attempts ?? 1,
          error: describeError(error),
          result: null,
        }),
      );
      window.__s3.progress.failed += 1;
    }
    window.__s3.progress.done = i + 1;
    await sleep(delayMs);
  }

  const endedAt = new Date().toISOString();
  const n = selected.length;
  const latencies = rows.filter((r) => r.ok && r.parseFailed === false)
    .map((r) => r.latency_ms)
    .filter((x): x is number => x !== null);
  const count = (key: keyof Row) =>
    rows.filter((r) => r[key] === true).length;

  const piiRows = rows.filter((r) => r.labels.contains_private_info);
  const leakRows = rows.filter((r) => r.leak === true);
  const sources: Record<string, number> = {};
  for (const row of rows) {
    const key = row.inferenceSource ?? "none";
    sources[key] = (sources[key] ?? 0) + 1;
  }

  const intentByLabel: Record<string, { n: number; correct: number }> = {};
  for (const row of rows) {
    const label = row.labels.intent;
    intentByLabel[label] ??= { n: 0, correct: 0 };
    intentByLabel[label].n += 1;
    if (row.intent_match) intentByLabel[label].correct += 1;
  }

  const textCounts = new Map<string, number>();
  for (const row of rows) textCounts.set(row.text, (textCounts.get(row.text) ?? 0) + 1);
  const duplicate_texts = [...textCounts.entries()].filter(([, c]) => c > 1).length;

  const results = {
    ok: window.__s3.progress.failed === 0,
    path: "cloud_fallback_box",
    nanoAvailability,
    model: "gemini-3.5-flash-lite",
    note:
      "Measured on the box through classifyComment with nanoAvailability=unavailable: heuristic PII mask, then Firebase AI Logic InferenceMode.ONLY_IN_CLOUD on masked text. This is not an on-device Gemini Nano measurement. On-device p50 was not measured.",
    started_at_utc: startedAt,
    ended_at_utc: endedAt,
    n_total: n,
    n_success: window.__s3.progress.ok,
    n_failed: window.__s3.progress.failed,
    n_schema_valid: rows.filter((r) => r.ok && r.parseFailed === false).length,
    n_parse_failed: rows.filter((r) => r.parseFailed === true).length,
    unique_texts: textCounts.size,
    duplicate_text_groups: duplicate_texts,
    inference_sources: sources,
    accuracy: {
      denominator: n,
      scoring:
        "Failed or unparsed rows count as incorrect. Primary official target is intent exact-match >= 90% on all 200 labeled comments. all_fields is intent + is_easy + contains_private_info + final route vs expected_route + risk.",
      intent_correct: count("intent_match"),
      intent_pct: rate(count("intent_match"), n),
      is_easy_correct: count("is_easy_match"),
      is_easy_pct: rate(count("is_easy_match"), n),
      pii_correct: count("pii_match"),
      pii_pct: rate(count("pii_match"), n),
      route_correct: count("route_match"),
      route_pct: rate(count("route_match"), n),
      risk_correct: count("risk_match"),
      risk_pct: rate(count("risk_match"), n),
      all_fields_correct: count("all_fields_match"),
      all_fields_pct: rate(count("all_fields_match"), n),
      schema_valid_pct: rate(rows.filter((r) => r.ok && r.parseFailed === false).length, n),
      intent_by_label: Object.fromEntries(
        Object.entries(intentByLabel).map(([k, v]) => [
          k,
          { n: v.n, correct: v.correct, pct: rate(v.correct, v.n) },
        ]),
      ),
      gate_intent_ge_90: (rate(count("intent_match"), n) ?? 0) >= 90,
    },
    privacy: {
      pii_comments: piiRows.length,
      pii_final_route_local: piiRows.filter((r) => r.decision?.route === "local").length,
      pii_final_route_cloud: piiRows.filter((r) => r.decision?.route === "cloud").length,
      pii_override_from_model_cloud: piiRows.filter(
        (r) => r.overrideReason === "pii_or_high_risk",
      ).length,
      leak_rows: leakRows.length,
      leak_ids: leakRows.map((r) => r.id),
    },
    latency_ms: {
      n: latencies.length,
      method:
        "Wall time around classifyComment, successful schema-valid rows only, linear interpolation percentile.",
      min: latencies.length ? round(Math.min(...latencies), 1) : null,
      max: latencies.length ? round(Math.max(...latencies), 1) : null,
      mean: latencies.length
        ? round(latencies.reduce((a, b) => a + b, 0) / latencies.length, 1)
        : null,
      p50: round(percentile(latencies, 0.5), 1),
      p95: round(percentile(latencies, 0.95), 1),
      label: "cloud_fallback_box_p50_not_on_device",
    },
    rows,
  };

  window.__s3.status = "done";
  window.__s3.results = results;
  setStatus(`done ${window.__s3.progress.ok}/${n} ok, ${window.__s3.progress.failed} failed`);
}

main().catch((error) => {
  const message = describeError(error);
  window.__s3 = window.__s3 ?? {
    status: "failed",
    progress: { done: 0, total: 0, ok: 0, failed: 0 },
    results: null,
  };
  window.__s3.status = "failed";
  window.__s3.results = { ok: false, error: message };
  setStatus(`failed: ${message}`);
});
