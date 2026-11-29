import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// HYBRID_EXPECT_CLOUD=1 (hosted run with a live proxy) requires the first badge to be IN_CLOUD.
const expectCloud = process.env.HYBRID_EXPECT_CLOUD === "1";
const evidenceDir = join(fileURLToPath(new URL("../../docs/ux-evidence", import.meta.url)));
const BADGE = /^(ON_DEVICE|IN_CLOUD|LOCAL_RULES)$/;

async function bootVerifiedShowCard(page: Page) {
  page.on("console", (msg) => {
    if (msg.text().startsWith("[LiveCart route]")) console.log(msg.text());
  });
  await page.addInitScript(() => {
    if (window.top !== window) return;
    localStorage.clear();
    try {
      indexedDB.deleteDatabase("livecart-copilot");
    } catch {
      /* ignore */
    }
  });
  await page.goto("/#/planner");
  await expect(page.getByRole("heading", { name: "Show Planner" })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Review issues" }).click();
  await page.getByRole("button", { name: /Set to floor/ }).click();
  const toteCost = page.locator("#fix-cost-slot-03");
  await toteCost.fill("12");
  await toteCost.press("Enter");
  await expect(page.getByText("Show lot cost updated.")).toBeVisible();
  await page.getByRole("button", { name: "Verify plan" }).click();
  await expect(page.getByTestId("floor-hero")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("#hybrid-panel")).toBeVisible();
}

async function classify(page: Page, text: string) {
  const box = page.locator("#live-comment");
  await box.fill(text);
  await box.press("Enter");
}

async function runHybridFlow(page: Page, tag: string) {
  await bootVerifiedShowCard(page);
  await expect(page.getByTestId("hybrid-strip")).toBeVisible();

  await classify(page, "2 x Jacket please!");
  const firstBadge = page.getByTestId("source-badge").first();
  await expect(firstBadge).toHaveText(BADGE, { timeout: 30_000 });
  if (expectCloud) await expect(firstBadge).toHaveText("IN_CLOUD");
  await expect(page.getByTestId("model-name").first()).not.toBeEmpty();
  await expect(page.getByTestId("latency").first()).toHaveText(/\d+(\.\d)? (ms|s)$/);
  await expect(page.getByTestId("order-line").first()).toHaveText(/^2 × Jacket/);

  await classify(page, "Jane Doe, 555-123-4567, send 1 Leather Bag to 12 Example St");
  await expect(page.getByTestId("pii-chip").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("hybrid-feed")).not.toContainText("555-123-4567");

  await page.getByRole("button", { name: "Replay sample comments" }).click();
  await expect(page.getByTestId("feed-item")).toHaveCount(8, { timeout: 45_000 });
  await expect(page.getByTestId("counters")).toContainText("questions");

  await page.getByRole("button", { name: /End sale/ }).click();
  const sheet = page.getByTestId("order-sheet");
  await expect(sheet).toBeVisible({ timeout: 30_000 });
  await expect(sheet).toContainText("× Jacket");
  const sheetText = (await sheet.locator("pre").first().textContent()) ?? "";
  for (const line of sheetText.split("\n")) expect((line.match(/×/g) ?? []).length).toBeLessThanOrEqual(1);

  mkdirSync(evidenceDir, { recursive: true });
  await page.locator("#hybrid-panel").scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(evidenceDir, `HYBRID-feed-${tag}.png`), fullPage: false });
  await page.locator("#hybrid-panel").screenshot({ path: join(evidenceDir, `HYBRID-feed-${tag}-panel.png`) });
}

test.describe("Hybrid AI live feed at 390px", () => {
  test("HYBRID-FEED-390 badge, model, latency, PII chip, orders, order sheet", async ({ page }) => {
    test.setTimeout(150_000);
    await runHybridFlow(page, "390");
  });
});

test.describe("Hybrid AI live feed at 1280px", () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
  test("HYBRID-FEED-1280 two-column Show Card with the live feed", async ({ page }) => {
    test.setTimeout(150_000);
    await runHybridFlow(page, "1280");
    const panel = await page.locator("#hybrid-panel").boundingBox();
    const hero = await page.getByTestId("floor-hero").boundingBox();
    expect(panel && hero && panel.x > hero.x + 200).toBeTruthy();
  });
});
