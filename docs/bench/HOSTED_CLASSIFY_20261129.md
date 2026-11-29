# Hosted /api/classify latency after the timeout + fallback change (2026-11-29)

- Target: https://livecart-copilot.vercel.app (production `e32725b`, deployment `dpl_BawFZAifnvK3rVFaKZVSQXmH7Es1`)
- Run: 2026-11-29 02:09–02:10 PT from the box, `node scripts/bench-hosted-classify.mjs https://livecart-copilot.vercel.app 20 4500`
- Raw log: `hosted-classify-20call-20261129.log` and `hosted-20-call-20261129-runA.jsonl` (one JSON line per call + SUMMARY). A second, overlapping run at 02:10:26–02:12:30 PT is in `hosted-20-call-20261129.jsonl` (end-to-end p50 806 ms, p95 8,122 ms, max 9,001 ms). The two runs shared the same IP and daily cap, so they are not independent replications.
- 20 calls, 4.5 s apart (stays under the 15/min per-IP cap). Prompts are already-masked synthetic comments.
- The script copies the browser chain in `src/ai/proxyCloud.ts`: tier `primary` (Carbon, client abort 8 s) → tier `lite` (`gemini-3.5-flash-lite`, client abort 9 s). After Carbon fails it is skipped for 60 s. The Firebase and local-rules steps run only in the browser, so they are not part of this script.

## Results

| Measure | n | p50 | p95 | max |
|---|---|---|---|---|
| End-to-end per comment (all 20) | 20 | 889 ms | 9,001 ms | 9,195 ms |
| flash-lite proxy requests (`tier=lite`) | 20 | 869 ms | 1,193 ms | 9,001 (client timeout) |
| Carbon attempts (`tier=primary`) | 2 | — | — | 8,001 ms (client abort) and 7,181 ms (server 504) |

- 19/20 comments answered from `proxy-flash-lite`. 1/20 (call 8) hit the 9 s client timeout on the lite tier. In the browser that comment would then go to Firebase AI Logic, then local rules. It is not dropped.
- The Carbon tier never answered within 7 s in this run. It now fails in about 7–8 s instead of the earlier ~25 s 504. Calls 1 and 11 paid that cost; the 60 s skip kept the other 18 under 1.2 s.
- During the hosted Playwright run at 02:11–02:12 PT, Carbon answered once (`[LiveCart route] proxy-carbon model=gemini-4-carbon`). Carbon is slow and its latency varies.
- Box probe on 2026-11-28, run directly against the Gemini API with the same key: Carbon HIGH took 26.5 s and Carbon LOW took 88.4 s. flash-lite took 0.41–0.69 s.

## Before
The previous build (`834d32d`) used a single 25 s server budget (Carbon, then Neon) with a 26 s client timeout. Hosted calls on 2026-11-28 returned HTTP 504 after about 25 s.
