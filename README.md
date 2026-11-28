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
| Classify comment | Paste a buyer comment. It is classified into typed JSON (`intent`, `is_easy`, `contains_private_info`, `route`, `risk`) on device or in the cloud, and the result line names the path that answered | Show Card, bottom |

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
   /api/classify  (Vercel function, server-side key) -> gemini-4-carbon, then gemini-4-neon
          |  proxy error, 401/403/429, timeout, or no server key
          v
   Firebase AI Logic, InferenceMode.ONLY_IN_CLOUD, gemini-3.5-flash-lite (Spark plan, App Check) -> IN_CLOUD
          |  circuit breaker open / saturated
          v
   local heuristic classifier (nothing leaves the browser)
```

Design rules, all covered by unit tests:

- **The model's `route` is only a suggestion.** The app forces local handling when `contains_private_info` is true or `risk` is `high`, and for easy order / question / spam.
- **The router never uses `PREFER_ON_DEVICE`.** That mode can silently send a raw comment to the cloud while the on-device model downloads. The router uses `ONLY_ON_DEVICE`, catches the exception, masks, then calls the cloud with the masked text only. `tests/cloud-never-sees-raw.test.ts` asserts the cloud prompt never contains a raw secret.
- **No dropped orders.** An order-like comment is recorded as a pending line before classification returns. If classification fails the comment is held, not lost.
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
npm test            # vitest: 178 tests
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
3. On the Show Card, type a synthetic comment at the bottom and press **Classify comment**.
4. The line under the box names the path: `Classified via ON_DEVICE` when Chrome has Gemini Nano ready, or `On-device model is not available ... Classifying masked text in the cloud. Model: ...` when it does not.

To check Nano in your Chrome: DevTools console -> `await LanguageModel.availability()` should return `available`. Nano needs desktop Chrome with enough disk and GPU/CPU headroom; see [Chrome's Prompt API requirements](https://developer.chrome.com/docs/ai/prompt-api).

## Test evidence

| What | Result | Source |
|---|---|---|
| Spec acceptance IDs (FE 22, ST 20, TX 24, SE 12, UX 10) | 88 / 88 PASS | `docs/TRACEABILITY.md` |
| Unit and domain tests (`npm test`) | 178 / 178 pass, 17 files | run on 2026-11-28 08:30 PT |
| Hosted UI tests, 390px Chromium | 11 / 11 pass | `BASE_URL=... npx playwright test`, 2026-11-28 (one first-load timeout on the first attempt, then 11/11) |
| Cloud classify, 200 synthetic comments, flash-lite, earlier prompt | intent 184/200 (92%), PII routed local 30/30, 0 raw secrets in the cloud prompt | `docs/S3_LOAD_TEST_20261126.md` |
| Same set, later system prompt (tuned on this set, not held-out) | intent 200/200, route 200/200, `is_easy` 183/200 | `docs/bench/after-gemini-3.5-flash-lite.summary.json`, `docs/BENCHMARKS.md` |
| Gemini Nano on-device accuracy and latency | **not measured** | no on-device run has been recorded |

## Known limits

- **Synthetic data only.** Sample products, fee rule, and comments are fabricated. There is no marketplace integration, no payment, and no real order flow ("Sold" records a simulated sale).
- **Storage is a browser adapter.** Data lives in `localStorage` with an IndexedDB backup. There is no server database, no sign-in, and no multi-user mode in the UI. Owner, Operator, and Viewer roles are tested through an in-memory test adapter that refuses to run when `NODE_ENV=production`. Postgres and auth are next steps.
- **Comment results are shown as one status line**, not a full per-comment feed. The session data model (comment feed, pending orders, `inferenceSource`) and the post-stream order-sheet generator (`src/ai/generate.ts`) exist in code and tests, but the feed, order list, order sheet, and ON_DEVICE / IN_CLOUD badge are not rendered by the current screen.
- **Cloud primary path is outside Firebase AI Logic.** The hosted demo first tries a server proxy to Gemini 4 models using a temporary hackathon quota key that is expected to be deleted around 2026-11-30. After that, cloud classification goes through Firebase AI Logic with `gemini-3.5-flash-lite` on the Spark (free) plan inside the 15 requests-per-minute client cap. The proxy path timed out (HTTP 504 after about 25 s) on several hosted calls on 2026-11-28.
- **App Check can reject automated browsers.** On 2026-11-28 the App Check token exchange returned HTTP 403 in headless and `webdriver` Chrome on our test box, so the Firebase fallback was unavailable there. Real-browser behavior on a user's own Chrome is checked by hand before submission.
- **Nano is not on every device.** It was not available on our development box, so the ON_DEVICE path has not been measured here. Unsupported browsers use the masked cloud path.
- **Accuracy numbers are on a synthetic, self-labeled set.** `risk` was the weakest field in the earlier prompt run (159/200).

## Built during the contest

The first commit is 2026-11-18 13:40 PT; the submission period began 2026-11-11 13:30 PT. Built with AI coding assistants (Antigravity, Codex, Grok). Spec and decision records are in `docs/` (`SPEC_v1.1.1.md`, `ADR.md`, `G0_APPROVAL.md`).

## License

[Apache-2.0](./LICENSE)
