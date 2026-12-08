import { expect, test, type Page } from "@playwright/test";
import { resetLocalData, signInAs } from "./helpers";

/**
 * A tracker sheet as a task's deliverables, end to end: link a sheet to a task
 * from the tracker, see its rows as the task's assets, tick one off on the
 * task and find it ticked in the sheet, then link from the task's side, and
 * use a People column.
 */
const TRACKER = "/workspace/rmit/spreadsheets/0000000d-0000-4000-8000-000000000001";

async function openTracker(page: Page) {
  await page.goto(TRACKER);
  await expect(page.getByTestId("tracker-grid")).toBeVisible({ timeout: 20_000 });
}

test.describe("tracker sheets as task assets", () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalData(page);
    await signInAs(page, "Admin");
  });

  test("a sheet links to a task, its rows become the task's assets, and ticking one on the task ticks the sheet", async ({ page }) => {
    await openTracker(page);
    const completedBefore = await page.getByRole("gridcell", { name: "STATUS: COMPLETED" }).count();
    await page.getByTestId("task-assets-button").click();
    const dialog = page.getByTestId("task-assets-dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByTestId("task-assets-search").fill("a");
    const hit = dialog.getByTestId("task-assets-hits").getByRole("button").first();
    await expect(hit).toBeVisible({ timeout: 15_000 });
    const taskName = ((await hit.locator("span").first().innerText()).replace(/^[A-Z]+_\d+\s+/, "")).trim();
    await hit.click();
    await expect(dialog.getByTestId("task-assets-task")).toContainText(taskName);

    // Name each asset by the Format column, and count a row as done when its status is COMPLETED.
    await dialog.getByTestId("map-name").click();
    await page.getByRole("option", { name: "Format", exact: true }).click();
    await dialog.getByTestId("map-done").click();
    await page.getByRole("option", { name: "STATUS", exact: true }).click();
    // Only COMPLETED counts as done, so ticking on the task writes exactly that.
    const chips = dialog.getByLabel("Choices that count as done").getByRole("button");
    for (let i = 0; i < (await chips.count()); i++) {
      const chip = chips.nth(i);
      const want = (await chip.innerText()).trim() === "COMPLETED";
      if ((await chip.getAttribute("aria-pressed")) === "true" ? !want : want) await chip.click();
    }
    await expect(dialog.getByTestId("task-assets-preview")).toContainText(/\d+ assets?/);
    const preview = await dialog.getByTestId("task-assets-preview").innerText();
    const count = Number(preview.match(/(\d+) assets?/)![1]);
    expect(count).toBeGreaterThan(0);
    await dialog.getByTestId("task-assets-save").click();
    await expect(dialog).toBeHidden();

    const bar = page.getByTestId("linked-sheet-bar");
    await expect(bar).toContainText(taskName);
    await expect(bar).toContainText(`${count} asset`);
    await expect(page.getByTestId("sheet-tab").first().getByLabel("Holds a task's assets")).toBeVisible();
    await expect(page.getByTestId("asset-role-mark").first()).toBeVisible();

    // The task shows the rows as its assets.
    await bar.getByRole("link", { name: new RegExp(taskName.slice(0, 20).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).click();
    const panel = page.getByTestId("item-panel");
    await expect(panel).toBeVisible({ timeout: 20_000 });
    await panel.getByRole("tab", { name: /Assets/ }).click();
    const section = panel.getByTestId("tracker-sheet-section");
    await expect(section).toBeVisible();
    await expect(section.getByTestId("tracker-sheet-line")).toHaveCount(count);

    // Tick the first open one on the task…
    const doneBefore = await section.getByRole("checkbox", { checked: true }).count();
    await section.getByRole("checkbox", { checked: false }).first().click();
    await expect(section.getByRole("checkbox", { checked: true })).toHaveCount(doneBefore + 1, { timeout: 10_000 });

    // …and the sheet has one more COMPLETED row.
    await section.getByTestId("open-tracker-sheet").click();
    await expect(page.getByTestId("tracker-grid")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("gridcell", { name: "STATUS: COMPLETED" })).toHaveCount(completedBefore + 1);
  });

  test("a sheet can be cleared as it is linked: its rows go after a warning, its columns stay (v0.202.4)", async ({ page }) => {
    await openTracker(page);
    const rowsBefore = await page.locator("tbody tr").count();
    expect(rowsBefore).toBeGreaterThan(1);
    await page.getByTestId("task-assets-button").click();
    const dialog = page.getByTestId("task-assets-dialog");
    await dialog.getByTestId("task-assets-search").fill("a");
    await dialog.getByTestId("task-assets-hits").getByRole("button").first().click();
    await dialog.getByTestId("map-name").click();
    await page.getByRole("option", { name: "Format", exact: true }).click();

    // Off by default; on, the row choices give way and the sheet starts with no assets.
    const clear = dialog.getByTestId("task-assets-clear-switch");
    await expect(clear).toHaveAttribute("aria-checked", "false");
    await expect(dialog.getByTestId("task-assets-sheet")).toBeVisible();
    await clear.click();
    await expect(dialog.getByTestId("task-assets-sheet")).toHaveCount(0);
    await expect(dialog.getByTestId("task-assets-preview")).toContainText("Starts with no assets");
    await expect(dialog.getByTestId("task-assets-save")).toHaveText(/Clear and use for this task/);

    // It asks first, and Cancel clears nothing.
    await dialog.getByTestId("task-assets-save").click();
    const ask = page.getByRole("alertdialog");
    await expect(ask).toContainText("can't be brought back");
    await ask.getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator("tbody tr")).toHaveCount(rowsBefore);

    await dialog.getByTestId("task-assets-save").click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Clear and use" }).click();
    const bar = page.getByTestId("linked-sheet-bar");
    await expect(bar).toBeVisible({ timeout: 10_000 });
    await expect(page.locator("tbody tr")).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator("thead th").filter({ hasText: /^Format$/ })).toBeVisible();
    await expect(bar).toContainText(/0 assets|No assets/);
  });

  test("Done can count a tick, done words, your own words or any text, and the choice is kept (v0.208.0)", async ({ page }) => {
    await openTracker(page);
    const ctaAt = await page.locator("thead th").filter({ hasText: /^CTA$/ }).evaluate((th) => [...th.parentElement!.children].indexOf(th));
    // The first data row with a CTA (a heading row spans the sheet and has none).
    const firstCta = await page.getByTestId("tracker-grid").evaluate((grid, at) => [...grid.querySelectorAll("tbody tr")].map((tr) => (tr.children[at] as HTMLElement | undefined)?.innerText.trim() ?? "").find((t) => t.length > 0) ?? "", ctaAt);
    expect(firstCta).not.toBe("");
    await page.getByTestId("task-assets-button").click();
    const dialog = page.getByTestId("task-assets-dialog");
    await dialog.getByTestId("task-assets-search").fill("a");
    await dialog.getByTestId("task-assets-hits").getByRole("button").first().click();
    await dialog.getByTestId("map-name").click();
    await page.getByRole("option", { name: "Format", exact: true }).click();
    // Done read from a text column, CTA.
    await dialog.getByTestId("map-done").click();
    await page.getByRole("option", { name: "CTA", exact: true }).click();
    const preview = dialog.getByTestId("task-assets-preview");
    const count = async () => Number(((await preview.innerText()).match(/(\d+) assets?/) ?? [, "0"])[1]);
    const doneCount = async () => Number(((await preview.innerText()).match(/(\d+) done/) ?? [, "0"])[1]);
    await expect(dialog.getByTestId("map-done-rule")).toBeVisible();
    // Not empty: every asset with a CTA is done. Done words: no CTA is a done word.
    expect(await count()).toBeGreaterThan(0);
    await dialog.getByTestId("map-done-rule-filled").click();
    await expect.poll(doneCount).toBeGreaterThan(0);
    await dialog.getByTestId("map-done-rule-words").click();
    await expect.poll(doneCount).toBe(0);
    // Your own words: one CTA named, the rows with it count.
    await dialog.getByTestId("map-done-rule-values").click();
    await dialog.getByTestId("map-done-words").fill(firstCta);
    await dialog.getByTestId("map-done-words").blur();
    await expect.poll(doneCount).toBeGreaterThan(0);
    // Kept: saved, then reopened from the sheet's settings.
    await dialog.getByTestId("map-done-rule-filled").click();
    await dialog.getByTestId("task-assets-save").click();
    await expect(dialog).toBeHidden();
    await page.getByTestId("linked-sheet-settings").click();
    await expect(page.getByTestId("task-assets-dialog").getByTestId("map-done-rule-filled")).toHaveAttribute("aria-checked", "true");
  });

  test("editing the sheet changes the task's assets, and unlinking takes them off", async ({ page }) => {
    await openTracker(page);
    await page.getByTestId("task-assets-button").click();
    const dialog = page.getByTestId("task-assets-dialog");
    await dialog.getByTestId("task-assets-search").fill("a");
    await dialog.getByTestId("task-assets-hits").getByRole("button").first().click();
    await dialog.getByTestId("map-name").click();
    await page.getByRole("option", { name: "Format", exact: true }).click();
    await dialog.getByTestId("task-assets-save").click();
    const bar = page.getByTestId("linked-sheet-bar");
    await expect(bar).toContainText(/\d+ assets?/, { timeout: 10_000 });
    const before = Number((await bar.innerText()).match(/(\d+) assets?/)![1]);

    // A new row with a Format becomes one more asset.
    await page.getByTestId("add-rows").click();
    const formatHeader = page.locator("thead th").filter({ hasText: /^Format$/ });
    const formatIndex = await formatHeader.evaluate((th) => [...th.parentElement!.children].indexOf(th));
    const lastRow = page.locator("tbody tr").last();
    await lastRow.locator("td").nth(formatIndex).dblclick();
    await page.keyboard.type("Billboard 48 sheet");
    await page.keyboard.press("Enter");
    await expect(bar).toContainText(`${before + 1} assets`, { timeout: 10_000 });

    await page.getByTestId("linked-sheet-settings").click();
    await page.getByTestId("task-assets-unlink").click();
    // Unlinking asks first (v0.136.5) and keeps the assets unless told not to: here they come off.
    const confirm = page.getByRole("alertdialog");
    await confirm.getByRole("switch").click();
    await expect(confirm.getByRole("switch")).toHaveAttribute("aria-checked", "false");
    await confirm.getByRole("button", { name: "Unlink" }).click();
    await expect(bar).toHaveCount(0);
  });

  test("a task picks a tracker sheet from its Assets tab", async ({ page }) => {
    await page.goto("/workspace/rmit/boards/rmitinerary-2026");
    await expect(page.getByTestId("board-table")).toBeVisible({ timeout: 20_000 });
    await page.locator("[data-testid=item-row]").first().getByRole("button").first().click({ trial: true }).catch(() => undefined);
    await page.locator("[data-testid=item-row] [data-testid=item-name]").first().click();
    const panel = page.getByTestId("item-panel");
    await expect(panel).toBeVisible({ timeout: 20_000 });
    await panel.getByRole("tab", { name: /Assets/ }).click();
    await panel.getByTestId("use-tracker-sheet").click();
    await page.getByTestId("pick-sheet-dialog").getByTestId("pick-sheet").first().click();
    const dialog = page.getByTestId("task-assets-dialog");
    await expect(dialog.getByTestId("task-assets-task")).toBeVisible();
    await dialog.getByTestId("map-name").click();
    // The first free sheet is whichever the picker lists first (team's own first, v0.135.2): name the assets from its first column.
    const options = page.getByRole("option");
    await expect(options.nth(2)).toBeVisible();
    await options.nth(2).click();
    await dialog.getByTestId("task-assets-save").click();
    await expect(panel.getByTestId("tracker-sheet-section")).toBeVisible({ timeout: 10_000 });
    await expect(panel.getByTestId("tracker-sheet-line").first()).toBeVisible();
  });

  test("a People column picks members, shows their names and is searchable", async ({ page }) => {
    await openTracker(page);
    await page.getByTestId("toolbar-insert-column").click();
    const header = page.locator("thead th[scope=col]").filter({ hasText: /^Column \d+$/ }).last();
    const name = (await header.innerText()).trim();
    await header.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Column type" }).click();
    await page.getByRole("menuitem", { name: "People" }).click();
    const index = await header.evaluate((th) => [...th.parentElement!.children].indexOf(th));
    const cell = page.locator("tbody tr").nth(2).locator("td").nth(index);
    await cell.dblclick();
    const picker = page.getByTestId("people-picker");
    await picker.getByRole("textbox").fill("Emily");
    await picker.getByRole("option").first().click();
    await picker.getByTestId("people-picker-done").click();
    await expect(cell).toContainText("Emily Carter");
    await page.getByPlaceholder(/Search this sheet/).fill("Emily Carter");
    await expect(page.getByTestId("row-count")).toContainText("1 of");
    expect(name).toMatch(/Column/);
  });
});
