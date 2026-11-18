import { initializeApp, type FirebaseApp, type FirebaseOptions } from "firebase/app";
import { getAI, GoogleAIBackend, type AI } from "firebase/ai";

/**
 * Firebase and AI Logic setup, following the official web hybrid pattern:
 * initializeApp → getAI(app, { backend: new GoogleAIBackend() }) →
 * getGenerativeModel(ai, { mode }).
 * See firebase/quickstart-js ai-react-app and
 * https://firebase.google.com/docs/ai-logic/hybrid/web/get-started
 *
 * Config values come from Vite env (see .env.example). No real keys are
 * committed. App Check is behind a flag and is left as a TODO for S2.
 */

export const CLOUD_MODEL = "gemini-3.5-flash-lite";

export type FirebaseContext = {
  app: FirebaseApp;
  ai: AI;
  configured: true;
};

const PLACEHOLDER_MARKERS = ["", "YOUR_API_KEY", "YOUR_PROJECT_ID", "REPLACE_ME"];

export function readFirebaseOptions(): FirebaseOptions {
  return {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY ?? "",
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ?? "",
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID ?? "",
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ?? "",
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? "",
    appId: import.meta.env.VITE_FIREBASE_APP_ID ?? "",
  };
}

export function isFirebaseConfigured(options: FirebaseOptions = readFirebaseOptions()): boolean {
  const apiKey = options.apiKey ?? "";
  const projectId = options.projectId ?? "";
  if (!apiKey || !projectId) return false;
  if (PLACEHOLDER_MARKERS.includes(apiKey) || PLACEHOLDER_MARKERS.includes(projectId)) {
    return false;
  }
  if (apiKey.startsWith("YOUR_") || projectId.startsWith("YOUR_")) return false;
  return true;
}

export function isAppCheckFlagOn(): boolean {
  return import.meta.env.VITE_ENABLE_APP_CHECK === "true";
}

/**
 * TODO(S2): After the Firebase project exists, enable App Check with
 * reCAPTCHA Enterprise (Spark free tier) and/or a debug token, then set
 * VITE_ENABLE_APP_CHECK=true and VITE_RECAPTCHA_ENTERPRISE_SITE_KEY.
 *
 * Official AI Logic pattern (JS SDK v12.14.0+):
 *   initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(siteKey), isTokenAutoRefreshEnabled: true })
 *   getAI(app, { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens: true })
 *
 * Do not enable this flag until those console steps are done. Hackathon
 * rules require App Check (debug tokens are accepted).
 */
export function initFirebase(): FirebaseContext | { configured: false; reason: string } {
  const options = readFirebaseOptions();
  if (!isFirebaseConfigured(options)) {
    return {
      configured: false,
      reason: "Firebase web config is not set. Copy .env.example to .env.local after the Firebase project is created.",
    };
  }

  const app = initializeApp(options);

  if (isAppCheckFlagOn()) {
    // TODO(S2): wire initializeAppCheck + ReCaptchaEnterpriseProvider here.
    // Left behind a flag so S2 can land without changing the router.
    console.warn(
      "VITE_ENABLE_APP_CHECK is true, but App Check initialization is still a TODO (S2). Cloud calls will proceed without App Check until that work lands.",
    );
  }

  const useLimitedUse = isAppCheckFlagOn();
  const ai = getAI(app, {
    backend: new GoogleAIBackend(),
    ...(useLimitedUse ? { useLimitedUseAppCheckTokens: true } : {}),
  });

  return { app, ai, configured: true };
}
