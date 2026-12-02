import { expect, test, type Page } from "@playwright/test";
import { resetLocalData, signInAs } from "./helpers";

/** Right-clicking a sheet cell: what it offers, and that each entry does what it says. */
const TRACKER = "/workspace/rmit/spreadsheets/0000000d-0000-4000-8000-000000000001";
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

  test("Insert copied row puts the copied row back in above the row clicked", async ({ page }) => {
    const objective = await columnIndex(page, "OBJECTIVE");
    const copied = (await cell(page, 2, objective).innerText()).trim();
    const rowsBefore = await page.locator("tbody tr[data-r]").count();
    // Nothing copied yet: not offered.
    await cell(page, 5, objective).click({ button: "right" });
    await expect(menu(page).getByTestId("row-insert-copied")).toHaveCount(0);
    await page.keyboard.press("Escape");

    await cell(page, 2, objective).click({ button: "right" });
    await menu(page).getByRole("menuitem", { name: /^Copy/ }).click();
    await cell(page, 5, objective).click({ button: "right" });
    await expect(menu(page).getByTestId("row-insert-copied")).toHaveText("Insert copied row");
    await menu(page).getByTestId("row-insert-copied").click();
    await expect(page.locator("tbody tr[data-r]")).toHaveCount(rowsBefore + 1);
    await expect(cell(page, 5, objective)).toHaveText(copied);
    // Again: the same copy goes in once more.
    await cell(page, 3, objective).click({ button: "right" });
    await menu(page).getByTestId("row-insert-copied").click();
    await expect(page.locator("tbody tr[data-r]")).toHaveCount(rowsBefore + 2);
    await expect(cell(page, 3, objective)).toHaveText(copied);
  });

  test("a row with values becoming a sheet header asks: leave as is, or re-format into one label", async ({ page }) => {
    const objective = await columnIndex(page, "OBJECTIVE");
    const text = (await cell(page, 2, objective).innerText()).trim();
    const turnIntoHeader = async () => {
      await cell(page, 2, objective).click({ button: "right" });
      await menu(page).getByRole("menuitem", { name: /^Row type/ }).hover();
      await page.getByRole("menuitem", { name: /^Sheet header/ }).click();
    };
    await turnIntoHeader();
    const ask = page.getByTestId("confirm-dialog");
    await expect(ask).toContainText("Turn this row into a sheet header?");
    // Cancel changes nothing.
    await ask.getByTestId("confirm-cancel").click();
    await expect(ask).toHaveCount(0);
    await expect(page.locator('tbody tr[data-r="2"]')).not.toHaveAttribute("data-kind", "subsection");

    // Leave as is: a header, its cells where they were.
    await turnIntoHeader();
    await ask.getByTestId("confirm-secondary").click();
    await expect(cell(page, 2, objective)).toHaveText(text);
    await page.getByTestId("tracker-grid").focus();
    await page.keyboard.press("Control+z");

    // Re-format: one label across the row, the values joined.
    await turnIntoHeader();
    await ask.getByTestId("confirm-action").click();
    const first = page.locator('tbody tr[data-r="2"] td[data-c="0"]');
    await expect(first).toContainText(text);
    expect(Number(await first.getAttribute("colspan"))).toBeGreaterThan(1);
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
