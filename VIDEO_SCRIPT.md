# LiveCart Copilot — Demo video script (v3, 2026-11-28, matches the live app at https://livecart-copilot.vercel.app)

Hard limits (`rules_20261116.txt` lines 96–100): ≤ 3:00 (only the first 3:00 may be judged), public on YouTube, English or English subtitles, footage must show the project working on its platform (Web / Chrome). Rules also forbid third-party logos or trademarks on screen (line 110) and personal data (line 111). Judges may score from video + text alone, so the app is on screen from the first frame.
Target runtime **2:52**. Narration English, ~110 s of speech at about 2.4 words/s (narration word counts below).

## What changed since v2
The app is now the **LiveCart** profit planner (Show Planner → Profit Check → Verify → Show Card) plus a one-line **Classify comment** box. The v2 scenes about a live comment feed, an order list, an "End stream" order sheet, an ON_DEVICE badge, and a "No on-device model" toggle **do not exist in the current UI**, so they are removed. Do not narrate them. If the feed UI described in `HYBRID_UI_GAP.md` ships before the freeze, redo scenes 4–6 against it.

## Recording split
- **BOX (done, 2026-11-28 08:43 PT):** scenes 1, 2, 3, 6 — hosted app, desktop 1280×720, synthetic data, cursor dot visible. Master take `video/box-take.mp4` (95 s), per-scene clips in `video/clips/`, timeline in `video/box-take-marks.json`, recorder `video/record-box-scenes.mjs`.
- **SUNWOO PC (needs Chrome with Gemini Nano):** scenes 4 and 5 only. Steps: `SUNWOO_PC_STEPS.md`. The box cannot run Nano (`NANO_TEST_20261118.md`: GPU blocked, `unavailable`).
- **QUOKKA:** narration audio, assembly, captions (English captions burned in), end card.

## Timed script

| # | Time | Source | Clip | On screen | Narration (EN) | Words / est. s |
|---|---|---|---|---|---|---|
| 1 | 0:00-0:14 | BOX (recorded) | B1 (src 0:01-0:10) | Show Planner on the hosted app, desktop 1280x720. Hold on the 'Below break-even 1' and 'Missing data 1' cards, then the Boots and Tote rows. | "Live sellers lose money in two quiet ways: selling a lot below break-even, and leaking a buyer's phone number just to sort the chat. LiveCart Copilot guards against both." | 29 / 12 |
| 2 | 0:14-0:40 | BOX (recorded) | B2 (src 0:10-0:21) | Click Review issues. Profit Check lists Boots (below break-even) and Tote (cost unknown). Click 'Set to floor $59.00'. Type 12 as the Tote cost. | "Before the show, LiveCart computes a break-even floor for every lot, fees included. Boots is priced below its floor, so one click sets it to the safe price. Tote has no cost yet, and LiveCart never treats unknown as zero. You have to enter it." | 45 / 19 |
| 3 | 0:40-1:05 | BOX (recorded) | B3+B4 (src 0:21-0:34) | Click Verify plan. Show Card opens: 'Do not sell below $32.00' is the largest text. Type 20 in Sale price: the loss acknowledgement line appears. Set the price back to 59.00. | "Once the plan is verified, the Show Card puts one number on the phone screen: do not sell below this. Try a lower price and the app asks for an explicit loss acknowledgement. Sales here are simulated. No payment is taken." | 41 / 17 |
| 4 | 1:05-1:40 | PC (to record) | P1 (new, Sunwoo PC Chrome) | Desktop Chrome on Windows. DevTools open on the Network tab, filter 'classify|googleapis'. Type the synthetic order comment and click Classify comment. Zoom on the line 'Classified via ON_DEVICE.' Network tab shows no cloud request for the comment. | "Now the hybrid part. In Chrome with Gemini Nano, each comment is classified on the device through Firebase AI Logic. This is an order, it is easy, and nothing was sent to a server. The Network tab stays quiet." | 39 / 16 |
| 5 | 1:40-2:05 | PC (to record) | P2 (new, Sunwoo PC Chrome) | Same screen. Type the synthetic comment with a fake name and 555 phone number. Classify. Same ON_DEVICE line. Network tab still has no cloud request. | "Here the buyer posted a name and a phone number. Nano flags it as private, and the app keeps it local. The raw text never leaves the browser, and the app enforces that even if the model suggests the cloud." | 40 / 17 |
| 6 | 2:05-2:35 | BOX (recorded) | B5 (src 0:35-1:25, cloud wait sped up 4x with an on-screen 'sped up' label) | Hosted app in a browser with no Nano (box capture). Type the order comment, click Classify. Line reads 'On-device model is not available on this device. Classifying masked text in the cloud. Model: ...'. Repeat with the phone-number comment. | "No Nano on your machine? The same screen still works. Private details are masked first, and only the masked text goes to a cloud Gemini model. The result line always tells you which path answered." | 35 / 15 |
| 7 | 2:35-2:52 | QUOKKA card | card (static end card from SUBMISSION.md text, made by Quokka) | End card: one line per judging criterion (hybrid ON_DEVICE / cloud via Firebase AI Logic; floor price to Show Card in one flow; margin and privacy for solo sellers; app, not model, decides what leaves the browser). Then the URLs. | "A real hybrid split: decisions on the device, heavier work in the cloud, and the app decides what is allowed to leave. LiveCart Copilot. Try it at livecart-copilot dot vercel dot app, code on GitHub, Apache two." | 37 / 15 |

