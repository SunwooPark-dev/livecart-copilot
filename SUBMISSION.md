# LiveCart Copilot — Devpost submission

Status: refined for #BuildHybridAI judging ahead of the Sun 2026-11-29 23:59 PT feature freeze and the Mon 2026-11-30 08:00 PT internal submit. Sunwoo pastes this into https://devpost.com/software/livecart-copilot and submits it himself.

Hosted demo: https://livecart-copilot.vercel.app
Public repo (Apache-2.0): https://github.com/SunwooPark-dev/livecart-copilot

The hosted demo stays on Firebase project `livecart-copilot` (Spark plan, no Blaze) and `gemini-3.5-flash-lite`, with the app's 15 RPM client cap. No Gemini quota API key is in the app, the repo, or Vercel.

## Tagline
Gemini Nano decides on the device, cloud Gemini does the heavy lifting, and buyers' private info stays in the seller's browser.

## Inspiration
Solo sellers who run live-commerce streams handle a flood of chat while selling on camera. Orders hide in fast-scrolling comments and get missed. Many comments also include buyer names and phone numbers, which should stay on the seller's machine while the comment is sorted.

## What it does
Hybrid execution, in one seller panel:

- On-device inference. When Gemini Nano is available, each comment is classified in Chrome with `InferenceMode.ONLY_ON_DEVICE` into typed JSON: intent (order, question, spam, other), is_easy, contains_private_info, route, risk. The UI badges `inferenceSource` as ON_DEVICE or IN_CLOUD.
- Deterministic order capture. An orderish comment is written onto the order list as soon as it is accepted, before on-device or cloud classify returns.
- Cloud routing. If Nano is missing or `ONLY_ON_DEVICE` throws, private details are masked locally first. Only masked text is classified with Firebase AI Logic, model `gemini-3.5-flash-lite`, `systemInstruction` set to the router prompt, and a cloud `responseSchema`. The app is the final authority on privacy routing, including when the model suggests the cloud.
- After the stream, cloud Gemini builds the order sheet and a summary from aggregated, masked data.
- Graceful degradation under throttling and offline conditions, with zero dropped orders. The client spaces cloud calls at 15 RPM, retries throttling and transient errors with jitter, and opens a circuit breaker onto a local heuristic. A full queue defers further comments. If classify fails or the cloud is unreachable, the comment stays on the held list and the pending order row stays.

## How we built it
- Firebase AI Logic hybrid inference for Web. The router is constructed with `inCloudParams` and `onDeviceParams` together. Cloud classify uses `systemInstruction` (`ROUTER_SYSTEM_PROMPT`) plus `responseSchema` on `gemini-3.5-flash-lite`. On-device classify uses the same prompt as the system turn and `responseConstraint`.
- Router mode is `ONLY_ON_DEVICE`. Masked fallback classify is `ONLY_IN_CLOUD`. Post-stream generation uses `PREFER_ON_DEVICE`. The router is single-turn `generateContent`.
- Firebase App Check (reCAPTCHA Enterprise) protects cloud calls.
- TypeScript, Vite, Vitest.
- Operational safety for the hosted demo: Spark project `livecart-copilot`, no Blaze, a 15 RPM client cap, and no quota API key in the app, the repo, or Vercel.
- Built with help from AI coding tools: antigravity, codex, grok.
- Remote Config and Firestore are listed under What's next. They are not in this build.

## Built with
TypeScript, Vite, Firebase AI Logic, Gemini Nano, gemini-3.5-flash-lite, Firebase App Check, reCAPTCHA Enterprise, Vitest, plus AI coding tools antigravity, codex, and grok.

## Challenges we ran into
- The cloud `responseSchema` rejects `additionalProperties`, while the on-device constraint accepts it. The schema is split per path, and extra or missing keys are still rejected after parsing.
- `PREFER_ON_DEVICE` can send raw text to the cloud while the on-device model is still downloading. The router uses `ONLY_ON_DEVICE` and, on failure, a mask-first cloud path.
- Spark project `livecart-copilot` has no Blaze plan. The hosted demo keeps `gemini-3.5-flash-lite` and a 15 RPM client cap, and it ships with no quota API key in the app, the repo, or Vercel. When that cap, throttling, or an offline cloud blocks classify, deterministic capture, the queue, the local heuristic, and the held list keep every accepted order.

