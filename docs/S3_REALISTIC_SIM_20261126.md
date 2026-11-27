# LiveCart Copilot S3 realistic traffic sim + overload (C + D)

Measured: 26 Nov 2026, 22:15:40–22:17:53 PT (America/Los_Angeles)
Auth: hackathon quota key, `x-goog-api-key` header only (never printed or written to a tracked file).
Model: `gemini-3.5-flash-lite`.
Path: production `classifyComment` with `nanoAvailability=unavailable` (heuristic mask, then cloud classify), plus a short unschematized `generateContent` for end-of-stream order-sheet calls.
**Latency label:** wall time on the **direct Gemini Developer API Node path**, not the in-app Firebase AI Logic / App Check path. Do not treat these latencies or RPM figures as Firebase or free-tier numbers. The 24 Nov Firebase path hit HTTP 429s at 15 RPM.

Runner (outside the app git repo): `quota-run/s3-realistic-sim.mts`. Raw JSON: `S3_REALISTIC_SIM_20261126.json`. Seed: 20261126. App source was **not** changed. The graceful-degradation logic in D4 exists only in the runner prototype.

Total HTTP requests sent in this run: **1,475**. Combined with the earlier A+B scale test (1,600): **3,075** on this key after the 26 Nov 200-comment rerun. D stayed under the ~3,000 extra-request budget.

No commit or push was made.

---

## C. Market sizing — primary customer and traffic (cited sources; unverified = 미확인)

### Primary customer

US solo and small live-commerce sellers who host shoppable livestreams, especially on **Whatnot** and **TikTok Shop LIVE**. They classify incoming chat (orders, questions, spam) while on camera and should not upload buyer names or phone numbers just to sort comments.

Instagram native Live Shopping ended on 16 March 2023 (Meta / TechCrunch coverage of the shutdown). Sellers can still demo on IG Live and send buyers to a website checkout, but IG is **not** treated here as a primary in-app live-checkout surface.

### How many such sellers exist

| Claim | Figure | Source | Notes |
|---|---|---|---|
| Whatnot total seller headcount | **미확인** | Official 2026 State of Live Selling does not publish a census | https://blog.teamwhatnot.com/unitedstates/2026livesellingreport (28 Jan 2026) |
| Whatnot live sales, 2025 | $8B, more than doubled YoY; ~60% of an estimated $22B North America + Europe live-shopping market | Same Whatnot report | Market $22B is Whatnot's estimate, not a third-party census |
| Whatnot full-time share | 1 in 8 sellers full-time, up 20% YoY; successful full-time cohort averages 3–4 lives/week and over $13k/month | Same Whatnot report | Cohort of successful full-time sellers, not all sellers |
| Whatnot new accounts last year | 20M new accounts; 95 min/day engagement | Same Whatnot report | Accounts ≠ sellers; 95 min is viewer/user engagement, not show length |
| TikTok Shop US small businesses actively selling | more than 215,000 (sellers under $15M revenue), up 25% YoY; sales from those businesses +66% in 2025 | TikTok Shop via Modern Retail, 19 May 2026 | https://www.modernretail.co/operations/tiktok-shop-says-sales-from-u-s-small-businesses-climbed-66-in-2025/ — **Shop sellers, not necessarily LIVE hosts**. LIVE share: **미확인** |
| TikTok Shop US LIVE shopping hours, 2024 | over 8 million hours | TikTok Newsroom | https://newsroom.tiktok.com/tiktok-shop-is-where-shoppers-come-to-discover?lang=en |
| TikTok Shop BFCM 2025 | sales exceeding $500M over four days; 760k livestream sessions; 1.6B views; livestream sales +84% YoY | TikTok Newsroom | https://newsroom.tiktok.com/tiktok-shop-had-our-biggest-bfcm-weekend-ever?lang=en (campaign 12 Nov–1 Dec 2025) — campaign peak, not a typical weekday |
| Combined unique Whatnot + TikTok LIVE sellers | **미확인** | Overlap unknown | Do not add the incomplete floors |

