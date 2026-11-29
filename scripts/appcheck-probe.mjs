// App Check probe: forces /api/classify to 503 so the Firebase AI Logic fallback runs,
// then records the App Check token exchange status and which route answered.
// Usage: node scripts/appcheck-probe.mjs <mode: bundled-headless|chrome-headless|chrome-headed> [baseUrl]
import { chromium } from "@playwright/test";
const mode = process.argv[2] ?? "bundled-headless";
const base = process.argv[3] ?? "https://livecart-copilot.vercel.app";
const launch = {
  "bundled-headless": { headless: true },
  "chrome-headless": { headless: true, channel: "chrome" },
  "chrome-headed": { headless: false, channel: "chrome", args: ["--disable-blink-features=AutomationControlled"], ignoreDefaultArgs: ["--enable-automation"] },
}[mode];
const browser = await chromium.launch(launch);
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const appCheck = [];
const routes = [];
page.on("response", (r) => {
  const u = r.url();
  if (/firebaseappcheck|appcheck/i.test(u)) appCheck.push({ status: r.status(), endpoint: u.replace(/\?.*$/, "").replace(/projects\/[^/]+/, "projects/<id>").split("/").slice(-1)[0] });
  if (/firebasevertexai|generativelanguage|aiplatform|firebaseml/i.test(u)) appCheck.push({ status: r.status(), endpoint: "ai-logic:" + u.replace(/\?.*$/, "").split("/").slice(-1)[0] });
});
page.on("console", (m) => { if (m.text().startsWith("[LiveCart route]")) routes.push(m.text()); });
await page.route("**/api/classify", (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"ok":false,"error":"unavailable","fallback":true}' }));
await page.goto(`${base}/#/show-card`);
await page.locator("#live-comment").waitFor({ timeout: 30000 });
await page.waitForTimeout(4000); // let reCAPTCHA Enterprise load
await page.fill("#live-comment", "Is the Jacket wool?");
await page.press("#live-comment", "Enter");
const badge = page.getByTestId("source-badge").first();
await badge.waitFor({ timeout: 40000 });
const result = {
  mode,
  at: new Date().toString(),
  webdriver: await page.evaluate(() => navigator.webdriver),
  badge: await badge.textContent(),
  model: await page.getByTestId("model-name").first().textContent(),
  latency: await page.getByTestId("latency").first().textContent(),
  appCheckAndAiCalls: appCheck,
  routeLog: routes,
};
console.log(JSON.stringify(result, null, 1));
await browser.close();
