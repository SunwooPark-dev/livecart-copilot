# Benchmarks and model decisions

Moved out of the README so the README stays short. Raw summaries live in `docs/bench/`. All inputs are the 200 synthetic comments in `data/comments-200.json`.

> Honesty note: the AFTER phase uses a longer system prompt (`ROUTER_SYSTEM_PROMPT`, 1997 characters, sha16 `186997448ec77f14`) that was written after reading the BEFORE misses on this same 200-comment set (seller-writing and hold-until-next-drop comments). Unit tests forbid copying fixture comments into the prompt, but AFTER is **not** a held-out score. Do not read 200/200 as general accuracy.

## Benchmark Results

Official comments-200 measurements. The tables list those measured values.

### Official 3-way BEFORE vs AFTER on comments-200

| Model | Phase | Intent | Other | PII leaks | Schema | p50 | p95 | Failed |
|---|---|---|---|---|---|---|---|---|
| gemini-3.5-flash-lite default | BEFORE | 182/200 | 5/20 | 0 | 200 | 612.9 ms | 730.1 ms | 0 |
| gemini-3.5-flash-lite default | AFTER | 200/200 | 20/20 | 0 | 200 | 623.1 ms | 733.3 ms | 0 |
| gemini-4-neon thinkingLevel=XHIGH serviceTier=priority | BEFORE | 195/200 | 18/20 | 0 | 200 | 15303.9 ms | 119674.7 ms | 0 |
| gemini-4-neon thinkingLevel=XHIGH serviceTier=priority | AFTER | 200/200 | 20/20 | 0 | 200 | 6000 ms | 96771.2 ms | 0 |
| gemini-4-carbon thinkingLevel=HIGH serviceTier=priority | BEFORE | 196/200 | 19/20 | 0 | 196 | 17995.5 ms | 89198.5 ms | 4 |
| gemini-4-carbon thinkingLevel=HIGH serviceTier=priority | AFTER | 184/200 | 20/20 | 0 | 184 | 11356.3 ms | 189483.2 ms | 16 |

gemini-4-neon thinkingLevel=XHIGH serviceTier=priority AFTER has `served_priority` 200. Its BEFORE misses were 5 misclassifications: hold-until-next-drop questions and fulfillment-plan other.

gemini-4-carbon failed counts (16 AFTER, 4 BEFORE) were 270s fetch timeouts, not misclassifications. Completed-row intent was 184/184 AFTER and 196/196 BEFORE. The single BEFORE other miss was a timed-out row.

### gemini-4-neon default-thinking side reference

| Phase | Intent | Other | PII leaks | Schema | p50 | p95 |
|---|---|---|---|---|---|---|
| BEFORE | 194/200 | 16/20 | 0 | 200 | 6507.2 ms | 16384.8 ms |
| AFTER | 200/200 | 20/20 | 0 | 200 | 4622.4 ms | 13792 ms |

### API findings

- `serviceTier` `"fast"` returns HTTP 400.
- `thinkingLevel` `"ultra"` returns HTTP 400.
- gemini-4-carbon `thinkingLevel` XHIGH returns HTTP 400.
- `serviceTier=priority` returns HTTP 200 and was served as priority.
- Claude Opus was not run.

### Strong-model eval and the hosted demo

gemini-4-neon thinkingLevel=XHIGH serviceTier=priority won the strong-model eval. AFTER intent tied with gemini-3.5-flash-lite at 200/200. The BEFORE tie-break was 195/200 for neon XHIGH+priority versus 182/200 for gemini-3.5-flash-lite.

The hosted demo remains `gemini-3.5-flash-lite` on Firebase project `livecart-copilot`, Spark plan without Blaze, inside the 15 RPM budget. Official AFTER latency was p50 623.1 ms and p95 733.3 ms for gemini-3.5-flash-lite, and p50 6000 ms and p95 96771.2 ms for gemini-4-neon thinkingLevel=XHIGH serviceTier=priority.

### Carbon AFTER 184/200 and the hosted-model decision (2026-11-27)

The official gemini-4-carbon AFTER first run was intent 184/200, other 20/20, PII leaks 0, schema 184, p50 11356.3 ms, p95 189483.2 ms, failed 16. Those 16 were all `fetch failed` at about 270s, not misclassifications. Intent on completed rows in that first run was 184/184.

