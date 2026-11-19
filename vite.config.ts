import { defineConfig } from "vitest/config";

export default defineConfig(({ command }) => ({
  // Second guard so a production bundle cannot inline the App Check debug
  // token even if a source reference slips outside the import.meta.env.DEV
  // branch. Official guidance: do not ship debug tokens in prod builds.
  // https://firebase.google.com/docs/app-check/web/debug-provider
  define:
    command === "build"
      ? { "import.meta.env.VITE_APPCHECK_DEBUG_TOKEN": "undefined" }
      : undefined,
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
}));