Chrome / Gemini Nano availability among this audience: **미확인**. The 10% / 30% / 100% no-Nano figures below are **scenarios**, not measurements.

### Chat velocity (comments per minute)

Official platform cpm: **미확인**.

Observed (not a census): Ghost Agent live-selling benchmarks, 28 Oct 2026, 15,258 shows from 28 Sep–28 Oct 2026, biased toward active/established sellers — https://www.ghostagent.ai/live-selling-benchmarks

- Whatnot median: 549 chat messages / 238 min ≈ **2.31 cpm**; median show length 238 min.
- TikTok Live median: 930 / 253 min ≈ **3.68 cpm**.
- Whatnot sales peak 9–10pm ET (~7.5% of items in that hour); 7pm–midnight ≈ 35% of items; most common start 6pm ET.

Unofficial blogs (StreamWrapped, MomentIQ) sometimes cite 10–50 cpm as “healthy” and 50–200 cpm as “very active,” or 50–100 cpm at 500+ concurrent viewers. These are **not official** and are used only as a labeled busy-stream ceiling (50 cpm), not as a median.

### Year-1 LiveCart funnel — **assumptions, not a forecast**

None of the following is a measured LiveCart metric. Each row is labeled.

| Item | Value | Type |
|---|---|---|
| Year-1 active sellers | 1,000 | **Assumption** (illustrative, not a target or prediction) |
| Shows per seller per week | 3 | **Assumption**, inspired by Whatnot's 3–4/week successful full-time cohort, not claimed as the average seller |
| Daily sessions | 1,000 × 3 / 7 ≈ **429** | Derived from the two assumptions above |
| Median show length | 238 min | Ghost Agent Whatnot **median** (observed sample, not a census) |
| Uniform concurrent sellers | 429 × 238 / 1,440 ≈ **71** | Derived |
| Peak factor | 7.5% / (100/24) ≈ **1.80** | **Assumption** that seller concurrency follows the Ghost Agent 9–10pm ET sales-hour shape (~7.5% of items in one hour vs uniform 4.17%) |
| Peak concurrent sellers | 71 × 1.80 ≈ **128** | Derived from the rows above |
| Base cpm | ~3 | Mid of Ghost Agent observed medians 2.31–3.68 |
| Busy-stream cpm | 50 | Unofficial ceiling, labeled as such |
| Mixed cpm (80% at 3 + 20% at 50) | **12.4** | **Assumption** about mix, not measured |
| Nano unavailable share | 10% / 30% / 100% | **Scenarios**; actual share **미확인** |

Implied peak cloud comment rate (comments/min, before order-sheet calls):

`peak_concurrent × cpm × noNanoFrac`

| Scenario | Peak cloud RPM (comments only) | Vs 600 RPM client cap |
|---|---:|---|
| 128 sellers × 3 cpm × 30% no-Nano | ≈ 115 | under |
| 128 × 3 cpm × 100% | ≈ 384 | under |
| 128 × 12.4 cpm mixed × 30% | ≈ 476 | under |
| 128 × 12.4 cpm mixed × 100% | ≈ 1,587 | **over** |
| 128 × 50 cpm busy × 30% | ≈ 1,920 | **over** |
| 128 × 50 cpm busy × 100% | ≈ 6,400 | **over** (analytical) |

10% no-Nano was kept analytical only (not simulated). End-of-stream order-sheet calls add about one cloud generate per session, which is small next to comment volume except at the moment many streams end together.

**How many concurrent sellers the cloud path supports at the 600 RPM client cap**

`N = 600 / (cpm × noNanoFrac)` (comments only; direct API path):

