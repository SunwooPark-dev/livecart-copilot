# LiveCart Copilot S3 scale test (stability + throughput)

Measured: 26 Nov 2026, 22:01:07–22:13:18 PT (America/Los_Angeles)
Auth: hackathon quota key, `x-goog-api-key` header only (never printed or written to a tracked file).
Model: `gemini-3.5-flash-lite`.
Path: production `classifyComment` with `nanoAvailability=unavailable` (heuristic mask, then cloud classify).
**Latency label:** wall time around `classifyComment` on the **direct Gemini Developer API Node path**, not the in-app Firebase AI Logic / App Check path.

Client safety cap: 600 RPM (100 ms minimum spacing between request starts). A+B stayed under ~2,000 HTTP requests.

## A. Stability — same 200-case set × 5 = 1,000 requests

Sequential passes, same fixtures as `S3_LOAD_TEST_20261126.md`. 429 retries were enabled but never needed.

| Run | Intent | other (20) | PII leaks | Schema-valid | p50 / p95 / p99 (ms) | Failed | 429 |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 180/200 (90%) | 4/20 (20%) | 0 | 200/200 | 599.4 / 729.1 / 795.6 | 0 | 0 |
| 2 | 184/200 (92%) | 6/20 (30%) | 0 | 200/200 | 586.0 / 707.1 / 796.1 | 0 | 0 |
| 3 | 183/200 (91.5%) | 5/20 (25%) | 0 | 200/200 | 577.8 / 729.9 / 1068.2 | 0 | 0 |
| 4 | 181/200 (90.5%) | 4/20 (20%) | 0 | 200/200 | 575.1 / 687.2 / 764.8 | 0 | 0 |
| 5 | 183/200 (91.5%) | 5/20 (25%) | 0 | 200/200 | 580.2 / 725.0 / 832.5 | 0 | 0 |
| **Aggregate** | **mean 91.1% (min 90, max 92)** | **mean 24% (min 20, max 30)** | **0 / 1,000** | **1,000 / 1,000** | **mean of runs 583.7 / 715.7 / 851.4** | **0** | **0** |

All 30 PII comments were `route=local` in every run. On-device accuracy/p50: **미확인**. Billing-console spend: **미확인**.

### Per-case intent flip rate

11 of 200 cases (5.5%) changed predicted `intent` across the five runs. Most flips are the weak `other` (seller-side writing) class, plus two question-like comments. Easy orders and spam were stable.

Flip ids and the five-run intent sequences: 98 (order/question), 118 (order/question), 182, 184, 186, 188, 191, 194, 196, 198, 199 (mostly `other` ↔ `order`/`question`). Full sequences are in `S3_SCALE_TEST_20261126.json`.

The 26 Nov single-pass headline of 184/200 (92%) sits at the top of this range, not below it. Do not treat a one-run 92% as a fixed property of the model; the five-run mean is 91.1%.

## B. Throughput ceiling — concurrency ramp, ~100 requests/step, no inter-request delay beyond the 600 RPM cap

Stop rules: first step with error/429 rate > 5%, or latency p95 > 5 s. Do not exceed ~600 RPM (client cap).

| Concurrency | HTTP | Achieved RPM | p50 / p95 / p99 (ms) | 429 | Other errors | Error+429 % | Self-capped? |
|---:|---:|---:|---:|---:|---:|---:|---|
| 1 | 100 | 98.88 | 589.2 / 709.7 / 997.0 | 0 | 0 | 0% | no |
| 2 | 100 | 201.91 | 585.8 / 687.3 / 826.2 | 0 | 0 | 0% | no |
| 4 | 100 | 382.29 | 608.1 / 737.7 / 850.1 | 0 | 0 | 0% | no |
| 8 | 100 | 568.72 | 797.2 / 949.6 / 1242.7 | 0 | 0 | 0% | yes (~600 cap) |
| 16 | 100 | 570.61 | 1574.7 / 1774.5 / 2136.8 | 0 | 0 | 0% | yes (~600 cap) |
| 32 | 100 | 574.05 | 3173.7 / 3368.1 / 3592.5 | 0 | 0 | 0% | yes (~600 cap) |

No step hit >5% errors or p95 > 5 s, so the ramp was not stopped early. p50/p95 rose at concurrency 16 and 32 because workers queued behind the 600 RPM client cap, not because the API returned errors.

**RPM ceiling found:** API error/429 ceiling **not reached up to ~575 RPM**, with a **client cap of 600 RPM**. Steps at concurrency ≥ 8 were self-capped. The true vendor cap above 600 RPM is **미확인** in this section. A later overload burst (D3 in `S3_REALISTIC_SIM_20261126.md`) sent 300 uncapped requests in 4.811 s — achieved **3,741.43 RPM as a short burst, not a sustained-minute rate** — with 0 HTTP 429s and 0 timeouts on this same direct API path. A sustained vendor ceiling is still **미확인**.

## Totals

- Planned A+B: 1,000 + 600 = 1,600 HTTP classify requests.
- The runner's `total_http` counter only tracked part A (1,000). Part B used a per-step counter. Correct total sent in A+B: **1,600**. 429: 0. Other HTTP errors: 0. Auth failures: 0.
- Key was not revoked.
- Raw JSON: `S3_SCALE_TEST_20261126.json`. Runner (outside the app git repo): `quota-run/s3-scale-test.mts`.
