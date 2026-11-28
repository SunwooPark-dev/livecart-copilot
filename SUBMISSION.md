# LiveCart Copilot — Devpost submission text (FINAL DRAFT v4, 2026-11-28)

Product name: **LiveCart Copilot** (short: LiveCart). Platform to select on Devpost: **Web (Chrome)**.
Sunwoo submits this himself. Deadlines (PT): internal submit Mon 2026-11-30 08:00; official 2026-11-30 14:00 (`rules_20261116.txt` line 26–27).
Rule used: no number appears unless a file in this workspace measured it (source in the "Numbers and sources" table). Anything else is marked **unverified**.

---

## Project name
LiveCart Copilot

## Tagline (≤60 characters; this one is 57)
Break-even floors and private comment AI for live sellers

## Platform
Web (Chrome)

## Try it out (links)
- Hosted demo (free, no sign-in, synthetic data): https://livecart-copilot.vercel.app
- Code (public, Apache-2.0): https://github.com/SunwooPark-dev/livecart-copilot
- Demo video (YouTube, public): **TBD — paste after upload**

## Inspiration
Solo sellers who run live shows price lots in their heads and sell fast. A "sold!" at the wrong price can quietly lose money after fees, and a missing cost is easy to read as zero. At the same time, the live chat is full of buyers' names and phone numbers that should not be shipped to a server just to sort the comments. We wanted one small tool that protects the seller's margin before the show and keeps buyers' private details on the seller's device during it.

## What it does
**Before the show — Profit Check.** LiveCart takes a list of lots (cost, target price) and computes a break-even **floor price** for each one, with fees included. Each lot gets a status: Costs covered, At break-even, Below break-even, or Missing data. A missing cost is never treated as $0. One click sets a below-floor target to the safe floor. A plan can only be verified when every lot is calculable.

**During the show — Show Card.** A phone-first card per lot with the largest text saying **Do not sell below $X**. Sold, Skip, and Next are one tap. Selling strictly below the floor requires an explicit loss acknowledgement; selling exactly at the floor does not. Sales are simulated: no payment is taken.

**Comment classifier — hybrid AI.** A seller can paste a buyer comment and LiveCart classifies it into typed JSON (`intent`, `is_easy`, `contains_private_info`, `route`, `risk`):
- If Chrome has Gemini Nano ready, the comment is classified **on the device** through Firebase AI Logic (`InferenceMode.ONLY_ON_DEVICE`) and the raw text never leaves the browser.
- If Nano is missing, not downloaded, or errors, private details are **masked locally first**, and only the masked text is classified in the cloud.
- The app, not the model, is the final authority on privacy routing: a comment with private info is kept local even if the model suggests the cloud.
- The result line names the path that answered (ON_DEVICE, or the cloud model used).

## How we built it
- **Firebase AI Logic hybrid inference for the Web SDK (firebase 13.x).** `getAI` with the Gemini Developer API backend; `getGenerativeModel` with `ONLY_ON_DEVICE` for the router and `ONLY_IN_CLOUD` for the masked fallback. Structured output uses the same decision schema on both paths: `onDeviceParams.promptOptions.responseConstraint` on the device and `inCloudParams.generationConfig.responseSchema` in the cloud (`src/ai/firebaseProvider.ts`).
- **Firebase App Check** (reCAPTCHA Enterprise provider) is initialized before `getAI` (`src/config/firebase.ts`). A debug token is used only in development builds and is stripped from production builds.
- **We deliberately avoid `PREFER_ON_DEVICE` for the router**, because it can send a raw comment to the cloud while the on-device model is still downloading.
- **Cloud path.** The hosted demo first tries a small Vercel server function (`/api/classify`) that holds a server-side key and calls Gemini 4 models; if that fails or times out, the browser falls back to Firebase AI Logic with `gemini-3.5-flash-lite` on a Spark (free-plan) Firebase project. The proxy has an origin check, an input cap, and rate limits.
- **Profit engine.** Money is integer cents with BigInt arithmetic inside, rates in basis points, out-of-range input rejected (never clamped), and the break-even floor is rounded up and re-verified (profit at the floor is non-negative, one cent lower is negative).
- **Quality.** TypeScript + Vite; Vitest; Playwright at a 390 px phone viewport against the hosted app. A spec with 88 acceptance IDs maps to tests in `docs/TRACEABILITY.md`.
- **Reliability.** A client budget of 15 cloud requests per minute, timeouts, retry with jitter, a circuit breaker to a local heuristic, and pending-order capture so a failed classification cannot drop an order.
- **AI coding tools disclosed:** Antigravity, Codex, Grok.
- **Other Firebase products:** only App Check. Remote Config, Firestore, and Authentication are **not** in this build.

