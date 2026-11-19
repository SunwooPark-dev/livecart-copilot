import { initializeApp, type FirebaseApp, type FirebaseOptions } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { getAI, GoogleAIBackend, type AI } from "firebase/ai";
import { applyAppCheckDebugToken } from "./appCheckDebug";

/**
 * Firebase and AI Logic setup, following the official web hybrid pattern:
 * initializeApp → initializeAppCheck (if enabled) →
 * getAI(app, { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens }) →
 * getGenerativeModel(ai, { mode }).
 *
 * App Check (web): ReCaptchaEnterpriseProvider + isTokenAutoRefreshEnabled,
 * and in dev only, self.FIREBASE_APPCHECK_DEBUG_TOKEN before initializeAppCheck.
 * Do not add localhost to allowed reCAPTCHA domains.
 * See:
 *   https://firebase.google.com/docs/ai-logic/app-check
 *   https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider
 *   https://firebase.google.com/docs/app-check/web/debug-provider
 *   firebase/quickstart-js ai-react-app
 *
 * Config values come from Vite env (see .env.example). No real keys are
 * committed. The App Check debug token must never appear in a production build.
 */

export const CLOUD_MODEL = "gemini-3.5-flash-lite";

export type FirebaseContext = {
  app: FirebaseApp;
  ai: AI;
  configured: true;
};

const PLACEHOLDER_MARKERS = ["", "YOUR_API_KEY", "YOUR_PROJECT_ID", "REPLACE_ME", "YOUR_SITE_KEY"];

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

function isUsableSiteKey(siteKey: string | undefined): siteKey is string {
  if (!siteKey) return false;
  if (PLACEHOLDER_MARKERS.includes(siteKey)) return false;
  if (siteKey.startsWith("YOUR_")) return false;
  return true;
}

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
    const siteKey = import.meta.env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY;
    if (!isUsableSiteKey(siteKey)) {
      return {
        configured: false,
        reason: "App Check is enabled but VITE_RECAPTCHA_ENTERPRISE_SITE_KEY is missing or still a placeholder.",
      };
    }

    // Dev-only: Vite inlines import.meta.env.DEV as a compile-time boolean, so
    // production builds dead-code-eliminate this branch. vite.config.ts also
    // blanks VITE_APPCHECK_DEBUG_TOKEN during `vite build` as a second guard.
    if (import.meta.env.DEV) {
      applyAppCheckDebugToken(
        self as typeof self & { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean },
        true,
        import.meta.env.VITE_APPCHECK_DEBUG_TOKEN,
      );
    }

    initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(siteKey),
      isTokenAutoRefreshEnabled: true,
    });
  }

  const useLimitedUse = isAppCheckFlagOn();
  const ai = getAI(app, {
    backend: new GoogleAIBackend(),
    ...(useLimitedUse ? { useLimitedUseAppCheckTokens: true } : {}),
  });

  return { app, ai, configured: true };
}
