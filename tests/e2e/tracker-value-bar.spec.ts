import { expect, test, type Page } from "@playwright/test";
import { resetLocalData, signInAs } from "./helpers";

/**
 * The value bar above a sheet: the picked cell's value, edited the way its
 * column is (a field, the dropdown's chips, a calendar), and a band's name.
 * Each change is read back from the cell, and the first after a reload.
 */
const TRACKER = "/workspace/rmit/spreadsheets/0000000d-0000-4000-8000-000000000001";

const cell = (page: Page, row: number, col: number) => page.locator(`tbody tr[data-r="${row}"] td[data-c="${col}"]`);
const bar = (page: Page) => page.getByTestId("cell-value-bar");

async function saved(page: Page) {
  await expect(page.getByText(/Unsaved changes|Saving…/)).toHaveCount(0, { timeout: 15_000 });
}

/** The index of a column by its header's text. */
async function columnIndex(page: Page, name: string): Promise<number> {
  const index = await page.evaluate((n) => {
    const heads = [...document.querySelectorAll<HTMLElement>("thead th[data-hc]")];
    const hit = heads.find((th) => th.innerText.trim().toUpperCase().startsWith(n));
    return hit ? Number(hit.dataset.hc) : -1;
  }, name);
  expect(index, `column ${name}`).toBeGreaterThanOrEqual(0);
  return index;
}

