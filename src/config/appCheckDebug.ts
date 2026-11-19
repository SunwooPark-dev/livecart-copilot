/**
 * Official App Check debug provider (web): set
 * `self.FIREBASE_APPCHECK_DEBUG_TOKEN` to a registered token string
 * BEFORE initializeAppCheck, and only in a debug/dev build.
 * Never ship the token or this assignment in a production build.
 * https://firebase.google.com/docs/app-check/web/debug-provider
 * https://firebase.google.com/docs/ai-logic/app-check
 */
export type AppCheckDebugHost = {
  FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean;
};

export function applyAppCheckDebugToken(
  host: AppCheckDebugHost,
  isDev: boolean,
  token: string | undefined,
): void {
  if (!isDev) return;
  if (typeof token === "string" && token.length > 0) {
    host.FIREBASE_APPCHECK_DEBUG_TOKEN = token;
  }
}
