import { expect, test, type Locator, type Page } from "@playwright/test";
import { resetLocalData, signInAs } from "./helpers";

/**
 * A task whose assets are kept in a tracker sheet lists it in its overview
 * (v0.188.0): a line under the description and above the columns, with the
 * tracker and sheet, the assets and how many are done, and a way there. The
 * same in the side panel, the wide panel and the pop-up.
 */
const TRACKER = "/workspace/rmit/spreadsheets/0000000d-0000-4000-8000-000000000001";

/** Links the demo sheet to the first task found; its address. */
async function linkTask(page: Page): Promise<string> {
  await page.getByTestId("task-assets-button").click();
  const dialog = page.getByTestId("task-assets-dialog");
  await dialog.getByTestId("task-assets-search").fill("a");
  const hit = dialog.getByTestId("task-assets-hits").getByRole("button").first();
  await expect(hit).toBeVisible({ timeout: 15_000 });
  await hit.click();
  await dialog.getByTestId("map-name").click();
  await page.getByRole("option", { name: "Format", exact: true }).click();
  await dialog.getByTestId("task-assets-save").click();
  await expect(dialog).toBeHidden();
  const href = await page.getByTestId("linked-sheet-bar").getByRole("link").first().getAttribute("href");
  expect(href).toBeTruthy();
  return href!;
}

/** The section sits above the columns. */
async function expectAboveColumns(scope: Locator) {
  const section = await scope.getByTestId("item-trackers").boundingBox();
  const fields = await scope.getByTestId("panel-fields").boundingBox();
  expect(section && fields && section.y + section.height <= fields.y).toBe(true);
  // Small: one line, not a sheet.
  expect(section!.height).toBeLessThan(110);
}

test.describe("a task's trackers in its overview", () => {
  test.describe.configure({ timeout: 180_000 });

  test("listed above the columns in the side panel, the wide panel and the pop-up, and it opens the sheet", async ({ page }) => {
    await resetLocalData(page);
    await signInAs(page, "Admin");
    await page.goto(TRACKER);
    await expect(page.getByTestId("tracker-grid")).toBeVisible({ timeout: 20_000 });
    const href = await linkTask(page);
    await page.goto(href);

    const panel = page.getByTestId("item-panel");
    await expect(panel).toBeVisible({ timeout: 20_000 });
    await panel.getByRole("tab", { name: "Overview" }).click();
    const section = panel.getByTestId("item-trackers");
    await expect(section).toBeVisible({ timeout: 15_000 });
    await expect(section.getByRole("heading", { name: /^Linked spreadsheets/ })).toBeVisible();
    // No Spreadsheets tab: the overview says it.
    await expect(panel.getByRole("tab", { name: /Spreadsheets/ })).toHaveCount(0);
    await expect(section.getByTestId("item-tracker-line")).toHaveCount(1);
    await expect(section.getByTestId("item-tracker-name")).toContainText("Domestic Campaigns");
    await expect(section.getByTestId("item-tracker-name")).toContainText("› Sem 1 2027");
    await expect(section.getByTestId("item-tracker-info")).toHaveText(/^\d+ assets? · \d+ done · edited /);
    await expectAboveColumns(panel);

    // Wide: in the overview on the left.
    await panel.locator('[aria-label="Panel width"]').evaluate((el) => (el as HTMLElement).focus());
    await page.keyboard.press("ArrowLeft");
    await expect(panel).toHaveAttribute("data-panel-size", "wide");
    await panel.getByRole("tab", { name: "Overview" }).click();
    await expect(panel.getByTestId("item-trackers")).toBeVisible();
    await expectAboveColumns(panel);
    await panel.locator('[aria-label="Panel width"]').evaluate((el) => (el as HTMLElement).focus());
    await page.keyboard.press("ArrowRight");

    // Pop-up: in the overview column.
    await page.getByTestId("panel-menu").click();
    await page.getByTestId("panel-open-mode").click();
    const popup = page.getByTestId("item-popup");
    await expect(popup).toBeVisible({ timeout: 15_000 });
    const side = popup.getByTestId("popup-overview");
    await expect(side.getByTestId("item-trackers")).toBeVisible({ timeout: 15_000 });
    await expectAboveColumns(side);

    // The line opens the sheet.
    await side.getByTestId("item-tracker-line").click();
    await expect(page).toHaveURL(/\/spreadsheets\/0000000d-0000-4000-8000-000000000001\?sheet=/, { timeout: 15_000 });
    await expect(page.getByTestId("tracker-grid")).toBeVisible({ timeout: 20_000 });
  });

  test("a task whose assets are not in a tracker has no such section", async ({ page }) => {
    await resetLocalData(page);
    await signInAs(page, "Admin");
    await page.goto("/workspace/rmit/boards/rmitinerary-2026");
    const row = page.locator("[data-item-name]").first();
    await expect(row).toBeVisible({ timeout: 30_000 });
    await row.hover();
    await row.getByRole("button", { name: /^Open / }).first().click({ force: true });
    const view = page.getByTestId("item-panel").or(page.getByTestId("item-popup"));
    await expect(view).toBeVisible({ timeout: 15_000 });
    await expect(view.getByTestId("panel-fields")).toBeVisible({ timeout: 15_000 });
    await expect(view.getByTestId("item-trackers")).toHaveCount(0);
  });
});
