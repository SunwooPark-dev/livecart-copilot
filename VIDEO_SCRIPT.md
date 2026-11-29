# LiveCart Copilot — Demo video script (v4, 2026-11-29, matches the live app at https://livecart-copilot.vercel.app)

Hard limits (`rules_20261116.txt` lines 96–100): ≤ 3:00 (only the first 3:00 may be judged), public on YouTube, English or English subtitles, footage must show the project working on its platform (Web / Chrome). Rules also forbid third-party logos or trademarks on screen (line 110) and personal data (line 111). Judges may score from video + text alone, so the app is on screen from the first frame.
Target runtime **~2:55**. Narration English, ~120 s of speech at about 2.4 words/s (narration word counts below).

## What changed since v3
The Show Card now has a **Live comments** panel (right column at 1280×720, stacked under the card at 390px). Each comment gets an **ON_DEVICE / IN_CLOUD / LOCAL_RULES** badge, the model name, latency, a **PII masked** chip when private details were stripped, an order list with clean names (`2 × Red Hoodie (M)`, `2 × Mug · contact masked`), held / needs-review rows, and **End sale · order sheet**. The panel header line reads `Gemini Nano ready → ON_DEVICE`, `Nano downloadable → cloud until downloaded`, or `Nano unavailable here → mask, then cloud`. Buttons: **Download on-device model**, **Replay sample comments**, **End sale · order sheet**, the **Simulate Nano unavailable** checkbox, and **Classify**. The classify button is labeled **Classify** (not "Classify comment"). The one-line status under the box is gone. Do not narrate the old one-line copy. Box scenes 1–3 and 6 must be re-recorded against this UI (the 2026-11-28 08:43 PT take is stale).

## Recording split
- **BOX (re-recorded 2026-11-29 against production `05353ec`; see `video/BOX_TAKE_20261129.md`):** scenes 1, 2, 3, 6 — hosted app, desktop 1280×720, synthetic data, cursor dot visible. Recorder: `video/record-box-scenes.mjs`. Output: `video/box-take.mp4`, clips in `video/clips/`, timeline in `video/box-take-marks.json`, stills in `video/stills/` and `app/docs/ux-evidence/HYBRID-feed-*.png`.
- **SUNWOO PC (needs Chrome with Gemini Nano):** scenes 4 and 5 only. Steps: `SUNWOO_PC_STEPS.md`. The box cannot run Nano (`NANO_TEST_20261118.md`: GPU blocked).
- **QUOKKA:** narration audio, assembly, captions (English captions burned in), end card.

## Timed script