A timeout retry of the same 16 rows, using the same system prompt (`sha16` 186997448ec77f14, 1997 characters), `thinkingLevel=HIGH`, and `serviceTier=priority`, produced 15/16 HTTP 200 responses with the correct intent, all served as priority. Id 175 timed out once more at 270s, then succeeded on a follow-up retry (HTTP 200, intent `order`, served priority, 12030 ms). Combined first-run successes plus those timeout retries: intent 200/200, other 20/20, PII leaks 0. Prompt wording was not the cause of the official 184/200.

The hosted demo's Firebase project `livecart-copilot` (Spark, no Blaze) was probed through Firebase AI Logic (`firebasevertexai.googleapis.com`) with App Check. Control: `gemini-3.5-flash-lite` returned HTTP 200. `gemini-4-carbon` (default, `thinkingLevel=HIGH`, and HIGH plus `serviceTier=priority`) returned HTTP 429 `RESOURCE_EXHAUSTED`: "You exceeded your current quota, please check your plan and billing details." Quota metric `generativelanguage.googleapis.com/generate_content_free_tier_requests`, limit 0, model `gemini-4-carbon` (Free Tier requests per day and per minute). The Sprint 3 quota key was not added to the app, the repo, or Vercel.

The hosted demo therefore stays on `gemini-3.5-flash-lite` as the working fallback, with the 15 RPM client cap. Firebase AI Logic typings allow `thinkingLevel` up to HIGH (not XHIGH) and do not expose `serviceTier`. The app's default cloud timeout is 8000 ms; official Carbon AFTER p50 was 11356.3 ms, so Carbon would also be too slow for that timeout even if billing allowed it.

The same Firebase AI Logic + App Check probe was repeated for `gemini-4-neon` on 2026-11-27 (America/Los_Angeles, 11:08 PT). Control `gemini-3.5-flash-lite` again returned HTTP 200. `gemini-4-neon` was tried at default, `thinkingLevel=HIGH`, `thinkingLevel=XHIGH`, HIGH plus `serviceTier=priority`, and XHIGH plus priority. All five Neon attempts returned HTTP 429 `RESOURCE_EXHAUSTED`: "You exceeded your current quota, please check your plan and billing details." Quota metric `generativelanguage.googleapis.com/generate_content_free_tier_requests`, limit 0, model `gemini-4-neon` (Free Tier requests per day and per minute), and the same limit 0 on `generate_content_free_tier_input_token_count`. Because the request was rejected at the Free Tier quota layer, it is 미확인 whether Firebase AI Logic would accept `thinkingLevel=XHIGH` or `serviceTier=priority` if billing allowed it. The hosted demo was not switched to Neon, and no Blaze or paid plan was added.



## Hosted 20-call latency runs (2026-11-29)

Two scripts ran against the same production URL and the same per-IP cap at overlapping times, so these are not independent replications. Both used `scripts/bench-hosted-classify.mjs` (Carbon 8 s client abort, then flash-lite 9 s, 60 s tier skip, 4,500 ms spacing, nearest-rank percentile). Both measure `/api/classify` only (no Firebase / local-rules steps).

