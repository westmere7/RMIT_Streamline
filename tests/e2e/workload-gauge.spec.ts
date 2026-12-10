import { expect, test, type Page } from "@playwright/test";
import { resetLocalData, signInAs } from "./helpers";

/**
 * Current workload (v0.194.0): a gauge per team or member on the dashboard's
 * Workload tab, the person's own on their profile and a small one on their
 * hover card, all the same figure, every figure adding up in its list, and the
 * ranges set in Settings → Workload.
 */
const DANH = "00000001-0000-4000-8000-000000000001";

/** The demo has no output rates; give every asset type one so tasks have hours. */
async function rateEveryType(page: Page) {
  await page.goto("/workspace/rmit/settings?section=asset-types");
  await expect(page.locator('input[aria-label$=": how many"]').first()).toBeVisible({ timeout: 30_000 });
  await page.evaluate(async () => {
    const names = [...document.querySelectorAll('input[aria-label$=": how many"]')].map((i) => i.getAttribute("aria-label")!.replace(/: how many$/, ""));
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open("rmit-streamline");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const tx = db.transaction("workspaces", "readwrite");
    const store = tx.objectStore("workspaces");
    const all = await new Promise<Array<Record<string, unknown>>>((resolve) => {
      const r = store.getAll();
      r.onsuccess = () => resolve(r.result);
    });
    const ws = all.find((w) => w.slug === "rmit")!;
    ws.assetRates = Object.fromEntries(names.map((n, i) => [n, { qty: [1, 2, 3, 4][i % 4], every: 1, per: "day" }]));
    store.put(ws);
    await new Promise((resolve) => (tx.oncomplete = resolve));
  });
}

const hours = (text: string) => Number((text.match(/([\d,.]+) h/)?.[1] ?? "NaN").replace(/,/g, ""));

