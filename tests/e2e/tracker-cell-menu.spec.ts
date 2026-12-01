import { expect, test, type Page } from "@playwright/test";
import { resetLocalData, signInAs } from "./helpers";

/** Right-clicking a sheet cell: what it offers, and that each entry does what it says. */
const TRACKER = "/workspace/rmit/trackers/0000000d-0000-4000-8000-000000000001";
const cell = (page: Page, row: number, col: number) => page.locator(`tbody tr[data-r="${row}"] td[data-c="${col}"]`);
const menu = (page: Page) => page.getByTestId("cell-context-menu");

async function columnIndex(page: Page, name: string): Promise<number> {
  const index = await page.evaluate((n) => {
    const hit = [...document.querySelectorAll<HTMLElement>("thead th[data-hc]")].find((th) => th.innerText.trim().toUpperCase().startsWith(n));
    return hit ? Number(hit.dataset.hc) : -1;
  }, name);
  expect(index, `column ${name}`).toBeGreaterThanOrEqual(0);
  return index;
}

test.describe("sheet cell menu", () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalData(page);
    await signInAs(page, "Admin");
    await page.goto(TRACKER);
    await expect(page.getByTestId("tracker-grid")).toBeVisible({ timeout: 20_000 });
  });

  test("names the cell, offers cell, view and row entries, and no hint text under the inserts", async ({ page }) => {
    const status = await columnIndex(page, "STATUS");
    await cell(page, 2, status).click({ button: "right" });
    await expect(menu(page)).toBeVisible();
    await expect(menu(page).getByText(/^[A-Z]+3$/)).toBeVisible();
    for (const entry of ["Cut", "Copy", "Paste", "Clear contents", "Fill down", "Edit cell", "Format", "Sort A → Z", "Sort Z → A", "Only rows with this value", "Insert", "Duplicate row", "Row type", "Delete row"])
      await expect(menu(page).getByRole("menuitem", { name: new RegExp(`^${entry.replace(/[→]/g, ".")}`) })).toHaveCount(1);
    await menu(page).getByRole("menuitem", { name: /^Insert/ }).hover();
    const inserts = page.getByRole("menu").last();
    await expect(inserts.getByRole("menuitem", { name: "Sheet/asset header above", exact: true })).toBeVisible();
    await expect(inserts.getByRole("menuitem", { name: "Sheet header above", exact: true })).toBeVisible();
    await expect(inserts.getByTestId("row-kind-hint")).toHaveCount(0);
  });

  test("filters to the cell's value, sorts by its column, and inserts a column beside it", async ({ page }) => {
    const status = await columnIndex(page, "STATUS");
    const value = (await cell(page, 2, status).innerText()).trim();
    await cell(page, 2, status).click({ button: "right" });
    await menu(page).getByRole("menuitem", { name: "Only rows with this value" }).click();
    await expect(page.getByTestId("filter-chip")).toContainText(value);
    const shown = await page.locator(`tbody tr[data-r] td[data-c="${status}"]`).allInnerTexts();
    expect(shown.map((t) => t.trim()).every((t) => t === value)).toBe(true);
    await page.getByLabel(/Remove filter/).click();

    await cell(page, 2, status).click({ button: "right" });
    await menu(page).getByRole("menuitem", { name: /^Sort A/ }).click();
    await expect(page.getByTestId("sort-chip")).toContainText("STATUS");
    await page.getByLabel("Remove sort").click();

    const before = await page.locator("thead th[data-hc]").count();
    await cell(page, 2, status).click({ button: "right" });
    await menu(page).getByRole("menuitem", { name: /^Insert/ }).hover();
    await page.getByRole("menuitem", { name: "Column right" }).click();
    await expect(page.locator("thead th[data-hc]")).toHaveCount(before + 1);
  });

  test("cut empties the cell, and Edit cell opens its editor", async ({ page }) => {
    const objective = await columnIndex(page, "OBJECTIVE");
    await cell(page, 2, objective).click({ button: "right" });
    await menu(page).getByRole("menuitem", { name: /^Cut/ }).click();
    await expect(cell(page, 2, objective)).toHaveText("");
    await page.getByTestId("tracker-grid").focus();
    await page.keyboard.press("Control+z");
    await expect(cell(page, 2, objective)).toHaveText("Traffic");

    await cell(page, 2, objective).click({ button: "right" });
    await menu(page).getByRole("menuitem", { name: /^Edit cell/ }).click();
    await expect(cell(page, 2, objective).locator("input")).toBeFocused();
  });
});
