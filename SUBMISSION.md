# LiveCart Copilot - Devpost Submission Text (DRAFT v3, 27 Nov 2026)

Status: v3 after the public-repo push. Paste into https://devpost.com/software/livecart-copilot (Sunwoo submits himself by 30 Nov 2026, 08:00 PT; official deadline 14:00 PT).
Rule: no number goes in unless measured and labeled with the path that produced it.

Public GitHub repo (verified public, unauthenticated curl HTTP 200, Apache-2.0): https://github.com/SunwooPark-dev/livecart-copilot
Hosted demo: **not deployed yet**. The Sprint 3 quota project must not be used (it is scheduled to go away around 30 Nov 2026). The demo must run on Sunwoo's own Firebase project on the Spark/free tier, with the app's default 15 RPM client cap. This box has no Firebase Hosting or Vercel project file, no CLI on PATH, and no authenticated hosting login, so a live URL could not be created in this pass.

## Tagline
Gemini Nano decides on the device, cloud Gemini does the heavy lifting, and buyers' private info never leaves the seller's browser.

## Inspiration
Solo sellers who run live-commerce streams handle a flood of chat while selling on camera. Orders hide in fast-scrolling comments and get missed. Many comments also include buyer names and phone numbers, which shouldn't be shipped to a server just to sort them.

## What it does
- Classifies every live comment in Chrome with Gemini Nano into typed JSON: intent (order, question, spam, other), is_easy, contains_private_info, route, risk.
- Easy orders, questions, and spam are handled on the device: order list, short reply drafts, spam hidden.
- Comments with private info stay on the device. The app enforces this even if the model suggests the cloud.
- After the stream, cloud Gemini (via Firebase AI Logic) builds the order sheet and a summary from aggregated, masked data.
- Every result shows an ON_DEVICE or IN_CLOUD badge from the SDK's inferenceSource.
- Without Nano (unsupported browser or model not downloaded), private details are masked locally by pattern checks first, and only masked text is classified in the cloud.
- If the cloud path is slow or saturated, comments are queued, orderish rows are captured immediately, and easy work can fall back to a local heuristic so orders are not dropped.

## How we built it
- Firebase AI Logic hybrid inference for Web: router runs with InferenceMode.ONLY_ON_DEVICE, generation with cloud Gemini (gemini-3.5-flash-lite).
- Same decision schema on both paths: onDeviceParams.promptOptions.responseConstraint on device, responseSchema in the cloud.
- Firebase App Check (reCAPTCHA Enterprise provider) protects the cloud calls.
- Single-turn generateContent for the router, because on-device chat and tool calling aren't supported yet.
- TypeScript + Vite, unit tests with Vitest.
- Client-side 15 RPM cap on cloud calls (configurable), timeouts, 429/5xx retry with jitter, and a circuit breaker to a local heuristic.
- Built with help from AI coding tools: antigravity, codex, grok.
- Remote Config and Firestore are not in this build; they are listed under What's next, not as implemented features.

## Built with
TypeScript, Vite, Firebase AI Logic, Gemini Nano, gemini-3.5-flash-lite, Firebase App Check, reCAPTCHA Enterprise, Vitest, plus AI coding tools antigravity, codex, and grok.

## Challenges we ran into
- The cloud responseSchema rejects additionalProperties, while the on-device constraint accepts it. We split the schema per path and still reject extra or missing keys after parsing.
- PREFER_ON_DEVICE silently falls back to the cloud while the model downloads, which would leak raw text. The router uses ONLY_ON_DEVICE and catches the exception into a mask-first cloud path.
- The Gemini Developer API free tier limited cloud classify to 15 requests per minute in our 24 Nov 2026 box test, which had to retry 21 comments after HTTP 429s. A 26 Nov rerun on the hackathon quota account completed all 200 comments in one pass with 0 HTTP 429s at about 53 comments/min. The hosted demo must stay on Sunwoo's own free-tier Firebase project and the 15 RPM client cap after that quota account expires.

## Accomplishments that we're proud of
- A hybrid split with a real reason: fast private decisions on device, heavy generation in the cloud.
- The app, not the model, is the final authority on privacy routing, and that rule is testable.
- Orders stay on the list even when cloud classify is delayed or fails.

## Measured (box, cloud-fallback path only — 26 Nov 2026 quota rerun)

These figures come from the production router on the box, with Nano unavailable: heuristic PII mask, then `gemini-3.5-flash-lite`. Dataset: 200 synthetic labeled comments, including 20 seller-side writing (`other`) and 30 PII. All 200 produced schema-valid JSON in one pass (0 HTTP 429s). Source: `docs/S3_LOAD_TEST_20261126.md`. A 24 Nov free-tier run through Firebase AI Logic is in `docs/S3_LOAD_TEST_20261124.md` and is not restated here.

The 26 Nov run called the Gemini Developer API directly with the hackathon quota account (header `x-goog-api-key`). It is the same model, schema, prompts, and app routing as 24 Nov, but not the same HTTP path, so latency is not a same-path comparison.

