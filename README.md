# LiveCart Copilot

**A profit guard and hybrid-AI copilot for solo live-commerce sellers.** Before a live show, LiveCart computes a *break-even floor price* for every lot and blocks the plan until every lot is either costs-covered or explicitly flagged. During the show, each buyer comment is classified by **Gemini Nano on the device** when Chrome has it, and by **cloud Gemini** when it does not. Private details (names, phone numbers) are masked before any cloud call, and the app, not the model, is the final authority on what may leave the browser.

Built for [#BuildHybridAI](https://firebasehybridaihackathon.devpost.com) (platform: **Web / Chrome**). Apache-2.0.

- Hosted demo: https://livecart-copilot.vercel.app (no sign-in, free, synthetic sample data)
- Repository: https://github.com/SunwooPark-dev/livecart-copilot
- Evidence: [`docs/TRACEABILITY.md`](docs/TRACEABILITY.md) (88 acceptance IDs), [`docs/BENCHMARKS.md`](docs/BENCHMARKS.md), [`docs/`](docs/) S3 reports

> This is a simulated seller console. No real marketplace, no real payments, no real buyers. All names, phone numbers, prices, and the fee rule are synthetic.

## What it does

| Area | What you can do | Where |
|---|---|---|
| Show Planner | 10 sample lots with cost, target price, break-even floor, profit, and a status chip (Costs covered, At break-even, Below break-even, Missing data) | `#/planner` |
| Profit Check | Fix blockers: one click sets a below-floor target to the safe floor; a missing cost is never treated as $0 | `#/profit-check` |
| Verify plan | A plan can only be verified when every included lot is calculable and eligible; any later edit makes it STALE | `#/planner` |
| Show Card | Phone-first card per lot, largest text is **Do not sell below $X**; Sold / Skip / Next; selling strictly below the floor needs an explicit loss acknowledgement | `#/show-card` |
| Hybrid AI live comments | A live comment feed beside the Show Card (right column at desktop width, below the card on a phone). Each comment gets an **ON_DEVICE / IN_CLOUD / LOCAL_RULES** badge, the model name, the latency measured in the browser, the route that answered, a **PII masked** chip when masking changed the text, and the decision JSON (`intent`, `is_easy`, `contains_private_info`, `route`, `risk`). Also on the panel: an order list (pending → confirmed, `2 × Jacket`), counters for orders, questions, spam, other and review, a **Held · needs review** list, **End sale · order sheet**, **Download on-device model** (calls `initializeDeviceModel` after your click), **Simulate Nano unavailable**, and **Replay sample comments** | Show Card, Overview |

## Hybrid architecture

```
buyer comment
   |
   v
 router (src/ai/router.ts)
   |-- Nano available? ----yes--> Firebase AI Logic, InferenceMode.ONLY_ON_DEVICE   -> ON_DEVICE
   |                              (raw text never leaves the browser)
   '-- no / not downloaded / error
          |
          v
   heuristic PII mask (src/ai/masker.ts)       -> only the MASKED text continues
          |
          v
   1. /api/classify tier=primary -> gemini-4-carbon   server stops at 7 s, browser aborts at 8 s
   2. /api/classify tier=lite    -> gemini-3.5-flash-lite  server 8 s, browser 9 s     -> IN_CLOUD
          |  error, 4xx/5xx, timeout, or no server key (a failed tier is skipped for 60 s)
          v
   3. Firebase AI Logic, InferenceMode.ONLY_IN_CLOUD, gemini-3.5-flash-lite (App Check), 9 s cap -> IN_CLOUD
          |  App Check rejected / timeout / breaker open
          v
   4. local rules in the browser, labeled LOCAL_RULES "no AI model" (nothing leaves the browser)

 Each step logs `[LiveCart route] <route> ...` to the console; the server logs route, tier, status and ms (never the prompt).
```

Design rules, all covered by unit tests:

- **The model's `route` is only a suggestion.** The app forces local handling when `contains_private_info` is true or `risk` is `high`, and for easy order / question / spam.
- **The router never uses `PREFER_ON_DEVICE`.** That mode can silently send a raw comment to the cloud while the on-device model downloads. The router uses `ONLY_ON_DEVICE`, catches the exception, masks, then calls the cloud with the masked text only. `tests/cloud-never-sees-raw.test.ts` asserts the cloud prompt never contains a raw secret.
- **No dropped orders.** An order-like comment is recorded as a pending line before classification returns. Cloud failures end in labeled local rules, so a comment always gets a result. A comment is held for review only if the session itself throws, or marked needs-review when model JSON cannot be parsed.
- **No 25 s hangs.** Every proxy request stops far below the 30 s Vercel limit (Carbon 7 s, flash-lite 8 s on the server; 8 s / 9 s in the browser). Hosted, 20 calls, 2026-11-29: p50 889 ms, p95 9.0 s end-to-end; flash-lite requests p50 869 ms, p95 1.19 s (`docs/bench/HOSTED_CLASSIFY_20261129.md`).
- **Client cloud budget:** 15 requests per minute by default, timeouts, 429/5xx retry with jitter, circuit breaker (`src/ai/cloudGuard.ts`).
- **Server proxy guardrails:** origin check, 2,000-character input cap, 15 requests per minute per IP, 800 per UTC day globally (`api/lib/proxyCore.ts`). The server key lives only in a Vercel sensitive environment variable. It is not in this repository or the client bundle.

### Firebase AI Logic call sites (runtime, not just named)

| File | What it does |
|---|---|
| `src/config/firebase.ts` | `initializeApp`, `initializeAppCheck` with `ReCaptchaEnterpriseProvider` (when `VITE_ENABLE_APP_CHECK=true`; dev debug token only under `import.meta.env.DEV`), then `getAI(app, { backend: new GoogleAIBackend() })` |
| `src/ai/firebaseProvider.ts` | `getGenerativeModel` with `InferenceMode.ONLY_ON_DEVICE` (router), `ONLY_IN_CLOUD` (masked classify), `PREFER_ON_DEVICE` (order-sheet helper). Structured output via `onDeviceParams.promptOptions.responseConstraint` and `inCloudParams.generationConfig.responseSchema`. `inferenceSource` is surfaced to the UI |
| `src/ai/router.ts`, `src/ai/proxyCloud.ts` | Routing, masking, proxy-first cloud call with Firebase AI Logic fallback |
| `src/ai/saleSession.ts`, `src/ai/cloudGuard.ts` | Queue, pending-order capture, rate cap, retries, circuit breaker |

Other Firebase products: **App Check** only. Remote Config, Firestore, and Authentication are not used in this build.

References: [hybrid web get-started](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started), [configuration options](https://firebase.google.com/docs/ai-logic/hybrid/web/configuration-options), [structured output](https://firebase.google.com/docs/ai-logic/hybrid/web/generate-structured-output).

## Profit engine

Money is integer cents with BigInt arithmetic internally. Rates are 0 to 9,999 basis points and every amount is 0 to 10,000,000 cents; out-of-range input is rejected, never clamped. `null` is never `0`.

- `fee = ceilDiv(price * bps, 10000) + fixed`
- `floor (BEP) = ceilDiv((cost + other + fixed) * 10000, 10000 - bps)`, then re-verified: profit at the floor is >= 0 and profit one cent lower is < 0
- Exactly zero profit is `AT_BREAK_EVEN` (eligible), distinct from `PROFITABLE`
- Worked example from the tests, synthetic fee rule 10% + $0.30: Jacket cost $28.50, target $59.00, fees $6.20, floor $32.00, profit $24.30; Boots cost $52.80, target $55.00, floor $59.00, profit -$3.60

The synthetic fee rule is **not** any marketplace's real fee schedule.

## Run it

Requires Node 20+ and npm.

```bash
npm install
npm test            # vitest
npm run build       # tsc --noEmit + vite build
npm run dev         # http://localhost:5173
```

With no `.env.local`, the app runs a clearly labeled in-browser demo classifier, so every screen works with no network. To use Firebase AI Logic, copy `.env.example` to `.env.local` and fill in your own Firebase web config and App Check site key. Do not commit it, and never ship a debug token in a production build.

UI tests (390px mobile viewport, Chromium):

```bash
npx playwright install chromium
npm run build && CI=1 npx playwright test                       # against a local preview
BASE_URL=https://livecart-copilot.vercel.app npx playwright test # against the hosted app
```

### Try the hybrid path in Chrome

1. Open the hosted demo in desktop Chrome.
2. Planner -> **Review issues** -> **Set to floor** on Boots -> enter a cost of `12` for Tote -> **Verify plan**.
3. On the Show Card, use the **Live comments** panel: press **Replay sample comments** or type a synthetic comment and press **Classify**.
4. Each feed row shows a badge with the model and latency: **ON_DEVICE · Gemini Nano** when Chrome has Nano ready, otherwise **IN_CLOUD · gemini-3.5-flash-lite** (or `gemini-4-carbon` when it answers within 7 s), with a **PII masked** chip on the phone-number comment. If your Chrome reports Nano as downloadable, press **Download on-device model** first. **Simulate Nano unavailable** forces the masked cloud path for comparison.

To check Nano in your Chrome: DevTools console -> `await LanguageModel.availability()` should return `available`. Nano needs desktop Chrome with enough disk and GPU/CPU headroom; see [Chrome's Prompt API requirements](https://developer.chrome.com/docs/ai/prompt-api).

## Test evidence

| What | Result | Source |
|---|---|---|
| Spec acceptance IDs (FE 22, ST 20, TX 24, SE 12, UX 10) | 88 / 88 PASS | `docs/TRACEABILITY.md` |
| Unit and domain tests (`npm test`) | 215 / 215 pass, 19 files | run on 2026-11-29 02:31:36 PT |
| Hosted UI tests, 390px + 1280px Chromium | 13 / 13 pass | `BASE_URL=https://livecart-copilot.vercel.app npx playwright test`, 2026-11-29 02:31:37–02:32:07 PT on production `05353ec` (TEST-UX-001..010, below-BEP companion, HYBRID-FEED-390, HYBRID-FEED-1280) |
| Cloud classify, 200 synthetic comments, flash-lite, earlier prompt | intent 184/200 (92%), PII routed local 30/30, 0 raw secrets in the cloud prompt | `docs/S3_LOAD_TEST_20261126.md` |
| Same set, later system prompt (tuned on this set, not held-out) | intent 200/200, route 200/200, `is_easy` 183/200 | `docs/bench/after-gemini-3.5-flash-lite.summary.json`, `docs/BENCHMARKS.md` |
| Gemini Nano on-device accuracy and latency | **not measured** | no on-device run has been recorded |

## Known limits

- **Synthetic data only.** Sample products, fee rule, and comments are fabricated. There is no marketplace integration, no payment, and no real order flow ("Sold" records a simulated sale).
- **Storage is a browser adapter.** Data lives in `localStorage` with an IndexedDB backup. There is no server database, no sign-in, and no multi-user mode in the UI. Owner, Operator, and Viewer roles are tested through an in-memory test adapter that refuses to run when `NODE_ENV=production`. Postgres and auth are next steps.
- **Cloud primary path is outside Firebase AI Logic.** The hosted demo first tries a server proxy to Gemini 4 models using a temporary hackathon quota key that is expected to be deleted around 2026-11-30. After that, cloud classification goes through Firebase AI Logic with `gemini-3.5-flash-lite` on the Spark (free) plan inside the 15 requests-per-minute client cap. Before 2026-11-29 the proxy timed out (HTTP 504 after about 25 s). Carbon is still slow (26.5 s in a direct probe) and usually loses its 7 s window, so flash-lite answers most cloud calls.
- **App Check rejects automated browsers.** On 2026-11-29 the App Check exchange returned 403 in headless Chromium and headless Chrome (`webdriver=true`), and 200 in headed Chrome without the automation flag, where Firebase AI Logic answered IN_CLOUD in 2.8 s (`docs/appcheck/APP_CHECK_FINDING_20261129.md`). When App Check rejects a browser, the comment is classified by local rules and labeled LOCAL_RULES; it is not held. Not yet checked on a user's own PC.
- **Nano is not on every device.** It was not available on our development box, so the ON_DEVICE path has not been measured here. Unsupported browsers use the masked cloud path.
- **Accuracy numbers are on a synthetic, self-labeled set.** `risk` was the weakest field in the earlier prompt run (159/200).

## Built during the contest

The first commit is 2026-11-18 13:40 PT; the submission period began 2026-11-11 13:30 PT. Built with AI coding assistants (Antigravity, Codex, Grok). Spec and decision records are in `docs/` (`SPEC_v1.1.1.md`, `ADR.md`, `G0_APPROVAL.md`).

## License

[Apache-2.0](./LICENSE)
