import { expect, test } from "@playwright/test";
import { resetLocalData, signInAs } from "./helpers";

/**
 * The PIC keeps whoever still has asset lines on the task (v0.190.1): their
 * chip has a lock in place of the cross, and choosing them again does not take
 * them off. Others come and go as before.
 */
test("a PIC with assets on the task cannot be taken off; others still can be added", async ({ page }) => {
  await resetLocalData(page);
  await signInAs(page, "Danh");
  await page.goto("/workspace/rmit/boards/creative-requests");
  // Tuyet is the Owner (the board's PIC) and has the task's asset lines.
  const cell = page.getByRole("gridcell", { name: "Owner: Tuyet Le for Executive MBA open lecture posters" }).first();
  await expect(cell).toBeVisible({ timeout: 30_000 });
  await cell.click();
  const picker = page.getByTestId("person-picker");
  await expect(picker).toBeVisible();
  const lock = picker.getByTestId("person-chip-locked");
  await expect(lock).toBeVisible({ timeout: 15_000 });
  await expect(picker.getByRole("button", { name: "Remove Tuyet Le" })).toHaveCount(0);
  await lock.hover();
  await expect(page.getByRole("tooltip")).toHaveText("Has assets on this task");

  // Picking her again in the list would take her off: it is not on offer.
  await picker.getByPlaceholder("Search people…").fill("Tuyet");
  await expect(picker.getByRole("option", { name: /Tuyet Le/ })).toHaveAttribute("aria-disabled", "true");
  // Someone else can still be added beside her.
  await picker.getByPlaceholder("Search people…").fill("Duc");
  await picker.getByRole("option", { name: /Duc Tran/ }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("gridcell", { name: "Owner: Tuyet Le, Duc Tran for Executive MBA open lecture posters" }).first()).toBeVisible({ timeout: 15_000 });
});