- Intent exact-match: 184/200 (92%), up from 181/200 (90.5%) on 24 Nov. By label: order 110/110, question 38/40, spam 30/30, seller-side writing (`other`) 6/20 (30%, up from 3/20).
- `contains_private_info`: 200/200. All 30 PII comments ended with `route=local`. 0 raw secrets appeared in the cloud prompt or masked text. The app overrode a model `route=cloud` suggestion on 21 of those 30 (22 on 24 Nov).
- Final route vs expected route: 188/200 (94%, was 189/200). `is_easy`: 188/200 (94%, was 187/200). `risk`: 159/200 (79.5%, was 157/200) — still not a strength. All five fields: 139/200 (69.5%, was 135/200).
- Cloud-fallback latency on this Node/Gemini-API path: p50 592.9 ms, p95 707.9 ms (n=200). The 24 Nov Chrome/Firebase path was p50 1143.2 ms, p95 1706.9 ms; do not treat the drop as a model-speed change.
- On-device Gemini Nano accuracy and p50 latency: **미확인 / not measured** (the box cannot run Nano). If they are measured on the recording PC before submit, add them here with the device and browser named. If not, leave this line as not measured and do not invent a number.

Scale test, same direct Gemini API Node path and model (26 Nov 2026): five sequential 200-comment runs plus a concurrency ramp, 1,600 requests, 0 HTTP 429s and 0 other HTTP errors. Intent exact-match mean 91.1% (min 90, max 92) across the five runs; schema-valid 1,000/1,000 on those runs. The ramp reached about 575 RPM under a 600 RPM client cap without hitting a vendor error ceiling. Details: `docs/S3_SCALE_TEST_20261126.md`. A realistic-traffic and short overload burst on the same path is in `docs/S3_REALISTIC_SIM_20261126.md` (burst RPM is not a Firebase or free-tier figure).

Do not add private business metrics. Product names in the test comments (including sesame oil) are synthetic.

## What we learned
On-device models are best used as a typed decision layer, not as a smaller chatbot. Keeping the app, not the model, as the final authority on privacy routing makes the privacy claim testable. Cloud-fallback classification is strong on short buyer chat and still weak on seller-side writing prompts (`other` 6/20 on 26 Nov, 3/20 on 24 Nov), so the prompt needs a clearer `other` / not-easy rule before we treat "92%" as general quality.

## What's next
A tighter router prompt for post-stream writing tasks, Remote Config thresholds per seller, more languages for live chat, and export of order sheets to common store tools.

## Built during the submission period
All application code in this repository was written during the contest period. The first git commit is 18 Nov 2026, 13:40:54 PT; the official submission period started 11 Nov 2026, 13:30 PT.

## Judging criteria
- Technological Implementation: Firebase AI Logic hybrid inference is actually called at runtime (`getAI`, `getGenerativeModel`, `InferenceMode.ONLY_ON_DEVICE` / `ONLY_IN_CLOUD` / `PREFER_ON_DEVICE`). App Check is wired. The UI shows `inferenceSource` as ON_DEVICE or IN_CLOUD.
- Design: One seller panel covers start sale → comment classify → order list / reply drafts / hidden spam → end sale and order sheet. The no-Nano path is the same screen, not a separate prototype.
- Potential Impact: The audience is solo live-commerce sellers who miss orders in fast chat and should not upload buyer names and phone numbers just to sort comments. Claims are limited to what the demo and the measured box run show.
- Quality of the Idea: Hybrid is used as an on-device decision layer plus cloud writing, not only as "fall back if Nano is missing." Privacy routing is enforced by the app.

## Links
- Hosted demo: **TBD** — not deployed from this box. Must use Sunwoo's own Firebase Spark/free-tier project and the app's 15 RPM client cap, not the Sprint 3 quota project.
- Repo (GitHub, public, Apache-2.0): https://github.com/SunwooPark-dev/livecart-copilot
- Video (YouTube, public, under 3:00): **TBD** after the 28 Nov recording of scenes 2–3 on Sunwoo's PC.

---

## Devpost paste block

Copy the sections above from Tagline through Links into the Devpost software page. Built-with tags to tick or type: TypeScript, Vite, Firebase, Gemini, Gemini Nano, App Check, reCAPTCHA Enterprise, Vitest, antigravity, codex, grok.

Fill the three official links as:
- GitHub: https://github.com/SunwooPark-dev/livecart-copilot
- Hosted demo: (paste the Firebase Hosting URL once Sunwoo deploys on his own Spark project)
- Video: (paste the public YouTube URL after the 28 Nov recording)

---

## YouTube title and description (prep only — Sunwoo uploads after 28 Nov)

Title:
LiveCart Copilot: on-device Gemini Nano for live-sale chat (#BuildHybridAI)

Description:
LiveCart Copilot is a Chrome seller console for solo live-commerce hosts. Gemini Nano classifies each comment on the device. Private buyer details stay in the browser. After the stream, cloud Gemini writes an order sheet from aggregated, masked totals, through Firebase AI Logic and App Check.

Hackathon: #BuildHybridAI
Repository: https://github.com/SunwooPark-dev/livecart-copilot
Hosted demo: TBD (Sunwoo's own Firebase free-tier project; not the Sprint 3 quota account)
License: Apache-2.0

All names, phone numbers, and product examples in this video are synthetic. On-device accuracy was not measured on the development box; this video does not claim an unmeasured on-device score. English narration, under 3:00. Public visibility required by the official rules.
