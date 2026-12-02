import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { resetLocalData, signInAs } from "./helpers";

/**
 * Merged cells, the two header rows and formulas in a sheet (v0.187.0), in the
 * grid itself, and a merge on a sheet holding a task's assets read back from
 * the task's Assets tab.
 */
const TRACKER = "/workspace/rmit/spreadsheets/0000000d-0000-4000-8000-000000000001";
const cell = (page: Page, row: number, col: number) => page.locator(`tbody tr[data-r="${row}"] td[data-c="${col}"]`);
const editor = (page: Page) => page.getByTestId("cell-editor");
const letter = (col: number) => String.fromCharCode(65 + col);

async function columnIndex(page: Page, name: string): Promise<number> {
  const index = await page.evaluate((n) => {
    const hit = [...document.querySelectorAll<HTMLElement>("thead th[data-hc]")].find((th) => th.innerText.trim().toUpperCase().startsWith(n));
    return hit ? Number(hit.dataset.hc) : -1;
  }, name);
  expect(index, `column ${name}`).toBeGreaterThanOrEqual(0);
  return index;
}

/** Scrolls the grid so a column sits just right of the frozen ones (a drag by the mouse does not scroll on its own). */
async function showColumn(page: Page, col: number) {
  await page.evaluate((c) => {
    const grid = document.querySelector<HTMLElement>('[data-testid="tracker-grid"]')!;
    const heads = [...grid.querySelectorAll<HTMLElement>("thead th[data-hc]")];
    const frozen = heads.filter((th) => th.style.left !== "").reduce((sum, th) => sum + th.offsetWidth, 0);
    // Clear of the frozen columns' edge, where a drag would scroll the sheet.
    grid.scrollLeft = Math.max(0, heads[c]!.offsetLeft - 44 - frozen - 90);
  }, col);
}

async function frozenCount(page: Page): Promise<number> {
  return page.evaluate(() => [...document.querySelectorAll<HTMLElement>("thead th[data-hc]")].filter((th) => th.style.left !== "").length);
}

async function saved(page: Page) {
  await expect(page.getByText(/Unsaved changes|Saving…/)).toHaveCount(0, { timeout: 15_000 });
}

