# LiveCart Copilot

A web copilot for a solo live-commerce seller. Gemini Nano, reached through Firebase AI Logic, classifies each live comment on the device. Easy work and private details stay local. After the stream, an order sheet is written by a cloud Gemini model from aggregated, already-masked totals.

Built for the [#BuildHybridAI](https://firebasehybridaihackathon.devpost.com) hackathon. This is a simulated seller console, not a real marketplace, and it does not use third-party platform logos.

License: [Apache-2.0](./LICENSE). Public repository: https://github.com/SunwooPark-dev/livecart-copilot

## Why hybrid

Per-comment classification has to be cheap, fast, and private. On-device Nano handles that. Long writing (the post-stream order sheet) is a better fit for a cloud model, and it only sees totals that have already been masked.

The model's `route` field is a suggestion. The app always overrides `route=cloud` when `contains_private_info` is true or `risk` is `high`. If Nano is missing, a heuristic masker runs first and only the masked text may go to the cloud classifier. The router itself never uses `PREFER_ON_DEVICE`, because that mode can send a raw comment to the cloud while the on-device model is downloading.

## Hybrid Architecture & Reliability

Per-comment classification runs on device with Gemini Nano (`InferenceMode.ONLY_ON_DEVICE`) when the Prompt API is available. The cloud model is Firebase AI Logic `gemini-3.5-flash-lite` on Firebase project `livecart-copilot`, Spark plan without Blaze. The hosted demo stays on that model. The client keeps cloud calls inside a 15 RPM budget.

Routing is the `ROUTER_SYSTEM_PROMPT` text, sent as `systemInstruction` on the cloud model and as the on-device system prompt. The model returns `intent`, `is_easy`, `contains_private_info`, `route`, and `risk`. `route` is a suggestion. The app forces local handling when `contains_private_info` is true or `risk` is `high`, and for easy order, question, and spam. Hard comments with no private info may go to the cloud. If on-device JSON cannot be parsed, the comment is held locally and the raw text is not sent to the cloud. The per-comment router does not use `PREFER_ON_DEVICE`. The post-stream order sheet is a separate `gemini-3.5-flash-lite` call on aggregated, already-masked totals.

Graceful degradation:

- Nano missing, not downloaded yet, simulated off, or an on-device exception: a heuristic mask runs first, then `ONLY_IN_CLOUD` classifies only the masked text.
- Cloud pressure: the client guard spaces calls to 15 RPM, applies timeouts, retries 429 and 5xx with jitter, and opens a circuit breaker. While the breaker is open, a local heuristic classifies the comment and the cloud classifier is not called.
- Sale intake records an order-like comment as a pending order line before classification returns. If the in-flight cap and the waiting queue are full, the comment is deferred until a slot opens. If classification throws, the comment is listed as held and the pending order stays on the sheet.

Zero dropped orders: every accepted comment is classified, deferred until a slot opens, or held with its pending order still on the sheet.

## SDK call sites

These are the runtime Firebase AI Logic imports and calls, following the official web hybrid guides and the `firebase/quickstart-js` AI sample structure.

| File | What it does |
|---|---|
| `src/config/firebase.ts` | `initializeApp`, optional `initializeAppCheck` + `ReCaptchaEnterpriseProvider` when `VITE_ENABLE_APP_CHECK=true` (dev debug token set only under `import.meta.env.DEV`, then App Check, then `getAI`). `getAI(..., { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens })`. |
| `src/ai/firebaseProvider.ts` | `getGenerativeModel` with `InferenceMode.ONLY_ON_DEVICE` (router), `ONLY_IN_CLOUD` (masked fallback classify), and `PREFER_ON_DEVICE` (order sheet). Structured output uses `inCloudParams.generationConfig.responseSchema` and `onDeviceParams.promptOptions.responseConstraint`. `initializeDeviceModel()` runs after a user gesture. |
| `src/ai/router.ts` | Catches the `ONLY_ON_DEVICE` exception, masks, then classifies. |
| `src/ai/generate.ts` | Builds the aggregated prompt and refuses to call the model if a raw secret is present. |
| `src/main.ts` | English UI, `inferenceSource` badge, Nano-unavailable demo toggle. |
| `src/ai/cloudGuard.ts`, `src/ai/saleSession.ts` | Client 15 RPM cap on cloud calls (configurable), timeouts, 429/5xx retry with jitter, circuit breaker to a local heuristic, and pending-order capture so a failed classify cannot drop an order. |

Default cloud model: `gemini-3.5-flash-lite` (JS SDK v13+). Requires `firebase` v13+ and, for on-device inference, Chrome desktop 139+ with the Prompt API available.

Official references:

- https://firebase.google.com/docs/ai-logic/hybrid/web/get-started
- https://firebase.google.com/docs/ai-logic/hybrid/web/configuration-options
- https://firebase.google.com/docs/ai-logic/hybrid/web/generate-structured-output
- https://github.com/firebase/quickstart-js/tree/master/ai/ai-react-app

## Setup

```bash
cp .env.example .env.local
# Fill in the Firebase web config after the project exists in the console.
npm install
npm test
npm run dev
```

Leave `.env.local` uncommitted. This repo only ships `.env.example` with empty placeholders.

App Check is required by the hackathon rules. When `VITE_ENABLE_APP_CHECK=true`, the app initializes `ReCaptchaEnterpriseProvider` before `getAI`, with a debug token applied only in dev. Do not commit `.env.local` or ship the debug token in a production build. Do not add localhost to allowed reCAPTCHA domains.

## Tests and data

```bash
npm test
npm run build
```

`data/comments-200.json` holds 200 synthetic, labeled comments for the S3 accuracy run. Names, phones, emails, and streets are fictional (`555` exchange, `example.com`, `Example St`). No real people's data, and no copyrighted text.

Box S3 results (cloud-fallback path only, 24 Nov 2026) are in `docs/S3_LOAD_TEST_20261124.md` (26 Nov quota-path rerun: `docs/S3_LOAD_TEST_20261126.md`; scale and realistic-traffic: `docs/S3_SCALE_TEST_20261126.md`, `docs/S3_REALISTIC_SIM_20261126.md`). Re-run:

```bash
node scripts/s3-load-test.mjs --delay-ms 5000 --out ./S3_LOAD_TEST_RERUN
# On a machine with Gemini Nano downloaded:
node scripts/s3-load-test.mjs --nano available --delay-ms 5000 --out ./S3_LOAD_TEST_ONDEVICE
```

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



## Status

With Firebase web config and App Check present in `.env.local`, the UI uses the Firebase AI Logic provider. If config is missing, it falls back to a clearly labeled in-browser demo provider so the four demo scenes can be walked through without any network model calls.

## For judges

This is a simulated seller console in the browser, not a live marketplace. Chrome desktop is the intended platform.

1. Run `npm run dev` after filling `.env.local` from `.env.example`. A hosted demo URL is not live yet; when it is, it will be on the Devpost submission and must use the project owner's Firebase free-tier app (15 RPM client cap), not a temporary quota account.
2. If your browser has Gemini Nano, click **Start live sale**, then **Download on-device model**, then replay or type comments. You should see an `ON_DEVICE` badge on easy classifications.
3. If Nano is missing, the same screen still works: private details are masked locally and only the masked text is classified in the cloud, with an `IN_CLOUD` badge. You can also tick **Simulate Nano unavailable**.
4. Click **End sale and write order sheet** to see the cloud-written summary from aggregated, masked totals.

Do not add production secrets, debug tokens, or real buyer data when testing.

## Hosted cloud classify proxy (2026-11-27)

The hosted demo still classifies on Firebase project `livecart-copilot` with `gemini-3.5-flash-lite` as the automatic fallback. A Vercel serverless function at `/api/classify` can call `gemini-4-carbon` first (`thinkingLevel=HIGH`, `serviceTier=priority`, 25s budget). If Carbon fails quickly and at least 8s remain, the function tries `gemini-4-neon` (`thinkingLevel=XHIGH`, `serviceTier=priority`). On proxy error, HTTP 401/403/429, timeout, or a missing server key, the browser falls back to the existing Firebase AI Logic flash-lite path. The UI shows the model that actually answered.

The Sprint 3 quota key is stored only as a Vercel production sensitive environment variable. It is not in the client bundle, the git repository, responses, or logs. The client still masks PII before any cloud call and sends only the masked prompt. The function checks origin, caps input length, and applies a per-IP rate limit plus a global daily cap.

Spark probes on `livecart-copilot` (no quota key) remain unchanged: `gemini-4-carbon` and `gemini-4-neon` returned HTTP 429 with Free Tier limit 0; `gemini-3.5-flash-lite` returned HTTP 200. After the key expires around 11/30 the fallback keeps the demo working.

### Order line quantity

A leading `2 ×` or `2x ` count marker is stripped from the product name and used as the quantity, so `2 × red hoodies please, size M` is captured as quantity 2 and product `red hoodies please, size M`, not `1 × × red hoodies please, size M`.

### Profit engine (Phase 1)

Lot profit uses the UX Spec v1.0 formula: `profit = price - cost - other costs - fees`, `fees = price * percent + fixed`, and break-even rounded up to the cent and re-verified so estimated profit is not negative. Unit tests use the synthetic fee rule `10% + $0.30` (not a platform policy) and the hand-verified examples: Jacket cost $28.50, target $59.00, fees $6.20, BEP $32.00, profit $24.30; Boots cost $52.80, target $55.00, fees $5.80, BEP $59.00, profit -$3.60. A missing cost is never Ready; a confirmed $0 cost is allowed. A consistency invariant test checks that status always matches the math, including the case of a target above the floor (the mockup's Boots $79 vs $73.90 false positive).