test.describe("sheet value bar", () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalData(page);
    await signInAs(page, "Admin");
    await page.goto(TRACKER);
    await expect(page.getByTestId("tracker-grid")).toBeVisible({ timeout: 20_000 });
  });

  test("shows the picked cell and edits text, a dropdown and a date the column's way", async ({ page }) => {
    await expect(bar(page)).toContainText("Pick a cell");

    // Text: typed in the bar, kept on Enter, and the keys go back to the grid.
    const objective = await columnIndex(page, "OBJECTIVE");
    await cell(page, 2, objective).click();
    await expect(page.getByTestId("cell-value-address")).toHaveText(/^[A-Z]+3$/);
    await expect(bar(page)).toHaveAttribute("data-type", "text");
    const input = page.getByTestId("cell-value-input");
    await expect(input).toHaveValue("Traffic");
    await input.fill("Brand lift");
    await input.press("Enter");
    await expect(cell(page, 2, objective)).toHaveText("Brand lift");
    await expect(page.getByTestId("tracker-grid")).toBeFocused();

    // A dropdown: the column's chips, one picked.
    const status = await columnIndex(page, "STATUS");
    await cell(page, 2, status).click();
    await expect(bar(page)).toHaveAttribute("data-type", "list");
    await page.getByTestId("cell-value-list").click();
    await bar(page).getByRole("option", { name: "COMPLETED" }).click();
    await expect(cell(page, 2, status)).toHaveText("COMPLETED");

    // A date: a calendar, not a typed string.
    const deadline = await columnIndex(page, "MATERIAL DEADLINE");
    await cell(page, 2, deadline).click();
    await expect(bar(page)).toHaveAttribute("data-type", "date");
    await page.getByTestId("cell-value-date").click();
    await page.getByTestId("date-picker").getByRole("button", { name: "Tomorrow" }).click();
    const tomorrow = await page.evaluate(() => {
      const d = new Date(Date.now() + 86_400_000);
      return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
    });
    await expect(cell(page, 2, deadline)).toHaveText(tomorrow);
    await expect(page.getByTestId("date-picker")).toHaveCount(0);

    await saved(page);
    await page.reload();
    await expect(cell(page, 2, objective)).toHaveText("Brand lift", { timeout: 20_000 });
    await expect(cell(page, 2, status)).toHaveText("COMPLETED");
  });

  test("a value typed and left by picking another cell lands on the cell it was typed for", async ({ page }) => {
    const objective = await columnIndex(page, "OBJECTIVE");
    await cell(page, 2, objective).click();
    await page.getByTestId("cell-value-input").fill("Typed here");
    await cell(page, 8, objective).click();
    await expect(cell(page, 2, objective)).toHaveText("Typed here");
    await expect(cell(page, 8, objective)).toHaveText("Traffic");
    await expect(page.getByTestId("cell-value-input")).toHaveValue("Traffic");
  });

  test("Escape puts the value back, and a band row's name is edited from the bar", async ({ page }) => {
    const objective = await columnIndex(page, "OBJECTIVE");
    await cell(page, 2, objective).click();
    const input = page.getByTestId("cell-value-input");
    await input.fill("Not kept");
    await input.press("Escape");
    await expect(input).toHaveValue("Traffic");
    await expect(cell(page, 2, objective)).toHaveText("Traffic");

    // A sheet header's text sits in its first cell, merged across the row: edited as text.
    await page.locator('tbody tr[data-r="1"] td:not([role=rowheader])').first().click();
    await expect(bar(page)).toHaveAttribute("data-type", "text");
    const name = page.getByTestId("cell-value-input");
    await expect(name).toHaveValue("Display");
    await name.fill("Display ads");
    await name.press("Enter");
    await expect(page.locator('tbody tr[data-r="1"]')).toContainText("Display ads");
    // A sheet/asset header is one cell across the row, with its label.
    await page.locator('tbody tr[data-r="0"] td:not([role=rowheader])').first().click();
    await expect(bar(page)).toHaveAttribute("data-type", "band");
    await expect(page.getByLabel("Sheet/asset header", { exact: true })).toBeVisible();
  });

  test("several cells: one shared value, Multiple values overridden in one go, and mixed types left alone", async ({ page }) => {
    const status = await columnIndex(page, "STATUS");
    const objective = await columnIndex(page, "OBJECTIVE");

    // Empty cells of one column share one value: nothing.
    await cell(page, 3, status).click();
    await cell(page, 5, status).click({ modifiers: ["Shift"] });
    await expect(page.getByTestId("cell-value-address")).toHaveText(/^[A-Z]+4:[A-Z]+6$/);
    await expect(page.getByTestId("cell-value-label")).toContainText("3 cells");
    await expect(bar(page)).not.toHaveAttribute("data-mixed", "true");
    await expect(page.getByTestId("cell-value-list")).toContainText("Choose");

    // Rows 3 to 9 of STATUS hold different values: one pick overrides them all, in one undo.
    const before = [await cell(page, 2, status).innerText(), await cell(page, 8, status).innerText()].map((t) => t.trim());
    expect(before[0]).not.toBe(before[1]);
    await cell(page, 2, status).click();
    await cell(page, 8, status).click({ modifiers: ["Shift"] });
    await expect(bar(page)).toHaveAttribute("data-mixed", "true");
    await expect(page.getByTestId("cell-value-list")).toContainText("Multiple values");
    await page.getByTestId("cell-value-list").click();
    await bar(page).getByRole("option", { name: "COMPLETED" }).click();
    for (let r = 2; r <= 8; r++) await expect(cell(page, r, status)).toHaveText("COMPLETED");
    await page.keyboard.press("Control+z");
    await expect(cell(page, 2, status)).toHaveText(before[0]!);
    await expect(cell(page, 8, status)).toHaveText(before[1]!);
    await expect(cell(page, 4, status)).toHaveText("");

    // Text and dropdown columns together: shown, not editable.
    await cell(page, 2, objective).click();
    await cell(page, 2, status).click({ modifiers: ["Shift"] });
    await expect(bar(page)).toHaveAttribute("data-type", "mixed");
    await expect(page.getByTestId("cell-value-mixed-types")).toContainText("Multiple values");
    await expect(page.getByTestId("cell-value-input")).toHaveCount(0);
    await expect(page.getByTestId("cell-value-list")).toHaveCount(0);
  });
  test("the Row type button says what the picked rows are, and its menu ticks it", async ({ page }) => {
    const objective = await columnIndex(page, "OBJECTIVE");
    const kindButton = page.getByTestId("row-type-button");
    const heading = page.locator('tbody tr[data-r="0"] td:not([role=rowheader])').first();

    await cell(page, 2, objective).click();
    await expect(kindButton).toHaveText(/Data row/);
    await heading.click();
    await expect(kindButton).toHaveText(/Sheet\/asset header/);
    await expect(bar(page)).toContainText("Sheet/asset header");

    // Rows 1 to 3: a sheet/asset header, a sheet header and a data row.
    await cell(page, 2, objective).click({ modifiers: ["Shift"] });
    await expect(kindButton).toHaveText(/Mixed rows/);
    await kindButton.click();
    await expect(page.getByTestId("row-type-data")).toHaveAttribute("data-current", "true");
    await expect(page.getByTestId("row-type-section")).toHaveAttribute("data-current", "true");
    await expect(page.getByTestId("row-type-subsection")).toHaveAttribute("data-current", "true");
    // Each type says what it does in the Assets tab.
    await expect(page.getByTestId("row-type-data")).toContainText("An asset in the Assets tab");
    await expect(page.getByTestId("row-type-section")).toContainText("Names a group in the Assets tab");
    await expect(page.getByTestId("row-type-subsection")).toContainText("Shows in the sheet only");
    await page.keyboard.press("Escape");

    // A data row made a sheet header: the button follows, and the row keeps its cells.
    await cell(page, 3, objective).click();
    await kindButton.click();
    await page.getByTestId("row-type-subsection").click();
    // It has values: asked whether to re-format it (v0.192.0); left as is.
    await page.getByTestId("confirm-dialog").getByTestId("confirm-secondary").click();
    await expect(page.locator('tbody tr[data-r="3"]')).toHaveAttribute("data-kind", "subsection");
    await page.locator('tbody tr[data-r="3"] td:not([role=rowheader])').first().click();
    await expect(kindButton).toHaveText(/^\s*Sheet header/);
  });
});
