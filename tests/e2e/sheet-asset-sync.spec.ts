import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { resetLocalData, signInAs } from "./helpers";

/**
 * A tracker sheet and the task it holds the assets of, side by side: the sheet
 * in one tab, the task's Assets tab in another. Every edit on one side is read
 * back on the other (SHEET_ASSET_SYNC_PLAN.md: A1, B1–B3, B12–B14, C1, C2, C4,
 * C6–C8, D1, D2, D6, D8).
 *
 * The demo sheet names each asset by its Format and counts a row done when
 * its STATUS is COMPLETED. Its headings are phases; its subheadings are
 * channels (Display, Social…), which show in the sheet only.
 */
const TRACKER = "/workspace/rmit/spreadsheets/0000000d-0000-4000-8000-000000000001";

const cell = (page: Page, row: number, col: number) => page.locator(`tbody tr[data-r="${row}"] td[data-c="${col}"]`);

async function columnIndex(page: Page, name: string): Promise<number> {
  const index = await page.evaluate((n) => {
    const hit = [...document.querySelectorAll<HTMLElement>("thead th[data-hc]")].find((th) => th.innerText.trim().toUpperCase().startsWith(n));
    return hit ? Number(hit.dataset.hc) : -1;
  }, name);
  expect(index, `column ${name}`).toBeGreaterThanOrEqual(0);
  return index;
}

async function saved(page: Page) {
  await expect(page.getByText(/Unsaved changes|Saving…/)).toHaveCount(0, { timeout: 15_000 });
}

/** The sheet as the Assets tab should read it: each data row with a Format, and the heading above it. */
async function expectedFromSheet(page: Page, format: number, status: number) {
  return page.evaluate(
    ({ format, status }) => {
      let group: string | null = null;
      const out: Array<{ name: string; group: string | null; done: boolean }> = [];
      const headings: string[] = [];
      const subheadings: string[] = [];
      for (const tr of document.querySelectorAll<HTMLElement>("tbody tr[data-r]")) {
        const kind = tr.dataset.kind;
        // A heading's label is its one cell beside the row number.
        const label = () => tr.querySelector<HTMLElement>("td:not([role=rowheader])")?.innerText.trim() ?? "";
        if (kind === "section") {
          group = label() || "Heading";
          headings.push(group);
          continue;
        }
        if (kind === "subsection") {
          subheadings.push(label());
          continue;
        }
        const name = tr.querySelector<HTMLElement>(`td[data-c="${format}"]`)?.innerText.trim() ?? "";
        if (!name) continue;
        const done = (tr.querySelector<HTMLElement>(`td[data-c="${status}"]`)?.innerText.trim() ?? "") === "COMPLETED";
        out.push({ name, group, done });
      }
      return { lines: out, headings, subheadings };
    },
    { format, status },
  );
}

/** What the task's Assets tab shows for the sheet: each line's name, group and tick, in order. */
async function tabLines(task: Page) {
  await task.reload();
  const panel = task.getByTestId("item-panel");
  await expect(panel).toBeVisible({ timeout: 20_000 });
  await panel.getByRole("tab", { name: /Assets/ }).click();
  const list = panel.getByTestId("tracker-sheet-lines");
  await expect(list).toBeVisible({ timeout: 15_000 });
  return list.evaluate((ul) => {
    let group: string | null = null;
    const out: Array<{ name: string; group: string | null; done: boolean }> = [];
    for (const li of ul.children) {
      const el = li as HTMLElement;
      if (el.dataset.testid === "tracker-sheet-group") group = el.innerText.trim();
      else if (el.dataset.testid === "tracker-sheet-line") {
        const name = el.querySelector<HTMLElement>('[data-testid="tracker-sheet-line-open"]')?.innerText.trim() ?? "";
        const done = el.querySelector('[role="checkbox"]')?.getAttribute("aria-checked") === "true";
        out.push({ name, group, done });
      }
    }
    return out;
  });
}

/** The tab's group names are shown upper-cased: compare without case. */
const norm = (lines: Array<{ name: string; group: string | null; done: boolean }>) => lines.map((l) => ({ ...l, group: l.group?.toUpperCase() ?? null }));

/** Links the demo sheet to the first task the search finds, from the tracker, and opens that task in a second tab. */
async function linkAndOpenTask(page: Page, context: BrowserContext): Promise<Page> {
  await page.getByTestId("task-assets-button").click();
  const dialog = page.getByTestId("task-assets-dialog");
  await dialog.getByTestId("task-assets-search").fill("a");
  const hit = dialog.getByTestId("task-assets-hits").getByRole("button").first();
  await expect(hit).toBeVisible({ timeout: 15_000 });
  await hit.click();
  await dialog.getByTestId("map-name").click();
  await page.getByRole("option", { name: "Format", exact: true }).click();
  await dialog.getByTestId("map-done").click();
  await page.getByRole("option", { name: "STATUS", exact: true }).click();
  const chips = dialog.getByLabel("Choices that count as done").getByRole("button");
  for (let i = 0; i < (await chips.count()); i++) {
    const chip = chips.nth(i);
    const want = (await chip.innerText()).trim() === "COMPLETED";
    if ((await chip.getAttribute("aria-pressed")) === "true" ? !want : want) await chip.click();
  }
  await dialog.getByTestId("task-assets-save").click();
  await expect(dialog).toBeHidden();
  const href = await page.getByTestId("linked-sheet-bar").getByRole("link").first().getAttribute("href");
  expect(href).toBeTruthy();
  const task = await context.newPage();
  await task.goto(href!);
  return task;
}