## Accomplishments that we're proud of
- A hybrid split with a real job for each side: on-device inference for private live chat, Firebase AI `gemini-3.5-flash-lite` cloud routing with `systemInstruction` for the heavy path, and deterministic order capture so a slow classify cannot drop an order.
- The app is the final authority on privacy routing, and that rule is testable.
- Graceful degradation at 15 RPM on Spark, including throttling and offline, with zero dropped orders: pending order rows and held comments stay on the seller's list.

## Benchmark (official comments-200)

These are the official comments-200 BEFORE and AFTER figures, plus the neon default-thinking side reference. On-device Gemini Nano accuracy is outside this benchmark. No other scores are claimed.

- Official AFTER comments-200: gemini-3.5-flash-lite 200/200 intent, other 20/20, PII leaks 0, schema 200, p50 623.1 ms, p95 733.3 ms, failed 0.
- Official AFTER: gemini-4-neon thinkingLevel=XHIGH serviceTier=priority 200/200, other 20/20, leaks 0, schema 200, p50 6000 ms, p95 96771.2 ms, failed 0, served_priority 200.
- Official AFTER: gemini-4-carbon thinkingLevel=HIGH serviceTier=priority 184/200, other 20/20, leaks 0, schema 184, p50 11356.3 ms, p95 189483.2 ms, failed 16 (all 270s fetch timeouts; completed 184/184 intent).
- Official BEFORE: flash-lite 182/200, other 5/20, leaks 0, schema 200, p50 612.9 ms, p95 730.1 ms, failed 0; neon XHIGH+priority 195/200, other 18/20, leaks 0, schema 200, p50 15303.9 ms, p95 119674.7 ms, failed 0; carbon HIGH+priority 196/200, other 19/20, leaks 0, schema 196, p50 17995.5 ms, p95 89198.5 ms, failed 4 (270s timeouts; completed 196/196).
- Neon default-thinking side reference: BEFORE 194/200, other 16/20, leaks 0, schema 200, p50 6507.2 ms, p95 16384.8 ms; AFTER 200/200, other 20/20, leaks 0, schema 200, p50 4622.4 ms, p95 13792 ms.
- Strong-model winner: gemini-4-neon XHIGH+priority (after tie 200/200 with flash-lite; before tie-break 195/200 vs 182/200). Hosted demo stays gemini-3.5-flash-lite for no-Blaze 15 RPM and AFTER p50 623.1 ms / p95 733.3 ms.

Product names in the test comments are synthetic. Private business metrics are omitted.

On 2026-11-27 the hosted Spark project `livecart-copilot` was probed via Firebase AI Logic with App Check: `gemini-3.5-flash-lite` returned HTTP 200, and `gemini-4-carbon` returned HTTP 429 `RESOURCE_EXHAUSTED` ("You exceeded your current quota, please check your plan and billing details") with Free Tier metric `generativelanguage.googleapis.com/generate_content_free_tier_requests`, limit 0, for model `gemini-4-carbon`. The demo therefore stays on `gemini-3.5-flash-lite`. The official Carbon AFTER first run of 184/200 was 16 fetch timeouts at about 270s (completed-row intent 184/184); timeout retries of those 16 rows later completed at intent 200/200 and other 20/20, with no classification errors. The quota key was not placed in the app, repo, or Vercel.
The same Spark probe was repeated for `gemini-4-neon` at 11:08 PT: `gemini-3.5-flash-lite` again returned HTTP 200, and `gemini-4-neon` (default, HIGH, XHIGH, and those levels plus `serviceTier=priority`) returned HTTP 429 `RESOURCE_EXHAUSTED` with Free Tier metric `generativelanguage.googleapis.com/generate_content_free_tier_requests`, limit 0, model `gemini-4-neon`. The hosted demo was not switched to Neon, and no Blaze plan was added.
The hosted demo now has a server-side `/api/classify` proxy. It tries `gemini-4-carbon` at `thinkingLevel=HIGH` and `serviceTier=priority` within a 25s budget, may try `gemini-4-neon` if time remains, and falls back to Firebase AI Logic `gemini-3.5-flash-lite` on proxy error, 401/403/429, timeout, or a missing key. The UI shows the model that answered. The quota key lives only in a Vercel production environment variable, never in the client bundle or repository. PII is still masked on the device before the request leaves the browser. A leading `2 ×` / `2x ` quantity marker is parsed as quantity, not left in the product name.