| # | Time | Source | Clip | On screen | Narration (EN) | Words / est. s |
|---|---|---|---|---|---|---|
| 1 | 0:00-0:14 | BOX | B1 | Show Planner on the hosted app, desktop 1280x720. Hold on the 'Below break-even 1' and 'Missing data 1' cards, then the Boots and Tote rows. | "Live sellers lose money in two quiet ways: selling a lot below break-even, and leaking a buyer's phone number just to sort the chat. LiveCart Copilot guards against both." | 29 / 12 |
| 2 | 0:14-0:40 | BOX | B2 | Click Review issues. Profit Check lists Boots (below break-even) and Tote (cost unknown). Click 'Set to floor $59.00'. Type 12 as the Tote cost. | "Before the show, LiveCart computes a break-even floor for every lot, fees included. Boots is priced below its floor, so one click sets it to the safe price. Tote has no cost yet, and LiveCart never treats unknown as zero. You have to enter it." | 45 / 19 |
| 3 | 0:40-1:05 | BOX | B3+B4 | Click Verify plan. Show Card opens: 'Do not sell below $32.00' is the largest text. Type 20 in Sale price: the loss acknowledgement line appears. Set the price back to 59.00. The Live comments panel is visible on the right. | "Once the plan is verified, the Show Card puts one number on the phone screen: do not sell below this. Try a lower price and the app asks for an explicit loss acknowledgement. Sales here are simulated. No payment is taken." | 41 / 17 |
| 4 | 1:05-1:40 | PC | P1 | Desktop Chrome on Windows. Panel header reads `Gemini Nano ready → ON_DEVICE` (Simulate Nano unavailable unchecked). DevTools open on the Network tab, filter 'classify\|generateContent'. Type `I'll take 2 red hoodies please, size M` and click **Classify**. Zoom on the feed row: badge **ON_DEVICE**, model **Gemini Nano**, a latency, intent order; Orders shows `2 × Red Hoodie (M)`. Network tab shows no cloud request for the comment. | "Now the hybrid part. In Chrome with Gemini Nano, each comment is classified on the device through Firebase AI Logic. The feed shows ON_DEVICE, Gemini Nano, and the latency. This is an order, and nothing was sent to a server. The Network tab stays quiet." | 48 / 20 |
| 5 | 1:40-2:08 | PC | P2 | Same screen. Type `Hi, I'm Jamie Rivers, phone 555-0142, please ship 2 mugs to 12 Example St`. Classify. Feed row shows **ON_DEVICE**, a **PII masked** chip, and masked placeholders (`[NAME]`, `[PHONE]`, `[ADDRESS]`), not the raw name or phone. If classified as an order, Orders shows `2 × Mug · contact masked`. Network tab still has no cloud request. | "Here the buyer posted a name and a phone number. LiveCart flags it as private, the feed marks PII masked, and the raw text is not shown. The app keeps it local even if the model suggests the cloud." | 42 / 18 |
| 6 | 2:08-2:38 | BOX | B5 | Hosted app in a browser with no Nano. Type the order comment, click Classify. A feed row appears with badge **IN_CLOUD**, the model name (often `gemini-3.5-flash-lite`; Carbon if it answers within 7 s), and the latency. Repeat with the phone-number comment: **PII masked**, masked text only. Then click **End sale · order sheet** so the local sheet is visible. Use `clips/B5-hybrid-feed-cut.mp4`: a hard cut over the first cloud wait (the first call can pay Carbon's ~8 s timeout; the badge still shows the true latency). No speed ramp. `B5-hybrid-feed-realtime.mp4` is the uncut version. | "No Nano on your machine? The same screen still works. Private details are masked first, and only the masked text goes to a cloud Gemini model. Every row tells you which path answered, how long it took, and whether PII was stripped." | 48 / 20 |
| 7 | 2:38-2:55 | QUOKKA card | card | End card: one line per judging criterion (hybrid ON_DEVICE / IN_CLOUD / LOCAL_RULES via Firebase AI Logic; floor price to Show Card in one flow; margin and privacy for solo sellers; app, not model, decides what leaves the browser). Then the URLs. | "A real hybrid split: decisions on the device, heavier work in the cloud, and the app decides what is allowed to leave. LiveCart Copilot. Try it at livecart-copilot dot vercel dot app, code on GitHub, Apache two." | 37 / 15 |

Clips and source ranges for the 2026-11-29 take: `video/BOX_TAKE_20261129.md` and `video/box-take-marks.json`. The 2026-11-28 clips (old one-line status) are in `video/clips/old-20261128/`; do not use them.

## Honest-claims rules (QC)
- Say "on the device" only over PC footage that shows an **ON_DEVICE** badge and a Network tab with no classify / generateContent request. If the PC take does not show that, **drop scenes 4–5** and re-time (scene 6 becomes the hybrid scene; keep the narration "when Chrome has Gemini Nano it classifies on device" out, or say "when Nano is available").
- Do not narrate any accuracy percentage or on-device latency. On-device accuracy and latency are **not measured**. If `bha_nano_check_result.png` exists, it covers 5 sample comments only; no percentage.
- Do not call the sale "real": the app says simulated and takes no payment.
- Do not show or say the Firebase project id, API key, or any key; do not open DevTools panels that show request headers.
- Names and phone numbers shown are synthetic (`555` exchange, `Example St`). After classify, the feed must show masked placeholders, not the raw values.
- No third-party logos. Do not show the Chrome profile avatar or bookmarks on PC takes.
- Captions burned in (English) and an English transcript pasted in the YouTube description.
- If a feed row shows **LOCAL_RULES**, say that the app fell back to on-device rules, not that a model answered.

## Pre-publish checks
1. Runtime ≤ 3:00 (target ~2:55). 2. App visible from 0:00. 3. YouTube visibility **Public**. 4. Open the link while logged out.

## YouTube metadata (Sunwoo uploads)
Title: `LiveCart Copilot: break-even floors + hybrid on-device/cloud AI for live sellers (#BuildHybridAI)`

Description:
```
LiveCart Copilot is a web copilot for solo live-commerce sellers. Before the show it computes a break-even floor price for every lot and blocks the plan until every lot is resolved. During the show it classifies buyer comments with Gemini Nano on the device (Firebase AI Logic hybrid inference) when Chrome has it, and with cloud Gemini on masked text when it does not. Each comment gets a visible ON_DEVICE / IN_CLOUD / LOCAL_RULES badge, the model name, and the latency. The app, not the model, decides what may leave the browser.

Hosted demo: https://livecart-copilot.vercel.app
Code (Apache-2.0): https://github.com/SunwooPark-dev/livecart-copilot
Built for #BuildHybridAI (Web / Chrome).

All names, phone numbers, prices, and fee rules in this video are synthetic. Sales are simulated; no payments are taken. Gemini Nano accuracy and latency were not measured. English narration.
```
