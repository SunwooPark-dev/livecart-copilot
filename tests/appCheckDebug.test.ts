import { describe, expect, it } from "vitest";
import { applyAppCheckDebugToken } from "../src/config/appCheckDebug";

describe("applyAppCheckDebugToken", () => {
  it("does not set the debug token when not DEV", () => {
    const host: { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean } = {};
    applyAppCheckDebugToken(host, false, "should-not-be-written");
    expect(host.FIREBASE_APPCHECK_DEBUG_TOKEN).toBeUndefined();
  });

  it("does not set the debug token when not DEV even if a host value already exists", () => {
    const host: { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean } = {};
    applyAppCheckDebugToken(host, false, "should-not-be-written");
    expect("FIREBASE_APPCHECK_DEBUG_TOKEN" in host).toBe(false);
  });

  it("sets the debug token in DEV when a token is provided", () => {
    const host: { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean } = {};
    applyAppCheckDebugToken(host, true, "dev-only-placeholder");
    expect(host.FIREBASE_APPCHECK_DEBUG_TOKEN).toBe("dev-only-placeholder");
  });

  it("does not set an empty token even in DEV", () => {
    const host: { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean } = {};
    applyAppCheckDebugToken(host, true, "");
    expect(host.FIREBASE_APPCHECK_DEBUG_TOKEN).toBeUndefined();
  });

  it("does not set an undefined token even in DEV", () => {
    const host: { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean } = {};
    applyAppCheckDebugToken(host, true, undefined);
    expect(host.FIREBASE_APPCHECK_DEBUG_TOKEN).toBeUndefined();
  });
});
