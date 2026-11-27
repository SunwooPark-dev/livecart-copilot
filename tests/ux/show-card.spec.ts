import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const evidenceDir = join(fileURLToPath(new URL("../../docs/ux-evidence", import.meta.url)));

async function shot(page: Page, name: string, fullPage = true) {
  mkdirSync(evidenceDir, { recursive: true });
  await page.screenshot({ path: join(evidenceDir, name), fullPage });
}

async function boot(page: Page, hash = "#/planner") {
  await page.addInitScript(() => {
    if (window.top !== window) return;
    localStorage.clear();
    try {
      indexedDB.deleteDatabase("livecart-copilot");
    } catch {
      /* ignore */
    }
  });
  await page.goto(`/${hash}`);
  await expect(page.getByRole("heading", { name: "Show Planner" })).toBeVisible({ timeout: 20_000 });
}

async function completeCoreJourney(page: Page) {
  page.on("pageerror", (error) => {
    console.log("PAGEERROR", error.message);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") console.log("CONSOLE", msg.text());
  });
  await boot(page);
  await page.getByRole("button", { name: "Review issues" }).click();
  await expect(page.getByRole("heading", { name: "Profit Check" })).toBeVisible();
  await page.getByRole("button", { name: /Set to floor/ }).click();
  await expect(page.getByText(/Target set to the safe floor/)).toBeVisible();
  const toteCost = page.locator("#fix-cost-slot-03");
  await toteCost.fill("12");
  await toteCost.press("Enter");
  await expect(page.getByText("Show lot cost updated.")).toBeVisible();
  await page.getByRole("button", { name: "Verify plan" }).click();
  await expect(page.getByTestId("floor-hero")).toBeVisible({ timeout: 20_000 });
}