| cpm | 30% no-Nano | 100% no-Nano |
|---:|---:|---:|
| 3 (observed-median-like) | ≈ 667 | ≈ 200 |
| 8.1 (this sim's base mix: 70% at 3 + 30% at 20, no flash) | ≈ 247 | ≈ 74 |
| 12.4 (assumed 80/20 with unofficial 50 cpm busy) | ≈ 161 | ≈ 48 |
| 50 (unofficial busy ceiling) | ≈ 40 | ≈ 12 |

Year-1 peak of **128** concurrent sellers fits under the 600 RPM cap at median cpm, and at the mixed 12.4 cpm / 30% no-Nano case (~476 RPM). It **does not** fit if every seller lacks Nano and chat is at the mixed or busy rates. Those overflow cases are why graceful degradation matters even if today's quota key did not return 429s.

---

## D. Simulation design

Not a real-time 90-second wall-clock hold of 40 streams. The runner built a **90 s virtual-time** event list (Poisson arrivals, per-stream flash sale), then replayed the **cloud-bound jobs as a batch** with a concurrency limit and, except in D3, a 600 RPM token bucket (100 ms spacing). Order-sheet calls were appended at virtual t=90s for each stream and executed in the same batch.

| Parameter | Value |
|---|---|
| Concurrent simulated streams | 40 |
| Virtual peak window | 90 s |
| Rate mix | 70% of streams at 3 cpm, 30% at 20 cpm (20 is a conservative busy stand-in, **not** the unofficial 50 cpm ceiling) |
| Flash spikes | 5 s × 5× rate, one window per stream, start time randomized |
| Comment text | sampled with replacement from `app/data/comments-200.json` (synthetic) |
| Intent mix | whatever the sampled fixtures contain (dataset is 110 order / 40 question / 30 spam / 20 other) |
| no-Nano | drawn **per stream** (D1 = 30%, D2 = 100%). Comment share can differ from the stream fraction if busy streams land in one bucket. |
| Nano comments | not sent to the API (assumed on-device) |
| End-of-stream | 1 order-sheet generate per stream, always cloud in this runner |
| Client cap (D1, D2, D4) | 600 RPM, concurrency 8 |
| D3 overload | no cap, concurrency 48, 300 comments all at virtual t=0, 8 s timeout, first try only |
| D4 protected prototype | same 300 jobs, cap on, concurrency 8, retry with exponential backoff + jitter (up to 3 attempts), circuit breaker → `heuristicDecision`, immediate order capture |

**Metric caveats**

- `latency_ms` includes token-bucket wait when the 600 RPM cap is on (D1, D2, D4). D3 has no cap, so its latency is closer to raw HTTP.
- `queue_wait_ms` in the JSON is **not** the rate-limiter wait (that wait is inside `latency_ms`). It is nearly zero in every scenario. `max_backlog` is in-flight concurrency (capped at 8 or 48).
- `dropped_orders` counts gold-label or regex-“orderish” comments whose classify **failed** in naive/overload mode. `captured_orders` counts comments the model (or D4's immediate-capture / heuristic path) treated as `intent=order`, so it can **exceed** `expected_order_comments` when the model over-predicts `order`. That gap is a classification issue, not a drop.
- D4 immediate capture uses gold `intent=order` **or** a keyword regex, so D4 `captured_orders` is not comparable 1:1 with D3.
- Achieved RPM = `requests / elapsed_ms × 60,000`. D3's 3,741.43 RPM is a **4.811 s burst**, not a sustained one-minute rate.

---

## D results (measured)

| Scenario | Jobs (comments + sheets) | HTTP | Achieved RPM | p50 / p95 / p99 (ms) | 429 | Timeouts | Other errors | cloud ok / fail | Heuristic fallbacks | max_backlog | Expected gold orders | Captured as order | Dropped (failed classify of orderish) |
|---|---:|---:|---:|---|---:|---:|---:|---|---:|---:|---:|---:|---:|
| D1 peak, 30% no-Nano, in cap | 242 (202+40) | 242 | 426.08 | 790.5 / 984.2 / 1276.8 | 0 | 0 | 1 | 241 / 1 | 0 | 8 | 111 | 123 | **1** |
| D2 peak, 100% no-Nano, in cap | 633 (593+40) | 633 | 593.64 | 796.0 / 945.2 / 1039.5 | 0 | 0 | 0 | 633 / 0 | 0 | 8 | 302 | 344 | 0 |
| D3 overload past 600 RPM cap | 300 (300+0) | 300 | **3741.43** (burst) | 570.6 / 712.5 / 798.5 | 0 | 0 | 0 | 300 / 0 | 0 | 48 | 190 | 205 | 0 |
| D4 same 300, protected prototype | 300 (300+0) | 300 | 591.70 (self-capped) | 799.1 / 923.6 / 992.7 | 0 | 0 | 0 | 300 / 0 | 0 | 8 | 190 | 210 | 0 |

Wall times: D1 34,078 ms; D2 63,978 ms; D3 4,811 ms; D4 30,421 ms.

D1 realized 202 cloud comments out of 425 total comments in the 90 s virtual window (47.5% of comments, not 30%). The 30% draw is per stream; this seed put more volume on no-Nano streams. Virtual cloud comment rate in D1 ≈ 202 / 90 × 60 = **134.7 comments/min**, plus 40 order-sheet calls. D2 virtual cloud comment rate ≈ 593 / 90 × 60 = **395.3 comments/min**, plus 40 sheets — under the 600 RPM cap, which is why D2's achieved 593.64 RPM sat on the client limiter with 0 errors.

D1's single failure: 1 non-429, non-timeout, non-401/403 error (`otherErrors=1`). The HTTP status / body was **not persisted** in the JSON, so the exact cause is **미확인**. That failure is the 1 dropped orderish comment in naive mode. Captured (123) > expected (111) because the model also labeled some non-order fixtures as `order` (same weak-`other` pattern as the scale test).

### Overload behavior past the 600 RPM client ceiling

D3 fired 300 classify requests with no client cap and 48 in flight. All 300 succeeded. **0 HTTP 429, 0 timeouts, 0 other errors.** p95 was 712.5 ms (faster than the capped runs, because nothing queued behind the token bucket). Achieved **3,741.43 RPM over 4.811 s**.

What this does **not** show:

- A sustained 1-minute rate of 3,741 RPM. That was not run. A sustained vendor ceiling is still **미확인**.
- The in-app Firebase AI Logic + App Check path. Free-tier Firebase already returned 429s at 15 RPM on 24 Nov.
- Behavior after this ~4-day hackathon quota account expires.
- The D4 circuit breaker, retries, or heuristic fallback against real 429s — those branches never fired (`heuristic_fallbacks=0`) because the API did not saturate. The prototype is implemented in the runner and was not empirically exercised against vendor errors. A larger burst to hunt a 429 was not launched, to stay inside the request budget and avoid stressing the key.

### Capacity verdict

- On this **direct Gemini API / quota-key** path, a Year-1-like peak of ~128 concurrent sellers at median or mixed-30% no-Nano rates is within the 600 RPM **client** cap (analytical). The 40-stream, 90 s virtual peak at 100% no-Nano (~395 comments/min) also stayed inside the cap and completed with 0 errors (measured, batch replay).
- The same Year-1 peak at **100% no-Nano and mixed 12.4 cpm** (~1,587 RPM) exceeds the client cap. That case is an **extrapolation**. The D3 burst suggests this quota key can absorb a short spike well above 600 RPM with no 429s, but that is not a license to remove the client cap, and it does not apply to the Firebase / free-tier hosted-demo path.
- The **product UI will still drop orders today** if a single cloud call fails, because it has almost none of the D4 protections. “The API did not fall over in this burst” is not the same as “the service will not fall over in a seller's browser.”

---

## App protections: what exists now vs what is missing

Audit of current `app/src` (no edits made). Bench-only code is called out as not shipping in the product UI.

### Present

| Protection | Where | What it actually does |
|---|---|---|
| Parse retry once, same path only | `app/src/ai/router.ts` 113–121 | Retries JSON parse failure. **Not** an HTTP 429 / timeout retry. On second failure, holds locally as `intent=other` (123–133) via `manualHoldDecision`. |
| End-of-sale waits for in-flight classifies | `app/src/main.ts` 231–238 | `pending` is a counter (`main.ts` 39, 195, 212). It is **not** a backlog queue and applies **no backpressure**. |
| Failed classify restores text to the draft box for manual retry | `app/src/main.ts` 207–210 | The comment is **not** added to `orders` or `originalComments`. If a second comment fails while `draft` is already set, `draft = draft \|\| text` **keeps the first and drops the second**. |
| Heuristic PII mask before any cloud classify | `app/src/ai/router.ts` 31–35, 79–89 | Fallback path sends masked text only. |
| App is the privacy authority | `app/src/ai/decide.ts` 12–19 | Forces `route=local` on PII / high risk and on easy local intents. |
| Local heuristic exists (demo / fallback helper) | `app/src/ai/demoProvider.ts` 35–62 `heuristicDecision` | **Not wired** as a circuit-breaker fallback in the product classify path. |
| 429/5xx retry in the bench harness only | `app/src/s3-bench.ts` 144–169 (`classifyWithRetry`, 4 attempts; 60 s wait on 429, else exponential, **no jitter**) | **Not used** by `main.ts`. |

### Missing in the product UI

| Need (Sunwoo: service must not fall over) | Evidence it is missing |
|---|---|
| Client-side rate limiter | No token bucket or RPM cap around `classifyInCloud` / `generatePreferOnDevice`. `firebaseProvider.ts` 72–84 calls `generateContent` immediately. |
| Queue with backpressure | `main.ts` 118 is `void handleComment(text)` (fire-and-forget). `replaySamples` (187–190) awaits one-by-one, but live submit does not. Unbounded in-flight classifies. `pending` only counts them. |
| Retry with exponential backoff + jitter on HTTP 429/5xx/timeout | Product path has none. Router retry is parse-only (`router.ts` 113–121). Bench retry has no jitter and is not wired to the UI. |
| Circuit breaker → local heuristic when cloud is saturated | No breaker state. `heuristicDecision` is unused by `classifyComment`. On Nano failure the app still goes to **masked cloud**, not to a local heuristic classify. |
| Timeouts on cloud/device calls | `firebaseProvider.ts` 65–84: no `AbortController`, no `Promise.race` timeout on `generateContent`. A hung request can sit until the tab is closed. Whether the Firebase SDK accepts a fetch signal is **미확인**; a wrapper timeout can still ignore late results. |
| No dropped orders if classify is delayed or fails | `applyToLists` (`main.ts` 217–220) pushes to `orders[]` only after a **successful** classify with `intent===order`. `generate.ts` 27–42 / 44–47 builds the sheet from that array; if classify never succeeded the line is omitted (`- (no orders captured)`). Delayed classifies are only covered if `onEnd` is used and the call eventually succeeds (231–238). Failures are not captured as pending orders. |

### D4 runner prototype (not in the app)

Implemented only in `quota-run/s3-realistic-sim.mts`: 600 RPM limiter (`RateLimiter`, lines 62–73, 170); concurrency 8 (186); up to 3 retries with exponential backoff + jitter (223–241); circuit breaker opens for 5 s after 5 failures in the last 10 (264–268) and then uses `heuristicDecision` (212–218, 259–262); 8 s `AbortController` timeout (80–81); immediate capture of orderish comments before classify returns (195–198). In this run the breaker and retry paths were **not empirically triggered** (0 429s, 0 heuristic fallbacks). Immediate capture is why D4 reported 210 captured vs 190 gold orders (keyword regex plus model `order` labels) with 0 drops.

---

## Minimal fix list (proposed; not applied)

Do not implement until Sunwoo approves. Keep the change small enough to land before the 28 Nov feature freeze if a slice is approved; otherwise defer post-freeze and document the risk in the submission.

1. **Pending order capture (highest priority — “no dropped orders”).** In `handleComment`, as soon as the seller submits (or a live comment arrives), append a `status=pending_classification` line to a held list (and to `originalComments` in masked form only if needed for the sheet). On success, update intent / promote to `orders[]`. On failure, keep the pending row for manual confirm. Stop using the draft box as the only safety net. Fix the `draft = draft \|\| text` second-failure drop (`main.ts` 209).
2. **Timeouts.** Wrap `classifyInCloud`, `classifyOnDevice`, and `generatePreferOnDevice` in `firebaseProvider.ts` (65–84) with a hard timeout (e.g. 8 s). If the Firebase SDK cannot abort, use `Promise.race` and ignore a late result.
3. **Bounded queue + backpressure.** Replace fire-and-forget (`main.ts` 118) with a small in-flight cap (e.g. 4–8) and a bounded queue. When the queue is full, still accept the comment into the pending list (step 1) and shed classify work rather than dropping the text. Surface queue depth in the UI.
4. **Rate limiter.** Token bucket in front of cloud calls, configurable RPM (conservative default for a free-tier hosted demo, e.g. 15; higher only on a known quota path). Prevents one busy sale, or several demo judges, from stampeding the shared key.
5. **Retry with exponential backoff + jitter** on 429 / 503 / 500 / 502 / 504 / timeout, max ~3 attempts, jittered delay (reuse the idea in `s3-bench.ts` 144–169, but add jitter and do **not** block the UI for a 60 s hard wait). Retry must not escalate a parse failure to a different backend (`router.ts` already states this).
6. **Circuit breaker.** After N cloud failures in a short window, skip cloud classify for easy comments and use `heuristicDecision` + `applyRoutingOverride` (PII still masked and forced local). Cooldown, then probe with one cloud call. Hard / long-form comments can wait in the pending queue.

Suggested first slice if freeze time is tight: **(1) + (2) + (3)**. Limiter, retry, and breaker (4–6) are the next slice; the D4 runner already sketches them.

---

## What was not measured

- On-device Gemini Nano accuracy, latency, and availability share: **미확인**.
- Firebase AI Logic / App Check overload on this quota account: **미확인** (this run was direct API).
- Sustained vendor RPM ceiling (1-minute or longer above 600 or 3,741 burst RPM): **미확인**.
- Exact HTTP status of the 1 D1 `otherErrors` failure: **미확인**.
- Billing-console spend: **미확인**.
- Real marketplace chat, real order volume, or private seller metrics (none were used).

---

## Protections applied (26 Nov 2026, after D)

Sunwoo's priority: the service must not fall over. The six product-path protections proposed above were implemented in the app (Grok Build `grok-4.7` headless, then review + a small limiter/overflow fix). **No commit or push.** The key and `.env.local` were not read into or written to any tracked file.

### What landed

| # | Protection | Where |
|---|---|---|
| 1 | Immediate pending capture for orderish comments; failed text goes to a held list (no `draft = draft \|\| text`) | `app/src/ai/saleSession.ts`, `app/src/ai/orders.ts` (`pendingLineFromComment`), `app/src/main.ts` |
| 2 | Hard timeout on `generateContent` (default 8 s) | `app/src/ai/cloudGuard.ts` `withTimeout`; on-device in `firebaseProvider.ts`; cloud via `wrapRouterProvider` |
| 3 | Bounded classify queue (default 8 in flight, 32 waiting) with backpressure; overflow is deferred and classified when a slot opens; `onEnd` drains all unfinished work | `saleSession.ts`; submit is `session.enqueue` (no fire-and-forget) |
| 4 | Client RPM limiter on cloud calls only (product default **15 RPM**, configurable) | `cloudGuard.ts` + `createFirebaseProvider(ai, { rpm, timeoutMs, ... })` |
| 5 | Retry 429 / 5xx / timeout, max 3 attempts, exponential backoff + jitter; 401/403 not retried | `cloudGuard.ts` `runCloud` |
| 6 | Circuit breaker: 5 failures in the last 10 cloud classifies opens a 5 s cooldown; easy comments use `heuristicDecision` + `applyRoutingOverride`, `inferenceSource=NONE` | `cloudGuard.ts` `wrapRouterProvider`; notice in `router.ts` |

Review fixes (after the Grok Build diff, not committed): (a) overflow comments are classified when a slot frees and at end-of-sale drain, instead of staying pending forever; (b) the RPM limiter grants start-time slots only and no longer serializes HTTP (a first version waited for each call to finish, which capped a 600 RPM regression at ~98 RPM).

### Injected-failure tests (mocked provider, no live API)

`tests/degrade.test.ts`, run with the rest of the suite on 26 Nov 2026, 22:51:49 PT (America/Los_Angeles): **49/49 passed** (`npm test`). `npm run build` (tsc + vite) passed.

Proven:

- Orderish comments stay on the order list as `pending` through injected 429, timeout, and 5xx; a second failure does not discard the first held comment.
- After 5 cloud 429s the breaker opens (no further cloud classify); a local heuristic is used (`inferenceSource=NONE`); after the 5 s cooldown a successful probe closes it and later comments hit the cloud mock again.
- Flooding 6 comments into a 2+2 queue keeps the classify backlog at 4 at the peak; all 6 orderish rows are captured immediately; after drain all 6 are confirmed (overflow was classified when slots opened).
- Hanging cloud calls time out with status 408; 401 is not retried; 429 retries with backoff then succeed; two in-flight calls can overlap after spaced slot grants.

Existing privacy / schema / masker tests still pass (8 cloud-never-sees-raw, etc.).

### Real-API D1 30% no-Nano regression (same seed, ≤300 requests)

Path: production `classifyComment` + `SaleSession` + `wrapRouterProvider`, direct Gemini Developer API Node, `x-goog-api-key` header only, model `gemini-3.5-flash-lite`. **This is not the in-app Firebase path.** The rerun used `rpm: 600` (same client cap as the original D1, not the product default of 15) so the comparison is about capture/errors, not free-tier pacing. Seed 20261126, 40 streams, 90 s virtual, 30% no-Nano (same event set: 465 events, 242 cloud jobs, 202 comments + 40 sheets). Runner: `quota-run/s3-protections-rerun.mts` (outside app git). JSON: `S3_PROTECTIONS_RERUN_20261126.json`. Measured 22:48:55–22:51:23 PT.

| | D1 before (naive, no product protections) | D1 after (app guard + SaleSession) |
|---|---|---|
| When | 22:15:40–22:17:53 PT | 22:48:55–22:51:23 PT |
| HTTP | 242 | 242 |
| 429 / timeouts / other errors | 0 / 0 / **1** | 0 / 0 / **0** |
| p50 / p95 / p99 (ms) | 790.5 / 984.2 / 1276.8 | 613.6 / 720.0 / 791.0 |
| Achieved RPM | 426.08 | 98.09 |
| Elapsed | 34,078 ms | 148,023 ms |
| Expected gold orders | 111 | 111 |
| Captured as order | 123 | 123 (all confirmed, 0 pending) |
| Dropped (gold order not on the list) | **1** (the one otherError) | **0** |
| Held comments / heuristic fallbacks | n/a / 0 | 0 / 0 |

`captured > expected` is still model over-prediction of `intent=order`, not a drop. The after-run dropped 0 because pending capture keeps an orderish row even if classify were to fail; in this rerun classify also had 0 HTTP errors, so every captured row was confirmed.

**Latency and RPM are not a clean same-instrument comparison.** After-run `latency_ms` is raw HTTP around `fetch` (limiter wait not included). The 98.09 RPM / 148 s elapsed was caused by the first limiter implementation, which waited for each HTTP response before granting the next slot (serial). That bug was fixed in review after this rerun (unit-tested). A second 242-request live rerun was not spent. Product default remains 15 RPM for a free-tier hosted demo; pass `{ rpm }` to raise it on a known quota path.


### Limiter-fix live verify (same D1, 26 Nov 2026, 22:53:17–22:53:58 PT)

Same scenario as the first product-path D1: seed 20261126, 40 streams, 90 s virtual, 30% no-Nano, 242 cloud jobs (202 comments + 40 sheets), `rpm: 600`, `wrapRouterProvider` + `SaleSession` + `classifyComment`, header `x-goog-api-key`, direct Gemini API Node path (not Firebase). No app code was changed for this rerun. Raw JSON now holds both after-runs in `S3_PROTECTIONS_RERUN_20261126.json`.

| | D1 naive (no product protections) | D1 after, serial limiter | D1 after, limiter concurrency fix |
|---|---|---|---|
| When (PT) | 22:15:40–22:17:53 | 22:48:55–22:51:23 | 22:53:17–22:53:58 |
| HTTP requests / planned jobs | 242 / 242 | 242 / 242 | **243** / 242 |
| 429 / timeouts / other errors | 0 / 0 / 1 | 0 / 0 / 0 | 0 / 0 / **1** |
| p50 / p95 / p99 (ms) | 790.5 / 984.2 / 1276.8 | 613.6 / 720.0 / 791.0 | **590.7 / 693.2 / 787.4** |
| Latency max (ms) | 1395.1 | 902.6 | **10061.5** |
| Achieved RPM | 426.08 | 98.09 | **358.50** |
| Elapsed | 34,078 ms | 148,023 ms | **40,670 ms** |
| Expected gold orders | 111 | 111 | 111 |
| Captured as order | 123 | 123 (all confirmed) | **119** (all confirmed, 0 pending) |
| Dropped | **1** | **0** | **0** |
| Held / heuristic fallbacks | n/a / 0 | 0 / 0 | 0 / 0 |

The limiter fix holds: wall time fell from 148.0 s to 40.7 s, and achieved RPM rose from 98.09 to 358.50. That is no longer the serial-limiter regime.

358.50 RPM is still below the naive 426.08. This rerun's runner drains all 202 comments first (8 in flight + 100 ms spacing) and then sends the 40 order-sheet calls **one after another**. The naive D1 runner put comments and sheets in the same 8-wide pool. The gap is therefore partly a runner shape difference, not evidence that start-time spacing is still serializing HTTP. Latency here is raw `fetch` time (limiter wait not included), so p50/p95 are not a same-instrument match to naive D1.

The extra HTTP request (243 vs 242) and the 10,061.5 ms max, with `otherErrors=1` and `timeouts=0`, are consistent with one slow or failed attempt that was retried and/or a late `fetch` completing after the 8 s guard timeout (the guard race does not abort the underlying request; the runner's AbortController is 20 s). The exact HTTP status of that other error is **미확인** (not persisted). Classify still finished: **0 dropped orders**, 0 held, 0 pending, 40/40 order sheets ok, 0 heuristic fallbacks. No product-code change was made from this rerun.

Captured 119 vs 123 on the earlier after-run is model variance on `intent=order` (both remain above the 111 gold-label orders), not a drop.

### Still missing / leftover risk

- Firebase AI Logic + App Check overload was not re-tested on this quota key (rerun was direct API).
- `s3-bench.ts` now inherits `createFirebaseProvider`'s 15 RPM cap and short retries, on top of its own bench retry (60 s wait on 429). Bench-only; not the product UI.
- Held-comment list is visible but has no one-click retry button (seller can re-paste).
- `generatePreferOnDevice` failures do not trip the classify circuit breaker (intentional); the sheet error is shown and captured orders stay.
- A late `generateContent` after timeout is ignored by the app, but the underlying SDK request can still finish.
- On-device Nano accuracy/latency and a sustained vendor 429 ceiling remain **미확인**.