test.describe("current workload", () => {
  // The figures count up when drawn; with reduced motion they are there at once to read.
  test.use({ contextOptions: { reducedMotion: "reduce" } });
  test.beforeEach(async ({ page }) => {
    await resetLocalData(page);
    await signInAs(page, "Danh");
    await rateEveryType(page);
  });

  test("the profile, the dashboard and the hover card agree, and every list adds up", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto(`/workspace/rmit/people/${DANH}`);
    const card = page.getByTestId("profile-workload");
    await expect(card).toBeVisible({ timeout: 60_000 });
    const fill = (await card.getByTestId("workload-fill").innerText()).trim();
    expect(fill).toMatch(/^\d+% capacity$/);
    // The six tiles the gauge replaced are gone; the two that ask for action stay.
    await expect(page.getByTestId("profile-figure")).toHaveCount(2);

    // All the tasks: their counted hours add up to the gauge's load.
    await card.getByTestId("workload-arc").click();
    const dialog = page.getByTestId("workload-detail");
    await expect(dialog).toBeVisible();
    const title = await dialog.getByTestId("workload-detail-hours").innerText();
    const [load, capacity] = [...title.matchAll(/([\d,.]+) h/g)].map((m) => Number(m[1]!.replace(/,/g, "")));
    expect(hours(await dialog.getByTestId("workload-task-total").innerText())).toBeCloseTo(load!, 0);
    // By task: each task's lines folded into one row, the same total, never more rows than lines.
    const lineCount = await dialog.getByTestId("workload-task-line").count();
    await dialog.getByTestId("workload-rows-tasks").click();
    await expect(dialog.getByTestId("workload-task-line")).toHaveCount(0);
    expect(await dialog.getByTestId("workload-task-row").count()).toBeLessThanOrEqual(lineCount);
    expect(hours(await dialog.getByTestId("workload-task-total").innerText())).toBeCloseTo(load!, 0);
    await dialog.getByTestId("workload-rows-lines").click();
    await expect(dialog.getByTestId("workload-task-line")).toHaveCount(lineCount);
    // The people: their hours add up to the capacity.
    await dialog.getByTestId("workload-tab-people").click();
    expect(hours(await dialog.getByTestId("workload-people-total").innerText())).toBeCloseTo(capacity!, 0);
    await page.keyboard.press("Escape");

    // The dashboard's Workload tab: teams, then members, with Danh's figure the same.
    await page.goto("/workspace/rmit/dashboard");
    await page.getByTestId("dashboard-tab-workload").click();
    await expect(page.getByTestId("dashboard-current-workload")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("workload-compare-row").first()).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("workload-mode-members").click();
    // Danh's row opens his gauge in a pop-up, with the same figure.
    await page.getByTestId("workload-compare-row").filter({ hasText: "Danh Nguyen" }).click();
    const danh = page.getByTestId("workload-subject-dialog").getByTestId("workload-card");
    await expect(danh.getByTestId("workload-fill")).toHaveText(fill);
    await page.keyboard.press("Escape");

    // The hover card's hint, from the same read.
    await page.getByTestId("workload-compare-row").filter({ hasText: "Danh Nguyen" }).getByRole("img", { name: "Danh Nguyen" }).first().hover();
    await expect(page.getByTestId("person-card-workload")).toContainText(fill, { timeout: 20_000 });

    // The tab is remembered.
    await page.reload();
    await expect(page.getByTestId("dashboard-current-workload")).toBeVisible({ timeout: 60_000 });
  });

  test("Settings → Workload refuses ranges out of order and saves new ones", async ({ page }) => {
    await page.goto("/workspace/rmit/settings?section=workload");
    const people = page.getByTestId("workload-bounds-person");
    // Busy (the third start, after Light and Steady) below Steady is refused.
    await people.getByTestId("workload-person-2").fill("30");
    await expect(page.getByTestId("workload-problem-person")).toHaveText("Each level must start above the one before it.");
    await expect(page.getByTestId("workload-save")).toBeDisabled();
    await people.getByTestId("workload-person-2").fill("60");
    // The bar's handle moves the same start: arrow keys by 1, with Shift by 5.
    await people.getByTestId("workload-handle-person-2").focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Shift+ArrowLeft");
    await expect(people.getByTestId("workload-person-2")).toHaveValue("56");
    await page.getByTestId("workload-save").click();
    await expect(page.getByText("Workload levels saved")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("workload-bounds-person").getByTestId("workload-person-2")).toHaveValue("56");
  });

  test("pop-ups close on a click outside: a person's workload list, the gauge's list, and search", async ({ page }) => {
    await page.goto("/workspace/rmit/dashboard");
    await page.getByTestId("dashboard-tab-workload").click();
    await expect(page.getByTestId("workload-compare-row").first()).toBeVisible({ timeout: 60_000 });
    await page.getByTestId("workload-mode-members").click();
    const danh = page.getByTestId("workload-compare-row").filter({ hasText: "Danh Nguyen" });
    const outside = async () => page.mouse.click(8, page.viewportSize()!.height - 8);

    // From a person's hover card.
    await danh.getByRole("img", { name: "Danh Nguyen" }).first().hover();
    await page.getByTestId("person-card-workload").click();
    await expect(page.getByTestId("workload-detail")).toBeVisible();
    await outside();
    await expect(page.getByTestId("workload-detail")).toHaveCount(0);

    // A row's pop-up, and the gauge's list inside it: each closes on a click outside.
    await danh.click();
    await expect(page.getByTestId("workload-subject-dialog")).toBeVisible();
    await page.getByTestId("workload-subject-dialog").getByTestId("workload-arc").click();
    await expect(page.getByTestId("workload-detail")).toBeVisible();
    await outside();
    await expect(page.getByTestId("workload-detail")).toHaveCount(0);
    await outside();
    await expect(page.getByTestId("workload-subject-dialog")).toHaveCount(0);

    // Search.
    await page.keyboard.press("Control+f");
    await expect(page.getByTestId("palette-input")).toBeVisible();
    await outside();
    await expect(page.getByTestId("palette-input")).toHaveCount(0);
  });

  test("teams side by side: one row each, sortable, a hover card, and a click for the gauge, members and back", async ({ page }) => {
    await page.goto("/workspace/rmit/dashboard");
    await page.getByTestId("dashboard-tab-workload").click();
    const chart = page.getByTestId("workload-compare");
    await expect(chart).toBeVisible({ timeout: 60_000 });
    const rows = chart.getByTestId("workload-compare-row");
    await expect(rows.first()).toBeVisible();
    await expect(chart.getByTestId("workload-compare-summary")).toContainText(/\d+ teams · .* of work, .* available/);
    // No gauges on the tab any more: who is carrying what sits under the chart.
    await expect(page.getByTestId("dashboard-workload-tab").getByTestId("workload-card")).toHaveCount(0);
    await expect(page.getByTestId("dashboard-workload")).toBeVisible();

    // A–Z puts them in name order.
    await chart.getByTestId("workload-compare-sort-name").click();
    const firsts = (await rows.allInnerTexts()).map((t) => t.split("\n")[0]!.trim());
    expect(firsts).toEqual([...firsts].sort((a, b) => a.localeCompare(b)));

    // Hover: the figures. Click: the team's gauge and its members; a member opens in place, Back returns.
    await rows.first().hover();
    await expect(page.getByTestId("workload-compare-tooltip")).toContainText("of capacity");
    const teamName = firsts[0]!;
    await rows.first().click();
    const dialog = page.getByTestId("workload-subject-dialog");
    await expect(dialog.getByTestId("workload-card")).toContainText(teamName);
    const member = dialog.getByTestId("workload-subject-related-row").first();
    const memberName = (await member.innerText()).split("\n")[0]!.trim();
    await member.click();
    await expect(dialog.getByTestId("workload-card")).toContainText(memberName);
    await dialog.getByTestId("workload-subject-back").click();
    await expect(dialog.getByTestId("workload-card")).toContainText(teamName);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    // Full screen: the pop-up still shows, inside the full-screen view.
    await page.getByTestId("dashboard-fullscreen").click();
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
    await rows.first().click();
    await expect(dialog).toBeVisible();
    expect(await page.evaluate(() => !!document.fullscreenElement?.querySelector('[data-testid="workload-subject-dialog"]'))).toBe(true);
  });
});
