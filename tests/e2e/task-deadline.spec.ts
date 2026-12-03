import { expect, test, type Page } from "@playwright/test";
import { resetLocalData, signInAs } from "./helpers";

/**
 * A task is never due before its own assets (v0.197.1+): moving an asset past
 * its task asks to move the task, moving the task before its assets asks to
 * move them, and "Don't save" changes nothing. Driven through the real pickers
 * on the local demo's "Postgraduate info evening posters", whose due date and
 * both assets' dates are the same day after a reset. The demo's dates follow
 * today, so every date here is counted from that day.
 */
const TASK = "000000e1-0000-4000-8000-000000000001";
const URL = `/workspace/rmit/boards/task-allocation?item=${TASK}`;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const plus = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const parts = (iso: string) => iso.split("-").map(Number) as [number, number, number];
/** "Dec 11", as cells, pickers and questions write a date this year. */
const short = (iso: string) => {
  const [y, m, d] = parts(iso);
  return `${MONTHS[m - 1]!.slice(0, 3)} ${d}${y === new Date().getFullYear() ? "" : `, ${y}`}`;
};
/** The calendar's name for a day: "Friday, December 18th, 2026". */
const dayButton = (iso: string) => {
  const [y, m, d] = parts(iso);
  const nth = d % 100 >= 11 && d % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][d % 10] ?? "th";
  return new RegExp(`${MONTHS[m - 1]} ${d}${nth}, ${y}`);
};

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
async function setAssetDue(page: Page, asset: string, from: string, to: string) {
  await page.getByRole("button", { name: `Open ${asset}` }).click();
  await page.getByRole("button", { name: `Due: ${short(from)}` }).click();
  await page.getByRole("button", { name: dayButton(to) }).click();
  await page.keyboard.press("Tab"); // closes the picker without leaving the panel
  await page.getByText("Specs / notes").first().click();
  await page.getByTestId("assets-tab").getByRole("button", { name: "Update", exact: true }).click();
}

/** Picks a new Due date for the task in its panel. */
async function setTaskDue(page: Page, from: string, to: string) {
  await page.goto(URL);
  const cell = page.getByRole("gridcell", { name: `Due Date: ${short(from)} for Postgraduate info evening posters` }).last();
  await expect(cell).toBeVisible({ timeout: 60_000 });
  await cell.scrollIntoViewIfNeeded();
  await cell.click();
  await page.getByRole("button", { name: dayButton(to) }).click();
}

test.describe("a task is never due before its assets", () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalData(page);
    await signInAs(page, "Danh");
  });

  test("an asset moved past its task asks, and Don't save changes nothing", async ({ page }) => {
    await openAssets(page);
    const start = await stored(page);
    const day = start.due!;
    expect(start).toEqual({ due: day, assets: { "A1 poster": day, "A4 flyer": day } });
    const later = plus(day, 7);

    await setAssetDue(page, "A1 poster", day, later);
    const ask = page.getByRole("alertdialog");
    await expect(ask).toContainText("Due after its task");
    await expect(ask).toContainText(`This asset is due ${short(later)}, but its task is due ${short(day)}.`);
    await ask.getByRole("button", { name: "Don't save" }).click();
    await expect(ask).toBeHidden();
    await expect.poll(() => stored(page)).toEqual(start);

    await setAssetDue(page, "A1 poster", day, later);
    await page.getByRole("alertdialog").getByRole("button", { name: `Move task to ${short(later)}` }).click();
    await expect.poll(() => stored(page), { timeout: 15_000 }).toEqual({ due: later, assets: { "A1 poster": later, "A4 flyer": day } });
  });

  test("a task moved before its assets asks to bring them in, and Don't save changes nothing", async ({ page }) => {
    // Push one asset out first (and the task with it), so there's something to bring in.
    await openAssets(page);
    const day = (await stored(page)).due!;
    const later = plus(day, 7);
    await setAssetDue(page, "A1 poster", day, later);
    await page.getByRole("alertdialog").getByRole("button", { name: `Move task to ${short(later)}` }).click();
    await expect.poll(() => stored(page), { timeout: 15_000 }).toMatchObject({ due: later });

    const before = plus(day, -2);
    await setTaskDue(page, later, before);
    const ask = page.getByRole("alertdialog");
    await expect(ask).toContainText("Assets due later");
    await expect(ask).toContainText(`2 assets on this task are due after ${short(before)}.`);
    await ask.getByRole("button", { name: "Don't save" }).click();
    await expect.poll(() => stored(page)).toEqual({ due: later, assets: { "A1 poster": later, "A4 flyer": day } });

    const between = plus(day, 3);
    await setTaskDue(page, later, between);
    await expect(page.getByRole("alertdialog")).toContainText(`1 asset on this task is due after ${short(between)}.`);
    await page.getByRole("alertdialog").getByRole("button", { name: `Move it to ${short(between)}` }).click();
    await expect.poll(() => stored(page), { timeout: 15_000 }).toEqual({ due: between, assets: { "A1 poster": between, "A4 flyer": day } });

    // Later, or onto the latest asset exactly, asks nothing.
    const after = plus(day, 10);
    await setTaskDue(page, between, after);
    await expect(page.getByRole("alertdialog")).toBeHidden();
    await expect.poll(() => stored(page), { timeout: 15_000 }).toMatchObject({ due: after });
  });
});