Scene 1 slot is 14 s (its narration is ~12 s). Scene 6 uses a speed ramp because the cloud call takes 10–25 s on the hosted demo; the on-screen "sped up" label is burned into the clip so the video does not imply the call is instant.

## Shot list (box clips, already cut)
| File | Source range in `box-take.mp4` | Length | Content |
|---|---|---|---|
| `video/clips/B1-planner.mp4` | 0:00.8–0:09.7 | 8.9 s | Planner with 10 lots, 1 below break-even, 1 missing data |
| `video/clips/B2-profit-check.mp4` | 0:09.7–0:20.8 | 11.1 s | Review issues → Set to floor → Tote cost 12 |
| `video/clips/B3-B4-show-card-loss-ack.mp4` | 0:20.8–0:34.5 | 13.7 s | Verify plan → Show Card floor $32.00 → price 20 shows loss acknowledgement |
| `video/clips/B5-no-nano-cloud-path.mp4` | 0:35–1:29 (ramped) | 29.0 s | Two comments through the masked cloud path; "sped up" labels |
| `video/stills/*.png` | — | — | 4 stills at 1280×720 for the Devpost image gallery |

PC clips to add: `bha_scene4_ondevice_order_take*.mp4`, `bha_scene5_ondevice_private_take*.mp4` (Downloads on the PC).

## Honest-claims rules (QC)
- Say "on the device" only over PC footage that shows `Classified via ON_DEVICE.` and a Network tab with no classify / generateContent request. If the PC take does not show that, **drop scenes 4–5** and re-time (scene 6 becomes the hybrid scene; keep the narration "when Chrome has Gemini Nano it classifies on device" out, or say "when Nano is available").
- Do not narrate any accuracy percentage or on-device latency. On-device accuracy and latency are **not measured**. If `bha_nano_check_result.png` exists, it covers 5 sample comments only; no percentage.
- Do not call the sale "real": the app says simulated and takes no payment.
- Do not show or say the Firebase project id, API key, or any key; do not open DevTools panels that show request headers.
- Names and phone numbers shown are synthetic (`555` exchange, `Example St`).
- No third-party logos. Do not show the Chrome profile avatar or bookmarks on PC takes.
- Captions burned in (English) and an English transcript pasted in the YouTube description.

## Pre-publish checks
1. Runtime ≤ 3:00 (target 2:52). 2. App visible from 0:00. 3. YouTube visibility **Public**. 4. Open the link while logged out.

## YouTube metadata (Sunwoo uploads)
Title: `LiveCart Copilot: break-even floors + hybrid on-device/cloud AI for live sellers (#BuildHybridAI)`

Description:
```
LiveCart Copilot is a web copilot for solo live-commerce sellers. Before the show it computes a break-even floor price for every lot and blocks the plan until every lot is resolved. During the show it classifies buyer comments with Gemini Nano on the device (Firebase AI Logic hybrid inference) when Chrome has it, and with cloud Gemini on masked text when it does not. The app, not the model, decides what may leave the browser.

Hosted demo: https://livecart-copilot.vercel.app
Code (Apache-2.0): https://github.com/SunwooPark-dev/livecart-copilot
Built for #BuildHybridAI (Web / Chrome).

All names, phone numbers, prices, and fee rules in this video are synthetic. Sales are simulated; no payments are taken. Gemini Nano accuracy and latency were not measured. English narration.
```
