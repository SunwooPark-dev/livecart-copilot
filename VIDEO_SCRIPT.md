# LiveCart Copilot - Demo Video Script

Status: walkthrough aligned to hybrid on-device + Firebase AI routing. English narration and English captions. Stay inside the contest time limit. Judges may score from the video alone.

The working app must be on screen as soon as the hook ends. Record on-device badges in Chrome with Gemini Nano downloaded. Record the cloud, rate-limit, and offline beats against Firebase project livecart-copilot.

What this cut must show
- Hybrid routing: Gemini Nano on the device for the first decision (`ONLY_ON_DEVICE`), Firebase AI in the cloud for the order sheet and for masked fallback classify (`ONLY_IN_CLOUD` on masked text). The hosted cloud model is gemini-3.5-flash-lite on livecart-copilot at 15 RPM, no Blaze, and no quota key in the app.
- The systemInstruction lift on comments-200, read only as written below. Do not turn the counts into percentages.
- Live graceful degradation when the cloud path is rate-limited or the browser is offline, with zero dropped orders.

Numbers that may be spoken or printed (verbatim only)
- BEFORE intent 182/200 and other 5/20
- AFTER intent 200/200, other 20/20, PII leaks 0, p50 623.1 ms, p95 733.3 ms
- comments-200
- 15 RPM
- zero dropped orders

Do not add any other metric, percentage, speedup, or URL. Do not name any other hosted model.

| Beat | Screen | Narration (EN) |
|---|---|---|
| Hook | Fast-scrolling live-stream chat. One buyer order scrolls away unanswered. Cut straight to the LiveCart panel, already open, catching the next order with an ON_DEVICE badge. No title card. | "Solo live sellers lose orders in fast chat. LiveCart Copilot catches them with hybrid routing: on the device first, and Firebase AI in the cloud only for heavy writing or when the device model is missing." |
| On-device decision | Seller clicks Start live sale (the user gesture), then Download on-device model. A short buyer order is submitted. Decision JSON shows intent order, is_easy true, contains_private_info false, route local. Badge ON_DEVICE. The order list gains a row. | "Gemini Nano in Chrome makes a typed first decision on every comment: what it is, whether it is easy, and whether it has private info. The router uses Firebase AI Logic with ONLY_ON_DEVICE. Easy orders stay on the device and land on the order list." |
| Private info | A comment that includes a synthetic name and phone number, typed for the demo, not read from the comments-200 file. JSON shows contains_private_info true. Badges: ON_DEVICE and PII held locally. The network panel shows no cloud call. If the model suggests route cloud, the override badge is visible. | "This buyer posted a name and phone number. Nano flags it as private, and the app keeps the raw text on the device. The app enforces that rule even if the model suggests the cloud." |
| Cloud order sheet | Seller clicks End sale and write order sheet. Badge IN_CLOUD. The sheet is built from aggregated, masked totals. A corner card reads: Firebase project livecart-copilot, model gemini-3.5-flash-lite, 15 RPM, no Blaze, no quota key. | "When the stream ends, the order sheet goes to cloud Gemini through Firebase AI Logic: gemini-3.5-flash-lite on Firebase project livecart-copilot, at 15 RPM, no Blaze, and no quota key in the app. Only aggregated, masked data is sent, behind App Check." |
| systemInstruction card | Full-screen card, not a live meter. Title: systemInstruction lift on comments-200. Line one: BEFORE intent 182/200 and other 5/20. Line two: AFTER intent 200/200, other 20/20, PII leaks 0, p50 623.1 ms, p95 733.3 ms. | "The router systemInstruction is what lifted comments-200. Before: intent 182/200 and other 5/20. After: intent 200/200, other 20/20, PII leaks 0, p50 623.1 ms, p95 733.3 ms." |
| Rate-limited | Same seller panel. Turn on Simulate Nano unavailable so classify takes the masked cloud path. Submit comments quickly enough to hit the 15 RPM cap. The banner shows the classify queue and that each comment was accepted. Order rows appear at once as pending. If the cloud path saturates, the badge is NONE and the notice says a local heuristic was used and the raw text was not sent. Pending rows stay on the order list. | "The hosted demo is capped at 15 RPM. When the cloud path is rate-limited, comments queue, order rows are captured immediately, and easy work falls back to a local heuristic. Those orders are not dropped." |
| Offline | With the sale still open, set the browser offline and submit another buyer order. The row is on the order list at once, marked pending. If classify cannot finish, the comment is listed under Held comments (not dropped) and the banner says pending orders were kept. Restore the network. The order row is still there. | "Offline uses the same graceful degradation. The comment is accepted, the order row stays, and nothing is dropped. Zero dropped orders." |
| Close | Summary card: ON_DEVICE and IN_CLOUD badges, one panel from start sale to order sheet, 15 RPM and offline degradation with zero dropped orders, and the comments-200 systemInstruction lines still readable. End card names the repo and repeats livecart-copilot, gemini-3.5-flash-lite, 15 RPM, no Blaze, no quota key. | "That's a real hybrid split: decisions on the device, heavy writing in the cloud on gemini-3.5-flash-lite, graceful degradation at 15 RPM or offline, and zero dropped orders. LiveCart Copilot." |

Checklist before recording
- Show the app immediately after the hook. No title card in front of it.
- Use only synthetic names and phones. Do not put fixture comment text from the comments-200 file on screen or in the narration.
- Speak and print only the numbers listed above. Do not compute a percentage from intent 182/200, other 5/20, intent 200/200, or other 20/20. Do not add a latency, RPM, or accuracy figure that is not in that list.
- Hosted-demo footage uses gemini-3.5-flash-lite on livecart-copilot at 15 RPM, no Blaze, no quota key. Do not label the hosted demo as another model, a Blaze plan, or a quota key.
- The comments-200 card is the systemInstruction before and after. Do not present it as an on-device Gemini Nano score.
- Burn in or upload English captions. YouTube visibility Public.
- Do not claim calibrated probabilities.

## YouTube metadata

Title: LiveCart Copilot: hybrid on-device routing plus Firebase AI (#BuildHybridAI)

Description: LiveCart Copilot is a Chrome seller console. Gemini Nano classifies each comment on the device. Cloud writing and masked fallback use Firebase AI Logic with gemini-3.5-flash-lite on Firebase project livecart-copilot at 15 RPM, no Blaze, and no quota key in the app. When the cloud path is rate-limited or the browser is offline, graceful degradation keeps every order: zero dropped orders. The systemInstruction lift on comments-200 is spoken only as BEFORE intent 182/200 and other 5/20, then AFTER intent 200/200, other 20/20, PII leaks 0, p50 623.1 ms, p95 733.3 ms.

Repository: https://github.com/SunwooPark-dev/livecart-copilot
Demo: https://livecart-copilot.vercel.app
