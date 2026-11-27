# LiveCart Copilot - Demo Video Script (DRAFT v2, QC 2026-11-24)

Status: v2 after red-team QC against official #BuildHybridAI rules and Devpost demo-video guidance. Max 3:00 (judges may ignore anything after 3:00). English narration + English captions.
Source beats: PLAN_20261118.md section 4. Numbers: only measured values. On-device accuracy and on-device p50 were **not** measured (box cannot run Nano). Cloud-fallback numbers from the 24 Nov 2026 S3 run stay out of the narration so a 90.5% intent score is not shown without the 15% miss on seller-side writing tasks. If a number is added later, it must name the path and the caveat.

How winning entries typically present (Devpost "How to make a winning hackathon demo video", plus this contest's rules): hook the problem in the first 2 seconds; get the working app on screen within 10 seconds (scrub test); show one clear end-to-end demo; map the official judging criteria; stay under 3:00; English or English subtitles; public YouTube; footage of the project running on the platform it was built for (Web/Chrome). Judges may score from the video alone.

Recording split
- Box (cloud path): scenes 4 and 5 can be captured on the box (IN_CLOUD works, verified 18 Nov 2026, 18:24 PT, and again in the 24 Nov S3 run).
- Sunwoo's PC (28 Nov, Chrome 157 + Gemini Nano downloaded): scenes 2, 3 (ON_DEVICE badge). Box cannot run Nano.

| # | Time | Screen | Narration (EN) |
|---|---|---|---|
| 1 | 0:00-0:08 | Fast-scrolling live-stream chat; one "2 please!" comment scrolls away unanswered. Cut immediately to the LiveCart panel, already open, catching the next order with an ON_DEVICE badge. No title card. | "Solo live sellers lose orders in fast chat. LiveCart Copilot catches them on the device." |
| 2 | 0:08-0:45 | LiveCart panel. Seller clicks Start (user gesture triggers initializeDeviceModel). Comment "2 mugs please" arrives. Decision JSON shows intent=order, is_easy=true, contains_private_info=false, route=local. ON_DEVICE badge. Order list updates. | "Gemini Nano in Chrome makes a typed first decision on every comment: what it is, whether it's easy, and whether it has private info. Easy orders stay on the device and go straight to the order list." |
| 3 | 0:45-1:15 | Comment with a (fake) name and phone number. JSON: contains_private_info=true. Badge ON_DEVICE. Network/log panel shows no cloud call. | "This buyer posted a name and phone number. Nano flags it as private, and the app keeps it on the device. The raw text never goes to a server. The app enforces this rule even if the model suggests the cloud." |
| 4 | 1:15-1:50 | Seller clicks End stream. Order sheet + stream summary generated. IN_CLOUD badge. Side note shows the input was aggregated and masked. | "When the stream ends, the heavy work — a full order sheet and a summary — goes to cloud Gemini through Firebase AI Logic, protected by App Check. Only aggregated, masked data is sent." |
| 5 | 1:50-2:25 | Toggle "No on-device model" (or a judge's browser without Nano). Notice: "On-device model not available". PII is masked by heuristics first, then classified IN_CLOUD. | "No Nano on your machine? The same screen still works. Private details are masked locally first, then only the masked text is classified in the cloud. The badge always shows where each answer came from." |
| 6 | 2:25-2:50 | Summary card that maps the four official criteria: hybrid ON_DEVICE / IN_CLOUD badges (Technological Implementation); one panel from start sale to order sheet (Design); missed orders in fast chat (Potential Impact); on-device decision layer plus cloud writing, not a mere fallback (Quality of the Idea). | "That's a real hybrid split, not just a fallback: decisions on the device, heavy writing in the cloud, and buyers' private info stays in the seller's browser. LiveCart Copilot." |
| 7 | 2:50-3:00 | Repo URL on screen: https://github.com/SunwooPark-dev/livecart-copilot . Hosted demo URL: TBD (Sunwoo's own Firebase Spark project, 15 RPM client cap; not the Sprint 3 quota account). | (no narration) |

Checklist before recording
- App must be visible by 0:10 (Devpost scrub test). The spoken hook starts in the first 2 seconds.
- Use only synthetic names/phones in demo comments (privacy rule: no real personal data). No private sales metrics. "Sesame oil" in sample comments is a synthetic product name, not a business figure.
- No third-party platform logos, slogans, or trademarks on screen (contest rules).
- Do not narrate unmeasured on-device latency or a bare "90%" accuracy claim.
- Captions burned in or uploaded; YouTube visibility Public (rules require a public YouTube link).
- Do not claim calibrated probabilities (Nano is generative + JSON constraint, not Jev).
- Functionality shown must match the running app and the submission text.

## YouTube metadata (Sunwoo uploads after recording scenes 2–3 on 28 Nov)

Title: LiveCart Copilot: on-device Gemini Nano for live-sale chat (#BuildHybridAI)

Description: see SUBMISSION.md ("YouTube title and description"). Repo: https://github.com/SunwooPark-dev/livecart-copilot. Demo URL: add once Hosting is live. Public video, under 3:00, English or English captions.