## What we learned
On-device models fit a typed decision layer. Keeping the app as the final authority on privacy routing makes that claim testable. On the official comments-200 benchmark, flash-lite `other` is 5/20 BEFORE and 20/20 AFTER, with intent 182/200 BEFORE and 200/200 AFTER, PII leaks 0, and failed 0. AFTER latency for that model is p50 623.1 ms and p95 733.3 ms. gemini-4-neon at thinkingLevel=XHIGH and serviceTier=priority also reached 200/200 AFTER (served_priority 200) and is the strong-model winner on the BEFORE tie-break, 195/200 vs flash-lite 182/200. The hosted demo still uses gemini-3.5-flash-lite because Spark has no Blaze plan, the client cap is 15 RPM, and that AFTER latency is p50 623.1 ms / p95 733.3 ms. Neon default-thinking is a side reference only: BEFORE 194/200, other 16/20, p50 6507.2 ms, p95 16384.8 ms; AFTER 200/200, other 20/20, p50 4622.4 ms, p95 13792 ms. Carbon HIGH+priority AFTER is 184/200 with failed 16, all 270s fetch timeouts, and completed 184/184 intent on the calls that returned.

## What's next
Remote Config thresholds per seller, more languages for live chat, and export of order sheets to common store tools. The hosted model stays `gemini-3.5-flash-lite` on Spark project `livecart-copilot` at 15 RPM, with no Blaze plan and no quota API key in the app.

## Built during the submission period
All application code in this repository was written during the contest period.

## Judging criteria
- Technological implementation: Firebase AI Logic hybrid inference runs at runtime (`getAI`, `getGenerativeModel`, `InferenceMode.ONLY_ON_DEVICE` / `ONLY_IN_CLOUD` / `PREFER_ON_DEVICE`) with cloud `systemInstruction` on `gemini-3.5-flash-lite`. App Check is wired. Deterministic order capture, the 15 RPM guard, retries, and the heuristic fallback are the operational path on Spark project `livecart-copilot` (no Blaze, no quota API key in the app, repo, or Vercel).
- Design: One seller panel covers start sale, comment classify, order list, reply drafts, hidden spam, and the end-of-sale order sheet. Throttling and offline show up as queued, held, or heuristic results on that same screen.
- Potential impact: Solo live-commerce sellers miss orders in fast chat and should keep buyer names and phone numbers on the device while comments are sorted. The demo is https://livecart-copilot.vercel.app. Claims stay inside the hybrid behavior above and the official comments-200 figures.
- Quality of the idea: Hybrid here means on-device inference, Firebase AI cloud routing with `systemInstruction`, and deterministic order capture so orders survive a slow, throttled, or offline cloud. Zero dropped orders is the degradation rule.

## Links
- Hosted demo: https://livecart-copilot.vercel.app — Firebase project `livecart-copilot`, Spark, no Blaze, `gemini-3.5-flash-lite`, 15 RPM client cap, no quota API key in the app, repo, or Vercel.
- Repo (GitHub, public, Apache-2.0): https://github.com/SunwooPark-dev/livecart-copilot
- Video (YouTube, public): TBD until the recording is published.

---

## Devpost paste block

Copy the sections above from Tagline through Links into the Devpost software page. Built-with tags: TypeScript, Vite, Firebase, Gemini, Gemini Nano, App Check, reCAPTCHA Enterprise, Vitest, antigravity, codex, grok.

Fill the three official links as:

- GitHub: https://github.com/SunwooPark-dev/livecart-copilot
- Hosted demo: https://livecart-copilot.vercel.app
- Video: paste the public YouTube URL when the recording is published.

---

## YouTube title and description (prep only)

Title:
LiveCart Copilot: on-device Gemini Nano for live-sale chat (#BuildHybridAI)

Description:
LiveCart Copilot is a Chrome seller console for solo live-commerce hosts. Gemini Nano classifies each comment on the device. Private buyer details stay in the browser. Orderish comments are captured before classify returns, so throttling, the 15 RPM Spark cap, and offline gaps do not drop orders. After the stream, cloud Gemini (`gemini-3.5-flash-lite` through Firebase AI Logic, with `systemInstruction` on the router) writes an order sheet from aggregated, masked totals. App Check protects cloud calls. The hosted demo is Spark project `livecart-copilot` with no Blaze plan and no quota API key.

Hackathon: #BuildHybridAI
Repository: https://github.com/SunwooPark-dev/livecart-copilot
Hosted demo: https://livecart-copilot.vercel.app
License: Apache-2.0

All names, phone numbers, and product examples are synthetic. On-device accuracy is outside the published benchmark. Cloud figures are the official comments-200 BEFORE and AFTER numbers in this submission, including the neon default-thinking side reference. English narration. Public visibility required by the official rules.
