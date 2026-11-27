import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEFAULT_RPM } from "../src/ai/cloudGuard";
import { CLOUD_MODEL } from "../src/config/firebase";
import { ROUTER_SYSTEM_PROMPT } from "../src/ai/prompts";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));

const HOSTED_MODEL = "gemini-3.5-flash-lite";

/** Quota key names and the Gemini secret header. Firebase web config is separate. */
const QUOTA_KEY =
  /(?<![A-Za-z0-9_])(?:VITE_GEMINI_API_KEY|VITE_GOOGLE_API_KEY|GEMINI_API_KEY|GOOGLE_API_KEY)(?![A-Za-z0-9_])/;
const QUOTA_HEADER = /x-goog-api-key/i;

const FORBIDDEN_HOSTED_MODEL = /gemini-4-neon|gemini-4-carbon/i;
const FORBIDDEN_FAST_TIER = /serviceTier["']?\s*[:=]\s*["']fast["']/;
const FORBIDDEN_ULTRA_THINKING = /thinkingLevel["']?\s*[:=]\s*["']ultra["']/;

function trackedFiles(): string[] {
  const out = execFileSync("git", ["ls-files", "-z"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  return out.split("\0").filter(Boolean);
}

function isEnvExample(path: string): boolean {
  const base = path.slice(path.lastIndexOf("/") + 1);
  return (
    base === ".env.example" ||
    base === ".env.sample" ||
    base === ".env.template" ||
    /^\.env\..+\.example$/.test(base)
  );
}

function isViteConfig(path: string): boolean {
  const base = path.slice(path.lastIndexOf("/") + 1);
  return /^vite\.config\.[cm]?[jt]s$/.test(base);
}

function isVercelConfig(path: string): boolean {
  const base = path.slice(path.lastIndexOf("/") + 1);
  return /^vercel\.(json|ts|js|mjs|cjs)$/.test(base);
}

/** src/, Vite config, Vercel config when present, and tracked env examples. */
function appConfigFiles(): string[] {
  return trackedFiles().filter(
    (path) => path.startsWith("src/") || isViteConfig(path) || isVercelConfig(path) || isEnvExample(path),
  );
}

function readRepo(relPath: string): string {
  return readFileSync(join(repoRoot, relPath), "utf8");
}

function hasQuotaSecret(line: string): boolean {
  return QUOTA_KEY.test(line) || QUOTA_HEADER.test(line);
}

function quotaHits(relPath: string, text: string): string[] {
  const hits: string[] = [];
  text.split(/\r?\n/).forEach((line, index) => {
    if (hasQuotaSecret(line)) hits.push(`${relPath}:${index + 1}: ${line.trim()}`);
  });
  return hits;
}

function patternHits(relPath: string, text: string, pattern: RegExp): string[] {
  const hits: string[] = [];
  text.split(/\r?\n/).forEach((line, index) => {
    if (pattern.test(line)) hits.push(`${relPath}:${index + 1}: ${line.trim()}`);
  });
  return hits;
}

describe("deployment guardrails", () => {
  describe("hosted model, 15 RPM, and graceful degradation", () => {
    it("keeps gemini-3.5-flash-lite as the cloud model used by firebaseProvider", () => {
      expect(CLOUD_MODEL).toBe(HOSTED_MODEL);

      const firebase = readRepo("src/config/firebase.ts");
      expect(firebase).toMatch(/export const CLOUD_MODEL = ["']gemini-3\.5-flash-lite["']/);

      const provider = readRepo("src/ai/firebaseProvider.ts");
      expect(provider).toMatch(
        /import\s*\{[^}]*\bCLOUD_MODEL\b[^}]*\}\s*from\s*["']\.\.\/config\/firebase["']/,
      );

      const modelValues = [...provider.matchAll(/\bmodel\s*:\s*([^,\n}]+)/g)].map((match) => match[1].trim());
      expect(modelValues.length).toBeGreaterThan(0);
      expect(modelValues.every((value) => value === "CLOUD_MODEL")).toBe(true);
      expect(provider).not.toMatch(/gemini-4-neon|gemini-4-carbon/i);
      expect(provider).not.toMatch(/\bmodel\s*:\s*["']gemini-/);
    });

    it("wires ROUTER_SYSTEM_PROMPT via systemInstruction", () => {
      expect(ROUTER_SYSTEM_PROMPT.length).toBeGreaterThan(0);

      const provider = readRepo("src/ai/firebaseProvider.ts");
      expect(provider).toMatch(
        /import\s*\{[^}]*\bROUTER_SYSTEM_PROMPT\b[^}]*\}\s*from\s*["']\.\/prompts["']/,
      );
      expect(provider.match(/systemInstruction\s*:\s*ROUTER_SYSTEM_PROMPT\b/g)).toHaveLength(1);
    });

    it("preserves the 15 RPM default and wrapRouterProvider degradation", () => {
      expect(DEFAULT_RPM).toBe(15);

      const guard = readRepo("src/ai/cloudGuard.ts");
      expect(guard).toMatch(/export const DEFAULT_RPM = 15\b/);
      expect(guard).toMatch(/options\.rpm\s*\?\?\s*DEFAULT_RPM/);
      expect(guard).toMatch(/return heuristicPayload\(prompt\)/);

      const provider = readRepo("src/ai/firebaseProvider.ts");
      expect(provider).toMatch(
        /import\s*\{[^}]*\bwrapRouterProvider\b[^}]*\}\s*from\s*["']\.\/cloudGuard["']/,
      );
      expect(provider).toMatch(/return\s+wrapRouterProvider\(\s*raw\b/);

      for (const match of provider.matchAll(/\brpm\s*:\s*(\d+(?:\.\d+)?)/g)) {
        expect(match[1]).toBe("15");
      }
    });
  });

  describe("production parameters", () => {
    it("does not switch the hosted runtime to gemini-4-neon or gemini-4-carbon or set fast/ultra params", () => {
      const hits: string[] = [];
      for (const relPath of appConfigFiles()) {
        const text = readRepo(relPath);
        hits.push(
          ...patternHits(relPath, text, FORBIDDEN_HOSTED_MODEL),
          ...patternHits(relPath, text, FORBIDDEN_FAST_TIER),
          ...patternHits(relPath, text, FORBIDDEN_ULTRA_THINKING),
        );
      }
      expect(hits).toEqual([]);
    });
  });

  describe("Gemini quota secrets", () => {
    it("flags quota key names and x-goog-api-key, and ignores Firebase web config", () => {
      expect(hasQuotaSecret("GEMINI_API_KEY=")).toBe(true);
      expect(hasQuotaSecret('const GOOGLE_API_KEY = ""')).toBe(true);
      expect(hasQuotaSecret("VITE_GEMINI_API_KEY=")).toBe(true);
      expect(hasQuotaSecret("VITE_GOOGLE_API_KEY:")).toBe(true);
      expect(hasQuotaSecret("const key = process.env.GEMINI_API_KEY")).toBe(true);
      expect(hasQuotaSecret("import.meta.env.VITE_GOOGLE_API_KEY")).toBe(true);
      expect(hasQuotaSecret('headers["x-goog-api-key"] = ""')).toBe(true);
      expect(hasQuotaSecret('"x-goog-api-key": ""')).toBe(true);

      // Standard Firebase web app initialization config is not a paid Gemini quota key.
      expect(hasQuotaSecret('apiKey: import.meta.env.VITE_FIREBASE_API_KEY ?? ""')).toBe(false);
      expect(hasQuotaSecret("VITE_FIREBASE_API_KEY=")).toBe(false);
      expect(hasQuotaSecret("VITE_FIREBASE_PROJECT_ID=")).toBe(false);
      expect(hasQuotaSecret("VITE_FIREBASE_APP_ID=")).toBe(false);
      expect(hasQuotaSecret("authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN")).toBe(false);
    });

    it("finds no quota key assignment or secret header in tracked app and config files", () => {
      const files = appConfigFiles();
      expect(files).toEqual(
        expect.arrayContaining([
          "src/ai/firebaseProvider.ts",
          "src/ai/cloudGuard.ts",
          "src/config/firebase.ts",
          "vite.config.ts",
          ".env.example",
        ]),
      );

      const hits = files.flatMap((relPath) => quotaHits(relPath, readRepo(relPath)));
      expect(hits).toEqual([]);
    });
  });
});
