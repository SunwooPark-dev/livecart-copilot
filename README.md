# LiveCart Copilot

A web copilot for a solo live-commerce seller. Gemini Nano, reached through Firebase AI Logic, classifies each live comment on the device. Easy work and private details stay local. After the stream, an order sheet is written by a cloud Gemini model from aggregated, already-masked totals.

Built for the [#BuildHybridAI](https://firebasehybridaihackathon.devpost.com) hackathon. This is a simulated seller console, not a real marketplace, and it does not use third-party platform logos.

License: [Apache-2.0](./LICENSE).

## Why hybrid

Per-comment classification has to be cheap, fast, and private. On-device Nano handles that. Long writing (the post-stream order sheet) is a better fit for a cloud model, and it only sees totals that have already been masked.

The model's `route` field is a suggestion. The app always overrides `route=cloud` when `contains_private_info` is true or `risk` is `high`. If Nano is missing, a heuristic masker runs first and only the masked text may go to the cloud classifier. The router itself never uses `PREFER_ON_DEVICE`, because that mode can send a raw comment to the cloud while the on-device model is downloading.

## SDK call sites

These are the runtime Firebase AI Logic imports and calls, following the official web hybrid guides and the `firebase/quickstart-js` AI sample structure.

| File | What it does |
|---|---|
| `src/config/firebase.ts` | `initializeApp`, optional `initializeAppCheck` + `ReCaptchaEnterpriseProvider` when `VITE_ENABLE_APP_CHECK=true` (dev debug token set only under `import.meta.env.DEV`, then App Check, then `getAI`). `getAI(..., { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens })`. |
| `src/ai/firebaseProvider.ts` | `getGenerativeModel` with `InferenceMode.ONLY_ON_DEVICE` (router), `ONLY_IN_CLOUD` (masked fallback classify), and `PREFER_ON_DEVICE` (order sheet). Structured output uses `inCloudParams.generationConfig.responseSchema` and `onDeviceParams.promptOptions.responseConstraint`. `initializeDeviceModel()` runs after a user gesture. |
| `src/ai/router.ts` | Catches the `ONLY_ON_DEVICE` exception, masks, then classifies. |
| `src/ai/generate.ts` | Builds the aggregated prompt and refuses to call the model if a raw secret is present. |
| `src/main.ts` | English UI, `inferenceSource` badge, Nano-unavailable demo toggle. |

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

`data/comments-200.json` holds 200 synthetic, labeled comments for the later S3 accuracy run. Names, phones, emails, and streets are fictional (`555` exchange, `example.com`, `Example St`). No real people's data, and no copyrighted text.

## Status

With Firebase web config and App Check present in `.env.local`, the UI uses the Firebase AI Logic provider. If config is missing, it falls back to a clearly labeled in-browser demo provider so the four demo scenes can be walked through without any network model calls.
