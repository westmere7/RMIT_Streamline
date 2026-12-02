import { expect, test, type Page } from "@playwright/test";
import { resetLocalData, signInAs } from "./helpers";

/**
 * A task is never due before its own assets (v0.197.1+): moving an asset past
 * its task asks to move the task, moving the task before its assets asks to
 * move them, and "Don't save" changes nothing. Driven through the real pickers
 * on the local demo's "Postgraduate info evening posters" (due 11 Dec, both
 * assets due 11 Dec after a reset).
 */
const TASK = "000000e1-0000-4000-8000-000000000001";
const URL = `/workspace/rmit/boards/task-allocation?item=${TASK}`;

/** The task's Due date and its assets' due dates, as stored. */
async function stored(page: Page): Promise<{ due: string | null; assets: Record<string, string | null> }> {
  return page.evaluate(async (task) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open("rmit-streamline");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const all = <T,>(store: string) => new Promise<T[]>((resolve) => {
      const r = db.transaction(store).objectStore(store).getAll();
      r.onsuccess = () => resolve(r.result as T[]);
    });
    const [values, assets] = await Promise.all([all<{ itemId: string; value: { type: string; date?: string } }>("itemColumnValues"), all<{ itemId: string; name: string; dueDate: string | null }>("itemAssets")]);
    const due = values.find((v) => v.itemId === task && v.value.type === "DATE")?.value.date ?? null;
    return { due, assets: Object.fromEntries(assets.filter((a) => a.itemId === task).map((a) => [a.name, a.dueDate])) };
  }, TASK);
}

async function openAssets(page: Page) {
  await page.goto(URL);
  const tab = page.getByRole("tab", { name: /^Assets/ });
  await expect(tab).toBeVisible({ timeout: 60_000 });
  await tab.click();
  await expect(page.getByTestId("assets-tab")).toBeVisible();
}

/** Opens an asset row, picks a day in its Due picker and presses Update. */
async function setAssetDue(page: Page, asset: string, from: string, day: RegExp) {
  await page.getByRole("button", { name: `Open ${asset}` }).click();
  await page.getByRole("button", { name: `Due: ${from}` }).click();
  await page.getByRole("button", { name: day }).click();
  await page.keyboard.press("Tab"); // closes the picker without leaving the panel
  await page.getByText("Specs / notes").first().click();
  await page.getByTestId("assets-tab").getByRole("button", { name: "Update", exact: true }).click();
}

/** Picks a new Due date for the task in its panel. */
async function setTaskDue(page: Page, from: string, day: RegExp) {
  await page.goto(URL);
  const cell = page.getByRole("gridcell", { name: `Due Date: ${from} for Postgraduate info evening posters` }).last();
  await expect(cell).toBeVisible({ timeout: 60_000 });
  await cell.scrollIntoViewIfNeeded();
  await cell.click();
  await page.getByRole("button", { name: day }).click();
}

test.describe("a task is never due before its assets", () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalData(page);
    await signInAs(page, "Danh");
  });

  test("an asset moved past its task asks, and Don't save changes nothing", async ({ page }) => {
    await openAssets(page);
    expect(await stored(page)).toEqual({ due: "2026-12-11", assets: { "A1 poster": "2026-12-11", "A4 flyer": "2026-12-11" } });

    await setAssetDue(page, "A1 poster", "Dec 11", /December 18th, 2026/);
    const ask = page.getByRole("alertdialog");
    await expect(ask).toContainText("Due after its task");
    await expect(ask).toContainText("This asset is due Dec 18, but its task is due Dec 11.");
    await ask.getByRole("button", { name: "Don't save" }).click();
    await expect(ask).toBeHidden();
    await expect.poll(() => stored(page)).toEqual({ due: "2026-12-11", assets: { "A1 poster": "2026-12-11", "A4 flyer": "2026-12-11" } });

    await setAssetDue(page, "A1 poster", "Dec 11", /December 18th, 2026/);
    await page.getByRole("alertdialog").getByRole("button", { name: "Move task to Dec 18" }).click();
    await expect.poll(() => stored(page), { timeout: 15_000 }).toEqual({ due: "2026-12-18", assets: { "A1 poster": "2026-12-18", "A4 flyer": "2026-12-11" } });
  });

  test("a task moved before its assets asks to bring them in, and Don't save changes nothing", async ({ page }) => {
    // Push one asset out first (and the task with it), so there's something to bring in.
    await openAssets(page);
    await setAssetDue(page, "A1 poster", "Dec 11", /December 18th, 2026/);
    await page.getByRole("alertdialog").getByRole("button", { name: "Move task to Dec 18" }).click();
    await expect.poll(() => stored(page), { timeout: 15_000 }).toMatchObject({ due: "2026-12-18" });

    await setTaskDue(page, "Dec 18", /December 9th, 2026/);
    const ask = page.getByRole("alertdialog");
    await expect(ask).toContainText("Assets due later");
    await expect(ask).toContainText("2 assets on this task are due after Dec 9.");
    await ask.getByRole("button", { name: "Don't save" }).click();
    await expect.poll(() => stored(page)).toEqual({ due: "2026-12-18", assets: { "A1 poster": "2026-12-18", "A4 flyer": "2026-12-11" } });

    await setTaskDue(page, "Dec 18", /December 14th, 2026/);
    await expect(page.getByRole("alertdialog")).toContainText("1 asset on this task is due after Dec 14.");
    await page.getByRole("alertdialog").getByRole("button", { name: "Move it to Dec 14" }).click();
    await expect.poll(() => stored(page), { timeout: 15_000 }).toEqual({ due: "2026-12-14", assets: { "A1 poster": "2026-12-14", "A4 flyer": "2026-12-11" } });

    // Later, or onto the latest asset exactly, asks nothing.
    await setTaskDue(page, "Dec 14", /December 21st, 2026/);
    await expect(page.getByRole("alertdialog")).toBeHidden();
    await expect.poll(() => stored(page), { timeout: 15_000 }).toMatchObject({ due: "2026-12-21" });
  });
});