## Challenges we ran into
- **A privacy bug we caught in our own design.** `PREFER_ON_DEVICE` silently falls back to the cloud while Nano downloads. We switched the router to `ONLY_ON_DEVICE`, catch the exception, mask, and only then call the cloud. A test asserts the cloud prompt never contains a raw secret.
- **Two schema dialects.** The cloud `responseSchema` rejects `additionalProperties` while the on-device constraint accepts it. We split the schema per path and still reject extra or missing keys after parsing.
- **Free-tier limits.** On 24 Nov a 200-comment run on the free Gemini Developer API path hit HTTP 429 on 21 comments (15 requests per minute), which led to the client-side rate cap and retry logic.
- **Strong models are slow.** On the official 200-comment run, `gemini-4-carbon` (thinking HIGH, priority tier) had a median latency of 11.4 s and 16 of 200 requests hit our 270 s test timeout; `gemini-3.5-flash-lite` had a median of 0.62 s. That is why Carbon is only a first attempt on the hosted demo, with the fast model as the fallback.
- **Honest on-device status.** Our development machine cannot run Gemini Nano (GPU blocked), so the on-device path was tested with unit tests and a hybrid fallback, and on-device accuracy and latency are **not measured**.
- **App Check vs. automation.** On 28 Nov the App Check token exchange returned HTTP 403 in automated (headless / `webdriver`) Chrome on our test machine, so the Firebase fallback is unavailable in automation there. We state this instead of hiding it.

## Accomplishments that we're proud of
- A planner that makes the dangerous mistakes impossible by construction: unknown is never zero, a plan cannot be verified with unresolved lots, and a below-floor sale needs an explicit acknowledgement tied to the price and snapshot.
- 88 / 88 acceptance IDs pass, 178 / 178 unit and domain tests pass, and 11 / 11 phone-viewport UI tests pass against the hosted app.
- The privacy rule is testable: on a 200-comment synthetic set with 30 private-info comments, all 30 stayed local and no raw secret reached the cloud prompt.
- Intent classification on that set: 184 / 200 (92%) with our first prompt on `gemini-3.5-flash-lite`. A later, longer prompt scored 200 / 200, but it was written after reading the first run's misses on this same set, so we do **not** present it as a held-out score.

## What we learned
On-device models are best used as a typed decision layer, not a smaller chatbot. Keeping the app, not the model, as the final authority on routing turns the privacy claim into something a test can enforce. The first prompt was weak on seller-side writing (6 / 20 on the `other` label) and on `risk` (159 / 200), so a high intent number alone overstates quality.

## What's next
- Show every classified comment in a live feed with an ON_DEVICE / IN_CLOUD badge, a pending order list, and the post-stream order sheet (the data model and generator already exist in the code).
- Measure Gemini Nano accuracy and latency on real desktop Chrome hardware.
- Sign-in and multi-user workspaces (Owner, Operator, Viewer are already tested through a test adapter), and a Postgres storage adapter behind the existing storage interface.
- Remote Config thresholds per seller, more chat languages, and real fee rules reviewed and versioned per marketplace.

## Built with
TypeScript, Vite, Firebase AI Logic, Gemini Nano, Gemini (gemini-3.5-flash-lite, gemini-4-carbon, gemini-4-neon), Firebase App Check, reCAPTCHA Enterprise, Vercel, Vitest, Playwright, Antigravity, Codex, Grok.

---

## Required submission details (from the official rules)