**Run A** — 02:09–02:10:47 PT. Raw: `docs/bench/hosted-20-call-20261129-runA.jsonl`. Write-up: `docs/bench/HOSTED_CLASSIFY_20261129.md`. End-to-end p50 889 ms, p95 9,001 ms, max 9,195 ms. 19/20 answered by flash-lite; 1/20 lite client abort (call 8). Carbon attempts: 8,001 ms client abort and 7,181 ms HTTP 504. Flash-lite request p50 869 ms, p95 1,193 ms (the 9,001 ms timeout is in that set's max).

**Run B** — 02:10:26–02:12:30 PT. Raw: `docs/bench/hosted-20-call-20261129.jsonl`. Summary: `docs/bench/hosted-20-call-20261129.summary.json`.

## Hosted 20-call latency run (2026-11-29 02:10:26–02:12:30 PT)

Script: `scripts/bench-hosted-classify.mjs` against https://livecart-copilot.vercel.app (production SHA `e32725b`, deployment `dpl_BawFZAifnvK3rVFaKZVSQXmH7Es1`). The script mimics the browser proxy chain: Carbon with an 8 s client abort, then `gemini-3.5-flash-lite` with a 9 s client abort, and skips a failed tier for 60 s. Spacing was 4,500 ms. Percentiles use nearest-rank index `ceil(p/100*n)-1`. Raw rows: `docs/bench/hosted-20-call-20261129.jsonl`. Summary: `docs/bench/hosted-20-call-20261129.summary.json`.

This measures `/api/classify` only. The live app would then try Firebase AI Logic (9 s) and labeled local rules if both proxy tiers fail. Those last two steps were not in this run.

| Scope | n | p50 | p95 | max / notes |
|---|---:|---:|---:|---|
| End-to-end (all 20 calls) | 20 | 806 ms | 8,122 ms | max 9,001 ms |
| Answered by flash-lite proxy | 19 | 806 ms (e2e) | 8,122 ms (e2e) | 2 of these include a ~7 s Carbon 504 first |
| Flash-lite proxy step only (HTTP 200) | 19 | 795 ms | 963 ms | min 733 ms, max 963 ms |
| Flash-lite only, Carbon already skipped | 17 | 795 ms | 963 ms | typical live-feed path after the first Carbon miss |
| Carbon attempts | 2 | — | — | both HTTP 504 at 7,241 ms and 7,153 ms (server budget is 7 s) |
| Failed (flash-lite client abort) | 1 | 9,001 ms | 9,001 ms | call 19; Carbon was still in the 60 s skip window |

The 8,122 ms end-to-end p95 is the Carbon-timeout-then-flash-lite path, not a slow flash-lite call. Carbon did not answer any of the 20 comments in this run.

## Hosted cloud classify proxy — current timeouts (2026-11-29)

The 2026-11-27 note below described an earlier in-function Carbon→Neon cascade with a 25 s budget. That path is no longer what the hosted demo runs. As of SHA `e32725b`:

- The browser calls `/api/classify` with `tier=primary` (Carbon, `thinkingLevel=HIGH`, `serviceTier=priority`). The server stops Carbon at 7 s; the client aborts at 8 s.
- On timeout or error, the browser calls `/api/classify` with `tier=lite` (`gemini-3.5-flash-lite`). The server stops it at 8 s; the client aborts at 9 s.
- A tier that fails is skipped for 60 s so one slow model does not add seconds to every later comment. Only one Carbon probe runs at a time.
- If both proxy tiers fail, the browser tries Firebase AI Logic `ONLY_IN_CLOUD` `gemini-3.5-flash-lite` (App Check, 9 s), then labeled local rules in the browser, which always answers.
- After the temporary quota key is deleted (~2026-11-30) the proxy returns an error and the same Firebase-then-local-rules path keeps the demo usable, with the path named on each feed badge.

## Hosted cloud classify proxy (2026-11-27)

The hosted demo still classifies on Firebase project `livecart-copilot` with `gemini-3.5-flash-lite` as the automatic fallback. A Vercel serverless function at `/api/classify` can call `gemini-4-carbon` first (`thinkingLevel=HIGH`, `serviceTier=priority`, 25s budget). If Carbon fails quickly and at least 8s remain, the function tries `gemini-4-neon` (`thinkingLevel=XHIGH`, `serviceTier=priority`). On proxy error, HTTP 401/403/429, timeout, or a missing server key, the browser falls back to the existing Firebase AI Logic flash-lite path. The UI shows the model that actually answered.

The Sprint 3 quota key is stored only as a Vercel production sensitive environment variable. It is not in the client bundle, the git repository, responses, or logs. The client still masks PII before any cloud call and sends only the masked prompt. The function checks origin, caps input length, and applies a per-IP rate limit plus a global daily cap.

Spark probes on `livecart-copilot` (no quota key) remain unchanged: `gemini-4-carbon` and `gemini-4-neon` returned HTTP 429 with Free Tier limit 0; `gemini-3.5-flash-lite` returned HTTP 200. After the key expires around 11/30 the fallback keeps the demo working.

### Order line quantity

A leading `2 ×` or `2x ` count marker is stripped from the product name and used as the quantity, so `2 × red hoodies please, size M` is captured as quantity 2 and product `red hoodies please, size M`, not `1 × × red hoodies please, size M`.