test.describe("sheet ↔ Assets tab", () => {
  // Each step is read back from the other tab after a reload: long tests.
  test.describe.configure({ timeout: 240_000 });
  test.beforeEach(async ({ page }) => {
    await resetLocalData(page);
    await signInAs(page, "Admin");
    await page.goto(TRACKER);
    await expect(page.getByTestId("tracker-grid")).toBeVisible({ timeout: 20_000 });
  });

  test("A1, C1, C2: linked, every row with a Format is one line in sheet order, grouped by headings only", async ({ page, context }) => {
    const format = await columnIndex(page, "FORMAT");
    const status = await columnIndex(page, "STATUS");
    const task = await linkAndOpenTask(page, context);
    const expected = await expectedFromSheet(page, format, status);
    expect(expected.lines.length).toBeGreaterThan(3);
    expect(expected.subheadings.length).toBeGreaterThan(0);

    const shown = await tabLines(task);
    expect(norm(shown)).toEqual(norm(expected.lines));
    // Groups are headings; no subheading is ever a group.
    const groups = new Set(shown.map((l) => l.group?.toUpperCase()).filter(Boolean));
    for (const sub of expected.subheadings) expect(groups.has(sub.toUpperCase())).toBe(false);
  });

  test("B1–B3, B13, B14, C4, C7, C8: sheet edits reach the Assets tab", async ({ page, context }) => {
    const format = await columnIndex(page, "FORMAT");
    const status = await columnIndex(page, "STATUS");
    const task = await linkAndOpenTask(page, context);
    const sheetSays = async () => norm((await expectedFromSheet(page, format, status)).lines);
    const check = async () => {
      await saved(page);
      expect(norm(await tabLines(task))).toEqual(await sheetSays());
    };
    const firstNamed = async () =>
      page.evaluate((format) => {
        const tr = [...document.querySelectorAll<HTMLElement>("tbody tr[data-r]")].find((r) => r.dataset.kind === "data" && r.querySelector<HTMLElement>(`td[data-c="${format}"]`)?.innerText.trim());
        return Number(tr!.dataset.r);
      }, format);

    // B2: rename an asset in the sheet (from the value bar).
    const r = await firstNamed();
    await cell(page, r, format).click();
    await page.getByTestId("cell-value-input").fill("E2E renamed");
    await page.getByTestId("cell-value-input").press("Enter");
    await check();

    // B13: several rows' STATUS set at once: their lines tick together.
    await cell(page, r, status).click();
    await cell(page, r + 6, status).click({ modifiers: ["Shift"] });
    await page.getByTestId("cell-value-list").click();
    await page.getByTestId("cell-value-bar").getByRole("option", { name: "COMPLETED" }).click();
    await check();

    // C4: rename the first heading: its whole group is renamed.
    const heading = page.locator('tbody tr[data-kind="section"]').first();
    await heading.click();
    await page.getByLabel("Sheet/asset header", { exact: true }).fill("E2E phase");
    await page.getByLabel("Sheet/asset header", { exact: true }).press("Enter");
    await check();
    expect((await tabLines(task)).some((l) => l.group?.toUpperCase() === "E2E PHASE")).toBe(true);

    // A row with values made a sheet header asks first; Leave as is keeps its cells, as before.
    const keepCells = async () => {
      const ask = page.getByRole("alertdialog").filter({ hasText: /into (a )?sheet headers?\?/ });
      if (await ask.waitFor({ state: "visible", timeout: 3_000 }).then(() => true, () => false)) await ask.getByRole("button", { name: "Leave as is" }).click();
      await expect(ask).toBeHidden();
    };

    // C7: a data row made a subheading: its line goes, the rows below keep their group.
    await cell(page, r, format).click();
    await page.getByTestId("row-type-button").click();
    await page.getByTestId("row-type-subsection").click();
    await keepCells();
    await check();

    // C8: the second heading made a subheading: its rows join the group above.
    const second = page.locator('tbody tr[data-kind="section"]').nth(1);
    const secondName = (await second.locator("td:not([role=rowheader])").first().innerText()).trim();
    await second.click();
    await page.getByTestId("row-type-button").click();
    await page.getByTestId("row-type-subsection").click();
    await keepCells();
    await check();
    expect((await tabLines(task)).some((l) => l.group?.toUpperCase() === secondName.toUpperCase())).toBe(false);

    // B1: a new row with a Format: one more line, where the row is.
    const last = await firstNamed();
    await cell(page, last, format).click();
    await page.getByRole("button", { name: "Insert row" }).click();
    await cell(page, last + 1, format).click();
    await page.getByTestId("cell-value-input").fill("E2E new asset");
    await page.getByTestId("cell-value-input").press("Enter");
    await check();
    const withNew = await tabLines(task);
    expect(withNew.filter((l) => l.name === "E2E new asset")).toHaveLength(1);

    // B3: delete that row: only its line goes.
    await cell(page, last + 1, format).click();
    await page.getByRole("button", { name: "Delete selected rows" }).click();
    await check();
    expect((await tabLines(task)).length).toBe(withNew.length - 1);

    // B14: undo brings the row and its line back; redo takes them away again.
    await page.getByTestId("tracker-grid").focus();
    await page.keyboard.press("Control+z");
    await check();
    expect((await tabLines(task)).filter((l) => l.name === "E2E new asset")).toHaveLength(1);
    await page.getByTestId("tracker-grid").focus();
    await page.keyboard.press("Control+y");
    await check();
    expect((await tabLines(task)).filter((l) => l.name === "E2E new asset")).toHaveLength(0);
  });

  test("B12: an edit made while the sheet is searched lands on the right row and line", async ({ page, context }) => {
    const format = await columnIndex(page, "FORMAT");
    const status = await columnIndex(page, "STATUS");
    const task = await linkAndOpenTask(page, context);
    const before = await tabLines(task);
    const target = before[before.length - 1]!;
    await page.getByTestId("sheet-search").fill(target.name);
    const row = await page.evaluate((format) => {
      const tr = [...document.querySelectorAll<HTMLElement>("tbody tr[data-r]")].find((r) => r.dataset.kind === "data" && r.querySelector<HTMLElement>(`td[data-c="${format}"]`)?.innerText.trim());
      return Number(tr!.dataset.r);
    }, format);
    await cell(page, row, format).click();
    await page.getByTestId("cell-value-input").fill(`${target.name} (searched)`);
    await page.getByTestId("cell-value-input").press("Enter");
    await page.getByTestId("sheet-search").fill("");
    await saved(page);
    const after = await tabLines(task);
    expect(after.length).toBe(before.length);
    expect(after.filter((l) => l.name === `${target.name} (searched)`)).toHaveLength(1);
    expect(norm(after)).toEqual(norm((await expectedFromSheet(page, format, status)).lines));
  });

  test("D1, D2, D6, D8: the Assets tab writes back to the sheet, and its own lines stay its own", async ({ page, context }) => {
    const format = await columnIndex(page, "FORMAT");
    const status = await columnIndex(page, "STATUS");
    const task = await linkAndOpenTask(page, context);
    const lines = await tabLines(task);
    const panel = task.getByTestId("item-panel");
    const section = panel.getByTestId("tracker-sheet-section");

    // D2: tick the first open line on the task: its row reads COMPLETED in the sheet.
    const open = lines.findIndex((l) => !l.done);
    expect(open).toBeGreaterThanOrEqual(0);
    await section.getByTestId("tracker-sheet-line").nth(open).getByRole("checkbox").click();
    await expect(section.getByTestId("tracker-sheet-line").nth(open).getByRole("checkbox")).toHaveAttribute("aria-checked", "true");
    await expect
      .poll(async () => {
        await page.reload();
        await expect(page.getByTestId("tracker-grid")).toBeVisible({ timeout: 20_000 });
        return (await expectedFromSheet(page, format, status)).lines[open]?.done;
      }, { timeout: 30_000 })
      .toBe(true);

    // D1: rename a line on the task: the row's Format cell follows.
    await tabLines(task);
    await section.getByTestId("tracker-sheet-line").first().getByTestId("tracker-sheet-line-open").click();
    const editor = section.getByTestId("tracker-sheet-line-editor");
    await expect(editor).toBeVisible();
    await editor.getByTestId("sheet-line-name").fill("Renamed on the task");
    await editor.getByRole("button", { name: /Save|Update/ }).click();
    await expect(section.getByTestId("tracker-sheet-line").first()).toContainText("Renamed on the task");
    await expect
      .poll(async () => {
        await page.reload();
        await expect(page.getByTestId("tracker-grid")).toBeVisible({ timeout: 20_000 });
        return (await expectedFromSheet(page, format, status)).lines[0]?.name;
      }, { timeout: 30_000 })
      .toBe("Renamed on the task");

    // D6: a sheet line has no delete on the task.
    await expect(section.getByRole("button", { name: /Remove|Delete/ })).toHaveCount(0);

    // D8: a line added on the task is the task's own: not in the sheet, counted beside it.
    const tab = await tabLines(task);
    await panel.getByTestId("asset-add-input").fill("Own line");
    await panel.getByTestId("asset-add-submit").click();
    await expect(panel.locator('[data-testid="asset-line"][data-asset-name="Own line"]')).toBeVisible();
    expect(await tabLines(task)).toEqual(tab);
    await page.reload();
    await expect(page.getByTestId("tracker-grid")).toBeVisible({ timeout: 20_000 });
    expect((await expectedFromSheet(page, format, status)).lines.some((l) => l.name === "Own line")).toBe(false);
  });
});