**How Firebase AI Logic is used (runtime).** `src/config/firebase.ts` (`initializeApp`, `initializeAppCheck`, `getAI`) and `src/ai/firebaseProvider.ts` (`getGenerativeModel` with `ONLY_ON_DEVICE`, `ONLY_IN_CLOUD`, `PREFER_ON_DEVICE`; structured output on both paths). Called from `src/ai/router.ts` on every classified comment.

**Built during the submission period.** The first commit is 2026-11-18 13:40:54 PT; the period began 2026-11-11 13:30 PT. All application code in the repository was written during the period. The profit planner and Show Card (domain engine, storage adapter, UI) were added 2026-11-27, on top of the hybrid classifier first committed on 2026-11-18. Pre-existing code or work: none beyond open-source libraries (`firebase`, `@noble/hashes`, Vite, Vitest, Playwright).

**Testing instructions (judges).**
1. Open https://livecart-copilot.vercel.app in desktop Chrome. No account is needed; data is synthetic and stays in the browser.
2. Planner → **Review issues** → **Set to floor** on Boots → type `12` in the Tote cost box → **Verify plan**.
3. On the Show Card, set Sale price to `20` to see the loss acknowledgement appear; set it back to `59.00` and press **Sold** to record a simulated sale.
4. Type a synthetic comment in the box at the bottom, e.g. `I'll take 2 red hoodies please, size M`, and press **Classify comment**. The line under the box shows which path answered.
5. To see the on-device path, use desktop Chrome where `await LanguageModel.availability()` returns `available`; otherwise the same screen uses the masked cloud path.
No production keys, secrets, or personal data are in the repository, form, or video.

**Known limits.** Synthetic data and a synthetic fee rule (10% + $0.30, not any marketplace's real rule); simulated sales, no payments; browser storage (localStorage with an IndexedDB backup), no sign-in; Gemini Nano accuracy and latency not measured; comment results are shown as one status line rather than a full feed.

**Cloud model note.** The hosted demo's first cloud attempt uses a temporary hackathon quota key held only as a server-side environment variable. It is expected to be deleted around 2026-11-30; afterwards the demo uses the Firebase AI Logic `gemini-3.5-flash-lite` path on a free-plan project within a 15 requests-per-minute client cap.

---

## Numbers and sources

| Claim in the text | Value | Source file |
|---|---|---|
| Acceptance IDs passing | 88 / 88 | `app/docs/TRACEABILITY.md` (Totals) |
| Unit and domain tests | 178 / 178 (17 files) | re-run 2026-11-28 08:30 PT; `app/docs/TRACEABILITY.md` |
| Hosted phone-viewport UI tests | 11 / 11 | `BASE_URL=https://livecart-copilot.vercel.app npx playwright test`, 2026-11-28 (first attempt had one first-load timeout, then 11/11) |
| Intent 184/200 (92%), `other` 6/20, `risk` 159/200 | as stated | `S3_LOAD_TEST_20261126.md` |
| 30/30 PII comments stayed local, 0 raw secrets in cloud prompt | as stated | `S3_LOAD_TEST_20261126.md` |
| Later prompt: intent 200/200 | tuned on same set | `app/docs/bench/after-gemini-3.5-flash-lite.summary.json`, `app/docs/BENCHMARKS.md` |
| 21 comments hit HTTP 429 at 15 RPM on 24 Nov | 21 | `S3_LOAD_TEST_20261124.md` |
| Carbon median 11.4 s, 16/200 timeouts; flash-lite median 0.62 s | 11,356.3 ms; 16; 623.1 ms | `app/docs/bench/after-gemini-4-carbon-high-priority.summary.json`, `after-gemini-3.5-flash-lite.summary.json` |
| Dev machine cannot run Nano | `unavailable`, GPU blocked | `NANO_TEST_20261118.md` |
| App Check 403 in automated Chrome | 2026-11-28 probe on the box | this session; not saved as a file (**unverified in a repo file**) |
| Gemini Nano accuracy / latency | **not measured** | none |
| First commit date | 2026-11-18 13:40:54 PT | `git log` of the app repo |