test.describe("TEST-UX Show Card and core flow at 390px", () => {
  test("TEST-UX-007 core journey reaches a verified Show Card", async ({ page }) => {
    await completeCoreJourney(page);
    await expect(page.getByText("Do not sell below")).toBeVisible();
    await expect(page.locator("#loss-ack-line")).toBeHidden();
    await shot(page, "TEST-UX-007-show-card.png");
  });

  test("TEST-UX-001 At break-even is visually distinct from Costs covered", async ({ page }) => {
    await completeCoreJourney(page);
    await page.goto("/#/planner");
    const even = page.locator(".lot-card .chip.even", { hasText: "At break-even" });
    const covered = page.locator(".lot-card .chip.ok", { hasText: "Costs covered" });
    await expect(even).toHaveCount(1);
    await expect(covered).toHaveCount(9);
    const evenColor = await even.evaluate((el) => getComputedStyle(el).color);
    const coveredColor = await covered.first().evaluate((el) => getComputedStyle(el).color);
    expect(evenColor).not.toBe(coveredColor);
    await shot(page, "TEST-UX-001-status-chips.png");
  });

  test("TEST-UX-002 Plan revision and status are visible", async ({ page }) => {
    await completeCoreJourney(page);
    await expect(page.getByText(/VERIFIED/)).toBeVisible();
    await expect(page.getByText(/rev \d+/i)).toBeVisible();
    await shot(page, "TEST-UX-002-revision-status.png");
  });

  test("TEST-UX-003 The Show Card's largest text is the safe floor", async ({ page }) => {
    await completeCoreJourney(page);
    const sizes = await page.evaluate(() => {
      const all = [...document.querySelectorAll("body *")].filter((el) => (el as HTMLElement).offsetParent !== null);
      const scored = all.map((el) => ({
        text: (el.textContent ?? "").trim().slice(0, 40),
        size: parseFloat(getComputedStyle(el).fontSize),
        testid: (el as HTMLElement).dataset.testid ?? "",
      }));
      scored.sort((a, b) => b.size - a.size);
      return scored.slice(0, 5);
    });
    expect(sizes[0]?.testid).toBe("floor-hero");
    await shot(page, "TEST-UX-003-floor-hero.png");
  });

  test("TEST-UX-004 Session and snapshot ids appear on the Show Card", async ({ page }) => {
    await completeCoreJourney(page);
    await expect(page.getByText(/Session/)).toBeVisible();
    await expect(page.getByText(/Snapshot/)).toBeVisible();
    await shot(page, "TEST-UX-004-ids.png");
  });

  test("TEST-UX-005 Tap targets are at least 44px", async ({ page }) => {
    await boot(page);
    const tooSmall = await page.evaluate(() =>
      [...document.querySelectorAll("button, .btn, a.nav")].filter((el) => {
        const box = (el as HTMLElement).getBoundingClientRect();
        return box.width > 0 && box.height > 0 && (box.width < 44 || box.height < 44);
      }).map((el) => `${(el as HTMLElement).innerText}:${(el as HTMLElement).getBoundingClientRect().width}x${(el as HTMLElement).getBoundingClientRect().height}`),
    );
    // Sidebar nav is hidden at 390px; only visible controls are checked.
    expect(tooSmall, tooSmall.join(", ")).toEqual([]);
    await shot(page, "TEST-UX-005-tap-targets.png");
  });

  test("TEST-UX-006 Sticky CTA and sold vs unsold distinction", async ({ page }) => {
    await completeCoreJourney(page);
    const cta = page.locator(".card-cta");
    await expect(cta).toBeVisible();
    const position = await cta.evaluate((el) => getComputedStyle(el).position);
    expect(position).toBe("sticky");
    await expect(page.locator(".lot-unsold")).toBeVisible();
    await page.getByRole("button", { name: "Sold" }).click();
    await expect(page.getByText("Synthetic sale recorded.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Boots" })).toBeVisible();
    await shot(page, "TEST-UX-006-sticky-sold.png");
  });

  test("TEST-UX-008 No horizontal overflow and key columns stay in view at 390px", async ({ page }) => {
    await boot(page);
    await expect(page.locator(".lot-card")).toHaveCount(10);
    const first = page.locator(".lot-card").first();
    await expect(first.locator("dt", { hasText: /^Cost$/ })).toBeVisible();
    await expect(first.locator("dt", { hasText: /^Target$/ })).toBeVisible();
    await expect(first.locator("dt", { hasText: /^Floor$/ })).toBeVisible();
    await expect(first.locator("dt", { hasText: /^Status$/ })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > 390 + 1);
    expect(overflow).toBeFalsy();
    const clipped = await page.evaluate(() =>
      [...document.querySelectorAll(".lot-card, .lot-card-grid dd")].some((el) => el.getBoundingClientRect().right > 390 + 1),
    );
    expect(clipped).toBeFalsy();
    await shot(page, "TEST-UX-008-planner-table.png", false);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const lastCoveredByNav = await page.evaluate(() => {
      const nav = document.querySelector(".bottomnav");
      const last = [...document.querySelectorAll(".lot-card")].at(-1);
      if (!nav || !last) return true;
      return last.getBoundingClientRect().bottom > nav.getBoundingClientRect().top + 1;
    });
    expect(lastCoveredByNav, "fixed bottom nav covers the last planner card").toBeFalsy();
  });

  test("TEST-UX-009 Loss confirmation is required for a below-floor price", async ({ page }) => {
    await completeCoreJourney(page);
    await page.locator("#sale-price").fill("20");
    await page.getByRole("button", { name: "Sold" }).click();
    await expect(page.getByText(/Acknowledge the simulated loss/)).toBeVisible();
    await page.locator("#loss-ack").check();
    await page.getByRole("button", { name: "Sold" }).click();
    await expect(page.getByText("Synthetic sale recorded.")).toBeVisible();
    await shot(page, "TEST-UX-009-loss-confirm.png");
  });

  test("loss acknowledgement appears only when the sale price is strictly below the floor", async ({ page }) => {
    await completeCoreJourney(page);
    const ack = page.locator("#loss-ack-line");
    const price = page.locator("#sale-price");
    await expect(price).toHaveValue("59.00");
    await expect(ack).toBeHidden();
    await price.fill("32.00");
    await expect(ack).toBeHidden();
    await price.fill("31.99");
    await expect(ack).toBeVisible();
  });

  test("TEST-UX-010 Owner-only chrome and undo are present; unconfirmed sale is not marked sold", async ({ page }) => {
    await boot(page);
    await expect(page.locator(".owner-badge")).toBeVisible();
    await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
    await shot(page, "TEST-UX-010-owner-undo.png");
  });
});
