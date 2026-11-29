# App Check finding (2026-11-29 02:08–02:09 PT, production e32725b)

Probe: `node scripts/appcheck-probe.mjs <mode>`. It forces `/api/classify` to return 503 so the browser takes the Firebase AI Logic path (`ONLY_IN_CLOUD`, `gemini-3.5-flash-lite`, App Check with reCAPTCHA Enterprise). It records the App Check token-exchange status and which route answered. One synthetic comment per mode ("Is the Jacket wool?").

| Mode | navigator.webdriver | App Check exchange | Firebase generateContent | Badge shown | Route log |
|---|---|---|---|---|---|
| Playwright bundled Chromium, headless | true | **403** | not sent | LOCAL_RULES | `local-rules after: carbon unavailable; flash-lite proxy unavailable; firebase App Check rejected` |
| Google Chrome (channel chrome), headless | true | **403** | not sent | LOCAL_RULES | same |
| Google Chrome, **headed** on Xvfb, automation flag removed | false | **200** (×2) | **200** | IN_CLOUD · gemini-3.5-flash-lite · 2.8 s | `firebase-flash-lite after: carbon unavailable; flash-lite proxy unavailable` |

## Conclusion
- The 403 is reCAPTCHA Enterprise scoring automated or headless browsers low. It is not a configuration error. A headed Chrome that does not report `webdriver` passes App Check, and Firebase AI Logic answers.
- A real judge's Chrome should therefore pass. This was not tested on Sunwoo's PC; the box headed run is the closest evidence.
- If App Check does reject a browser, the comment is no longer held. It is classified by **local rules** with a `LOCAL_RULES · rules on this device · no AI model` badge and a notice that the raw text never left the browser.

## After the quota key is deleted (~2026-11-30)
- The Vercel project holds one server key, `GEMINI_API_KEY`: the temporary hackathon quota key. Vercel env names checked on 2026-11-28; values not read. No other durable server key exists in repo or Vercel config. The Firebase web config is not used server-side.
- Once that key is gone, both proxy tiers fail fast (4xx/503) and are skipped for 60 s. Firebase AI Logic `gemini-3.5-flash-lite` then answers on Sunwoo's own Firebase project (`livecart-copilot`, Spark plan), which is separate from the quota project. If App Check rejects the browser, local rules answer, clearly labeled. Every comment still gets a result.
- Covered by `tests/hybridRouting.test.ts`: "App Check 403 on Firebase -> labeled local rules, never held (post-11/30 no-key path)".