/** Types into a cell and keeps it, as a person would. */
async function type(page: Page, row: number, col: number, text: string) {
  await cell(page, row, col).click();
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

test.describe("merged cells, header rows and formulas", () => {
  test.describe.configure({ timeout: 120_000 });
  test.beforeEach(async ({ page }) => {
    await resetLocalData(page);
    await signInAs(page, "Admin");
    await page.goto(TRACKER);
    await expect(page.getByTestId("tracker-grid")).toBeVisible({ timeout: 20_000 });
  });

  test("merges across with a warning, merges down, steps past a merge, and unmerges with each row keeping the value", async ({ page }) => {
    const cta = await columnIndex(page, "CTA");
    const review = await columnIndex(page, "FILE REVIEW");

    // Across: CTA and STATIC COPY both hold text, so it asks first.
    await cell(page, 2, cta).click();
    await cell(page, 2, cta + 1).click({ modifiers: ["Shift"] });
    await page.getByRole("button", { name: "Merge cells" }).click();
    await expect(page.getByRole("alertdialog")).toContainText("1 other value is cleared");
    await page.getByRole("alertdialog").getByRole("button", { name: "Merge" }).click();
    await expect(cell(page, 2, cta)).toHaveAttribute("colspan", "2");
    await expect(cell(page, 2, cta + 1)).toHaveCount(0);
    await page.getByTestId("tracker-grid").focus();
    await page.keyboard.press("Control+z");
    await expect(cell(page, 2, cta + 1)).toHaveCount(1);

    // Down: one value over three rows, nothing lost, no question.
    for (const r of [2, 3, 4]) {
      await cell(page, r, review).click();
      await page.keyboard.press("Delete");
    }
    await type(page, 2, review, "Shared");
    await cell(page, 2, review).click();
    await cell(page, 4, review).click({ modifiers: ["Shift"] });
    await page.getByRole("button", { name: "Merge cells" }).click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(cell(page, 2, review)).toHaveAttribute("rowspan", "3");
    await expect(cell(page, 3, review)).toHaveCount(0);
    await saved(page);

    // The merge is one cell: picked whole, and Down steps past it.
    await cell(page, 2, review).click();
    await expect(page.getByTestId("cell-value-address")).toHaveText(`${letter(review)}3`);
    await expect(page.getByTestId("cell-value-input")).toHaveValue("Shared");
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("cell-value-address")).toHaveText(`${letter(review)}6`);
    // Shift+Up from below takes in the whole merge.
    await page.keyboard.press("Shift+ArrowUp");
    await expect(page.getByTestId("cell-value-address")).toHaveText(`${letter(review)}3:${letter(review)}6`);

    // Unmerge from the right-click menu: each row holds the value it read.
    await cell(page, 2, review).click({ button: "right" });
    await page.getByTestId("cell-context-menu").getByRole("menuitem", { name: "Unmerge cells" }).click();
    for (const r of [2, 3, 4]) await expect(cell(page, r, review)).toHaveText("Shared");
    await saved(page);

    // Not across the frozen edge.
    const frozen = await frozenCount(page);
    expect(frozen).toBeGreaterThan(0);
    await cell(page, 2, frozen - 1).click();
    await cell(page, 2, frozen).click({ modifiers: ["Shift"] });
    await page.getByRole("button", { name: "Merge cells" }).click();
    await expect(page.getByText(/frozen columns' edge/)).toBeVisible();
    await expect(cell(page, 2, frozen)).toHaveCount(1);
  });

  test("a data row made a sheet header keeps its cells; made a sheet/asset header it asks, then joins them into its label", async ({ page }) => {
    const objective = await columnIndex(page, "OBJECTIVE");
    const kind = page.getByTestId("row-type-button");

    // Rows 3 and 9 of the demo sheet: data rows with an OBJECTIVE.
    const kept = (await cell(page, 2, objective).innerText()).trim();
    expect(kept).not.toBe("");
    await cell(page, 2, objective).click();
    await kind.click();
    await page.getByTestId("row-type-subsection").click();
    // It has values: asked whether to re-format it (v0.192.0). Left as is, it keeps its cells.
    await page.getByTestId("confirm-dialog").getByTestId("confirm-secondary").click();
    await expect(page.locator('tbody tr[data-r="2"]')).toHaveAttribute("data-kind", "subsection");
    await expect(cell(page, 2, objective)).toHaveText(kept);
    // Its cells are text now, typed as a header's.
    await type(page, 2, objective, "Objective");
    await expect(cell(page, 2, objective)).toHaveText("Objective");

    const first = (await cell(page, 8, objective).innerText()).trim();
    expect(first).not.toBe("");
    await cell(page, 8, objective).click();
    await kind.click();
    await page.getByTestId("row-type-section").click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Turn this row into a sheet/asset header?");
    await expect(dialog).toContainText(first);
    // Cancel leaves it alone.
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator('tbody tr[data-r="8"]')).toHaveAttribute("data-kind", "data");
    await cell(page, 8, objective).click();
    await kind.click();
    await page.getByTestId("row-type-section").click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Merge and wipe" }).click();
    await expect(page.locator('tbody tr[data-r="8"]')).toHaveAttribute("data-kind", "section");
    await expect(page.locator('tbody tr[data-r="8"]')).toContainText(first);
    await expect(page.locator('tbody tr[data-r="8"]')).toContainText(" · ");

    // An empty row asks nothing.
    await cell(page, 4, objective).click();
    await page.getByRole("button", { name: "Insert row" }).click();
    await cell(page, 5, objective).click();
    await kind.click();
    await page.getByTestId("row-type-section").click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(page.locator('tbody tr[data-r="5"]')).toHaveAttribute("data-kind", "section");
  });

  test("formulas: typed, cells picked by clicking and dragging, worked out again, filled down, shown in the value bar", async ({ page }) => {
    const review = await columnIndex(page, "FILE REVIEW");
    // SIZES/FORMAT, two along: both in view at once.
    const approved = await columnIndex(page, "SIZES/FORMAT");
    const R = letter(review);

    await showColumn(page, review);
    await type(page, 2, review, "4");
    await type(page, 3, review, "5");
    await type(page, 4, review, "6");

    // "=", a click on a cell, "*2".
    await cell(page, 2, approved).click();
    await page.keyboard.type("=");
    await expect(editor(page)).toHaveValue("=");
    // Every function is offered right after the "=".
    await expect(page.getByTestId("formula-suggestion")).toHaveCount(10);
    await expect(page.getByTestId("formula-suggestions")).toContainText("SUM(number1, number2, …)");
    await cell(page, 2, review).click();
    await expect(editor(page)).toHaveValue(`=${R}3`);
    // The reference in its colour, and its cell outlined in the same one.
    const ref = page.getByTestId("formula-ref");
    await expect(ref).toHaveText(`${R}3`);
    const colour = await ref.getAttribute("data-color");
    await expect(page.getByTestId("formula-ref-outline")).toHaveCount(1);
    await expect(page.getByTestId("formula-ref-outline")).toHaveAttribute("data-color", colour!);
    // Clicking another cell swaps the reference just put.
    await cell(page, 3, review).click();
    await expect(editor(page)).toHaveValue(`=${R}4`);
    await cell(page, 2, review).click();
    await page.keyboard.type("*2");
    await page.keyboard.press("Enter");
    await expect(cell(page, 2, approved)).toHaveText("8");

    // "=SUM(", a drag over three cells, ")".
    // "=su" narrows to SUM; Tab takes it, with its "(".
    await cell(page, 3, approved).click();
    await page.keyboard.type("=su");
    await expect(page.getByTestId("formula-suggestion")).toHaveCount(1);
    await page.keyboard.press("Tab");
    await expect(editor(page)).toHaveValue("=SUM(");
    await expect(page.getByTestId("formula-suggestions")).toHaveCount(0);
    await showColumn(page, review);
    const from = await cell(page, 2, review).boundingBox();
    const to = await cell(page, 4, review).boundingBox();
    await page.mouse.move(from!.x + 10, from!.y + 8);
    await page.mouse.down();
    await page.mouse.move(to!.x + 10, to!.y + 8, { steps: 6 });
    await page.mouse.up();
    await expect(editor(page)).toHaveValue(`=SUM(${R}3:${R}5`);
    // A range is one reference, outlined whole: three rows tall.
    await expect(page.getByTestId("formula-ref")).toHaveText(`${R}3:${R}5`);
    const outline = await page.getByTestId("formula-ref-outline").boundingBox();
    const one = await cell(page, 2, review).boundingBox();
    expect(outline!.height).toBeGreaterThan(one!.height * 2.5);
    // A second reference takes the next colour.
    await page.keyboard.type(")+");
    await cell(page, 4, approved - 1).click();
    await expect(page.getByTestId("formula-ref")).toHaveCount(2);
    const colours = await page.getByTestId("formula-ref").evaluateAll((els) => els.map((e) => e.getAttribute("data-color")));
    expect(new Set(colours).size).toBe(2);
    await expect(page.getByTestId("formula-ref-outline")).toHaveCount(2);
    for (let i = 0; i < 4; i++) await page.keyboard.press("Backspace");
    await expect(editor(page)).toHaveValue(`=SUM(${R}3:${R}5`);
    await page.keyboard.type(")");
    await page.keyboard.press("Enter");
    await expect(cell(page, 3, approved)).toHaveText("15");

    // Worked out again when a cell it reads changes.
    await type(page, 2, review, "10");
    await expect(cell(page, 2, approved)).toHaveText("20");
    await expect(cell(page, 3, approved)).toHaveText("21");

    // The value bar shows the formula, as typed.
    await cell(page, 2, approved).click();
    await expect(page.getByTestId("cell-value-bar")).toHaveAttribute("data-type", "formula");
    await expect(page.getByTestId("cell-value-input")).toHaveValue(`=${R}3*2`);

    // Fill down moves the references.
    await cell(page, 4, approved).click({ modifiers: ["Shift"] });
    await page.keyboard.press("Control+d");
    await expect(cell(page, 3, approved)).toHaveText("10");
    await expect(cell(page, 4, approved)).toHaveText("12");

    // The arrows and Enter pick one too; Escape closes the list, then the cell.
    await cell(page, 6, approved).click();
    await page.keyboard.type("=");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(editor(page)).toHaveValue("=MIN(");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
    await expect(page.getByTestId("formula-suggestion")).toHaveCount(10);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("formula-suggestions")).toHaveCount(0);
    await expect(editor(page)).toHaveValue("=");
    await page.keyboard.press("Escape");
    await expect(editor(page)).toHaveCount(0);

    // An error shows as Excel's.
    await type(page, 5, approved, "=1/0");
    await expect(cell(page, 5, approved)).toHaveText("#DIV/0!");

    // A row put above: the formulas still read the same cells.
    await cell(page, 2, approved).click();
    await page.getByTestId("tracker-grid").focus();
    await cell(page, 2, approved).click({ button: "right" });
    await page.getByTestId("cell-context-menu").getByRole("menuitem", { name: /^Insert/ }).hover();
    await page.getByRole("menuitem", { name: "Row above" }).click();
    await expect(cell(page, 3, approved)).toHaveText("20");
    await cell(page, 3, approved).click();
    await expect(page.getByTestId("cell-value-input")).toHaveValue(`=${R}4*2`);
    await saved(page);

    // Kept after a reload.
    await page.reload();
    await expect(cell(page, 3, approved)).toHaveText("20", { timeout: 20_000 });
  });
});

