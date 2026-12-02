import { expect, test } from "@playwright/test";
import { openBoard, resetLocalData, row, signInAs } from "./helpers";

/** A board from the dialog, on the Blank template it opens with. */
async function createBoard(page: import("@playwright/test").Page, name: string) {
  await page.getByTestId("sidebar-add-new").click();
  await page.getByTestId("sidebar-add-board").click();
  await page.getByLabel("Board name").fill(name);
  await expect(page.getByTestId("board-template")).toContainText("Blank");
  await page.getByRole("button", { name: /create board/i }).click();
  // The title is a button inside the h1 ("Edit board name"), so the heading is found by its text.
  await expect(page.getByRole("heading", { level: 1 }).filter({ hasText: name })).toBeVisible({ timeout: 15000 });
}

test.describe("board lifecycle", () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalData(page);
    await signInAs(page, "Danh");
  });

  test("the Blank template builds the groups and columns it promises", async ({ page }) => {
    // The one built-in template; the others are ones the workspace saved (board-templates).
    const expected: Record<string, { groups: string[]; columns: string[] }> = {
      Blank: { groups: ["Group 1"], columns: ["Owner", "Status", "Due Date"] },
    };
    for (const [template, want] of Object.entries(expected)) {
      await createBoard(page, `T ${template}`);
      for (const group of want.groups) {
        await expect(page.getByTestId(`group-${group}`), `${template} should have group ${group}`).toBeVisible();
      }
      // Ticket is a fixed slot in front of the name, not one of the board's columns.
      const headers = (await page.getByRole("columnheader").allTextContents()).filter((h) => h !== "Ticket");
      expect(headers.slice(0, want.columns.length + 1).join("|"), `${template} column order`).toBe(["Item", ...want.columns].join("|"));

      // A brand-new board is usable straight away.
      const firstGroup = (await page.getByTestId(/^group-/).first().getAttribute("data-testid"))!.replace("group-", "");
      const input = page.getByTestId(`add-item-${firstGroup}`);
      await input.fill(`First task on ${template}`);
      await input.press("Enter");
      await expect(row(page, `First task on ${template}`)).toBeVisible();
      await page.reload();
      await expect(row(page, `First task on ${template}`)).toBeVisible();
    }
  });

  test("duplicating a board deep-copies groups, columns, items and values", async ({ page }) => {
    await openBoard(page);
    const before = await page.getByTestId("item-row").count();
    await page.getByTestId("board-menu").click();
    await page.getByRole("menuitem", { name: /duplicate board/i }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("copy", { timeout: 20000 });
    const copyUrl = page.url();
    await expect(page.getByTestId("item-row")).toHaveCount(before, { timeout: 20000 });
    await expect(page.getByTestId("group-Design")).toBeVisible();

    // Editing the copy must not touch the original.
    const item = row(page, "RMITinerary Independent");
    await item.getByTestId("status-cell").click();
    await page.getByRole("option", { name: "Done" }).click();
    await expect(item.getByTestId("status-cell")).toContainText("Done");
    await openBoard(page);
    await expect(row(page, "RMITinerary Independent").getByTestId("status-cell")).toContainText("Not Started");
    await page.goto(copyUrl);
    await expect(row(page, "RMITinerary Independent").getByTestId("status-cell")).toContainText("Done", { timeout: 15000 });
  });

  test("archive hides a board from the sidebar and restore brings it back", async ({ page }) => {
    await createBoard(page, "Archive me");
    const url = page.url();
    await page.getByTestId("board-menu").click();
    await page.getByRole("menuitem", { name: /archive board/i }).click();
    await expect(page.getByText(/archived/i).first()).toBeVisible({ timeout: 15000 });
    await page.goto("/workspace/rmit");
    await expect(page.getByRole("navigation", { name: "Workspace navigation" }).getByText("Archive me")).toHaveCount(0);

    // The board is still reachable by URL, and says it is archived.
    await page.goto(url);
    await expect(page.getByText(/archived/i).first()).toBeVisible({ timeout: 15000 });
    await page.getByRole("button", { name: /restore board/i }).click();
    await expect(page.getByText(/archived/i)).toHaveCount(0, { timeout: 15000 });
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 }).filter({ hasText: "Archive me" })).toBeVisible();
  });

  test("deleting a board removes it and its URL stops working", async ({ page }) => {
    await createBoard(page, "Delete me");
    const url = page.url();
    await page.getByTestId("board-menu").click();
    await page.getByRole("menuitem", { name: /delete board/i }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByRole("textbox").fill("Delete me").catch(() => {});
    await dialog.getByRole("button", { name: /delete/i }).click();
    await expect(page).toHaveURL(/\/workspace\/rmit$/, { timeout: 15000 });
    await page.goto(url);
    await expect(page.getByText(/board not found/i)).toBeVisible({ timeout: 15000 });
  });

  test("a favourite shows on Home and survives a reload", async ({ page }) => {
    await page.goto("/workspace/rmit/boards/dooh-production");
    await page.getByTestId("favourite-toggle").click();
    await expect(page.getByTestId("favourite-toggle")).toHaveAttribute("aria-pressed", "true", { timeout: 15000 });
    await page.reload();
    await expect(page.getByTestId("favourite-toggle")).toHaveAttribute("aria-pressed", "true", { timeout: 15000 });
    // Favourites are on Home; the sidebar lists the board once, under its team (v0.193.4).
    await expect(page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("link", { name: "DOOH Production" })).toHaveCount(1);
    await page.goto("/workspace/rmit");
    await expect(page.getByRole("main").getByRole("link", { name: /DOOH Production/ }).first()).toBeVisible({ timeout: 15000 });

    await page.goto("/workspace/rmit/boards/dooh-production");
    await page.getByTestId("favourite-toggle").click();
    await expect(page.getByTestId("favourite-toggle")).toHaveAttribute("aria-pressed", "false", { timeout: 15000 });
    await page.reload();
    await expect(page.getByTestId("favourite-toggle")).toHaveAttribute("aria-pressed", "false", { timeout: 15000 });
  });

  test("an unknown board slug shows not-found, not a blank page", async ({ page }) => {
    await page.goto("/workspace/rmit/boards/no-such-board");
    await expect(page.getByText(/board not found/i)).toBeVisible({ timeout: 15000 });
  });

  test("rapid board switching lands on the right board", async ({ page }) => {
    const slugs = ["rmitinerary-2026", "social-content-calendar-q4", "open-day-2026", "brand-guidelines-refresh"];
    for (let pass = 0; pass < 2; pass++) {
      for (const slug of slugs) {
        await page.goto(`/workspace/rmit/boards/${slug}`);
      }
    }
    await expect(page.getByTestId("board-table")).toBeVisible({ timeout: 15000 });
    await expect(page).toHaveURL(/brand-guidelines-refresh/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Brand Guidelines");
  });
});
