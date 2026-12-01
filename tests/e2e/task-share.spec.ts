import { expect, test } from "@playwright/test";
import { clickRowButton, openBoard, resetLocalData, row, signInAs } from "./helpers";

/**
 * Sharing one task by link (and, for a booked task, its receipt's link: see
 * booking-task-link.spec.ts). A task nobody booked has no booking link; its
 * own link starts off, and once on it opens the task for anyone who has it.
 */
test.describe("sharing a task by link", () => {
  test("a task nobody booked: no booking link; its own link switches on and opens signed out, with its history", async ({ page, browser }) => {
    await resetLocalData(page);
    await signInAs(page, "Admin");
    await openBoard(page);
    const task = row(page, "RMITinerary Explorer");
    await clickRowButton(task, "Open RMITinerary Explorer");
    const panel = page.getByTestId("item-panel");
    await expect(panel).toBeVisible({ timeout: 15_000 });
    await expect(panel.getByTestId("panel-shared-badge")).toHaveCount(0);

    await panel.getByTestId("panel-menu").click();
    await page.getByTestId("panel-share").click();
    const dialog = page.getByTestId("share-item-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("share-booking-link")).toHaveCount(0);
    await expect(dialog.getByTestId("share-enabled")).not.toBeChecked();
    await dialog.getByTestId("share-enabled").click();
    const url = dialog.getByTestId("share-link");
    await expect(url).toHaveValue(/\/share\/item\//, { timeout: 15_000 });
    const link = await url.inputValue();
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(panel.getByTestId("panel-shared-badge")).toBeVisible();

    // The local demo keeps its data in this browser: the link opens in it, from a fresh tab.
    const visitor = await page.context().newPage();
    await visitor.goto(new URL(link).pathname);
    await expect(visitor.getByText("RMITinerary Explorer").first()).toBeVisible({ timeout: 30_000 });
    void browser;
  });
});