/** The task's Assets tab lines for the sheet: name and group, in order. */
async function tabLines(task: Page) {
  await task.reload();
  const panel = task.getByTestId("item-panel");
  await expect(panel).toBeVisible({ timeout: 20_000 });
  await panel.getByRole("tab", { name: /Assets/ }).click();
  const list = panel.getByTestId("tracker-sheet-lines");
  await expect(list).toBeVisible({ timeout: 15_000 });
  return list.evaluate((ul) => [...ul.querySelectorAll<HTMLElement>('[data-testid="tracker-sheet-line"]')].map((li) => li.querySelector<HTMLElement>('[data-testid="tracker-sheet-line-open"]')?.innerText.trim() ?? ""));
}

async function linkAndOpenTask(page: Page, context: BrowserContext): Promise<Page> {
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
  const task = await context.newPage();
  await task.goto(href!);
  return task;
}

test.describe("merges on a sheet holding a task's assets", () => {
  test.describe.configure({ timeout: 180_000 });

  test("a merge hiding the asset's name is refused; a name merged down is each row's, read so on the task", async ({ page, context }) => {
    await resetLocalData(page);
    await signInAs(page, "Admin");
    await page.goto(TRACKER);
    await expect(page.getByTestId("tracker-grid")).toBeVisible({ timeout: 20_000 });
    const format = await columnIndex(page, "FORMAT");
    const task = await linkAndOpenTask(page, context);

    // STATUS..Format in a data row would hide the asset's name.
    await cell(page, 2, format - 1).click();
    await cell(page, 2, format).click({ modifiers: ["Shift"] });
    await page.getByRole("button", { name: "Merge cells" }).click();
    await expect(page.getByText(/can't be merged into the cell on the left/)).toBeVisible();
    await expect(cell(page, 2, format)).toHaveCount(1);

    // Format merged down onto row 4, which has none: row 4 becomes an asset named by the top one, and the merge says so first.
    const top = (await cell(page, 2, format).innerText()).trim();
    await expect(cell(page, 3, format)).toHaveText("");
    const before = await tabLines(task);
    await cell(page, 2, format).click();
    await cell(page, 3, format).click({ modifiers: ["Shift"] });
    await page.getByRole("button", { name: "Merge cells" }).click();
    const confirm = page.getByRole("alertdialog");
    await expect(confirm).toContainText("The task gets 1 more asset.");
    await confirm.getByRole("button", { name: "Merge" }).click();
    await expect(cell(page, 2, format)).toHaveAttribute("rowspan", "2");
    await saved(page);
    const after = await tabLines(task);
    expect(after).toHaveLength(before.length + 1);
    expect(after[0]).toBe(top);
    expect(after[1]).toBe(top);

    // Unmerged, row 4 keeps the name it read: still an asset, nothing asked.
    await cell(page, 2, format).click({ button: "right" });
    await page.getByTestId("cell-context-menu").getByRole("menuitem", { name: "Unmerge cells" }).click();
    await expect(cell(page, 3, format)).toHaveText(top);
    await saved(page);
    expect(await tabLines(task)).toEqual(after);
  });
});
