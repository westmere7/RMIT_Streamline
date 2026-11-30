import { expect, test, type Page } from "@playwright/test";
import { resetLocalData, signInAs } from "./helpers";

/**
 * A Links cell can hold a web address or something in the app: picked by
 * category, shown by its current name, opened with a click.
 */
const BOARD = "/workspace/rmit/boards/creative-requests";

/** The first empty Brief cell on the board, and the task it belongs to. */
async function emptyBriefCell(page: Page) {
  const cell = page.getByRole("gridcell", { name: /^Brief: empty for / }).first();
  await expect(cell).toBeVisible({ timeout: 30_000 });
  return cell;
}

test.describe("links to things in the app", () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalData(page);
    await signInAs(page, "Danh");
    await page.goto(BOARD);
  });

  test("picks a board by category, shows its name, opens it, and comes off again", async ({ page }) => {
    const cell = await emptyBriefCell(page);
    const label = (await cell.getAttribute("aria-label"))!;
    const task = label.replace(/^Brief: empty for /, "");
    await cell.click();
    await page.getByTestId("link-mode-app").click();
    const list = page.getByTestId("link-target-list");
    // Categories first; no people among them.
    await expect(list.locator('[data-testid="tag-category"][data-kind="board"]')).toBeVisible();
    await expect(list.locator('[data-testid="tag-category"][data-kind="people"]')).toHaveCount(0);
    await list.locator('[data-testid="tag-category"][data-kind="board"]').click();
    await expect(list).toHaveAttribute("data-scope", "board");
    await page.getByTestId("link-target-search").fill("Website");
    const option = list.locator('[data-testid="tag-option"][data-kind="board"]', { hasText: "Website Redesign" });
    await expect(option).toBeVisible();
    await option.click();

    // The cell shows the board by name, as a link.
    const row = page.getByRole("gridcell", { name: `Brief: a board in the app for ${task}` });
    const chip = row.getByTestId("tag-chip");
    await expect(chip).toHaveText("Website Redesign");
    await expect(chip).toHaveAttribute("data-state", "open");
    await chip.click();
    await expect(page).toHaveURL(/\/boards\/website-redesign/);

    // Back on the board, the editor opens on the app side and can take it off.
    await page.goto(BOARD);
    await row.click({ position: { x: 4, y: 4 } });
    await expect(page.getByTestId("link-mode-app")).toHaveAttribute("aria-selected", "true");
    await page.getByTestId("link-remove").click();
    await expect(page.getByRole("gridcell", { name: `Brief: empty for ${task}` })).toBeVisible();
  });

  test("finds a task by typing, and a web link still works as before", async ({ page }) => {
    const cell = await emptyBriefCell(page);
    const task = (await cell.getAttribute("aria-label"))!.replace(/^Brief: empty for /, "");
    await cell.click();
    await page.getByTestId("link-mode-app").click();
    await page.getByTestId("link-target-search").fill("Sem 1 DOOH");
    const option = page.getByTestId("link-target-list").locator('[data-testid="tag-option"][data-kind="task"]', { hasText: "Sem 1 DOOH adaptation" }).first();
    await expect(option).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press("Enter");
    const chip = page.getByRole("gridcell", { name: `Brief: a task in the app for ${task}` }).getByTestId("tag-chip");
    await expect(chip).toHaveText("Sem 1 DOOH adaptation");

    // The web side is untouched.
    const other = await emptyBriefCell(page);
    await other.click();
    await expect(page.getByTestId("link-mode-web")).toHaveAttribute("aria-selected", "true");
    await page.getByLabel("URL").fill("example.com/brief");
    await page.getByLabel("URL").press("Enter");
    await expect(page.getByRole("gridcell", { name: /^Brief: example\.com\/brief for / }).first()).toBeVisible();
  });
});
