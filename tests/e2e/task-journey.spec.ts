import { expect, test } from "@playwright/test";
import { clickRowButton, openBoard, resetLocalData, row, signInAs } from "./helpers";

/**
 * The task journey pop-up (v0.189.0): compact, one line a step, the time in
 * each status as a thin bar, and hovering for more: a status says how long,
 * what share and when it was entered; a step says when exactly, who, how long
 * it then stayed in its status; and each lights up what goes with it.
 */
test.describe("task journey", () => {
  test("is compact, and hovering a status or a step says more and lights up what goes with it", async ({ page }) => {
    await resetLocalData(page);
    await signInAs(page, "Admin");
    await openBoard(page);
    const task = row(page, "RMITinerary Explorer");
    // Three status changes, so there is a story to read.
    for (const label of ["In Progress", "Stuck", "Done"]) {
      await task.getByTestId("status-cell").click();
      await page.getByRole("option", { name: label, exact: true }).click();
      await expect(task.getByTestId("status-cell")).toContainText(label);
    }
    await clickRowButton(task, "Open RMITinerary Explorer");
    const panel = page.getByTestId("item-panel");
    await expect(panel).toBeVisible({ timeout: 15_000 });
    await panel.getByTestId("panel-menu").click();
    await page.getByTestId("open-task-journey").click();
    const journey = page.getByTestId("task-journey");
    await expect(journey).toBeVisible();
    await expect(journey.getByTestId("journey-total")).toBeVisible();

    // Compact: one line a step.
    const steps = journey.getByTestId("journey-step");
    expect(await steps.count()).toBeGreaterThanOrEqual(3);
    for (const box of await Promise.all((await steps.all()).map((s) => s.boundingBox()))) expect(box!.height).toBeLessThan(64);
    // Newest at the top: where it stands now, then the last change (Done), back to how it began.
    const firstLine = journey.getByTestId("journey-timeline").locator("> li").first();
    await expect(firstLine).toHaveAttribute("data-testid", "journey-end");
    await expect(steps.first()).toHaveAttribute("data-kind", "done");
    await expect(steps.last()).toHaveAttribute("data-kind", "created");
    const status = journey.locator('[data-testid="journey-step"][data-kind="status"], [data-testid="journey-step"][data-kind="done"]');
    await expect(status.filter({ hasText: "Stuck" }).first()).toBeVisible();

    // A status in the row: its card, and the steps that did not move into it fade.
    const stuck = journey.getByTestId("journey-status-row").filter({ hasText: "Stuck" });
    await stuck.hover();
    const tip = page.getByTestId("journey-status-tip");
    await expect(tip).toBeVisible();
    await expect(tip).toContainText("Stuck");
    await expect(tip).toContainText(/of the time/);
    await expect(tip).toContainText(/Entered once/);
    const faded = await steps.evaluateAll((els) => els.filter((el) => el.className.includes("opacity-35")).length);
    expect(faded).toBeGreaterThan(0);

    // A step: its card says when, who, and how long the task then stayed in that status.
    await journey.getByTestId("journey-timeline").hover({ position: { x: 4, y: 4 } });
    const stuckStep = steps.filter({ hasText: "Status: Stuck" }).first();
    await stuckStep.hover();
    const card = page.getByTestId("journey-step-card");
    await expect(card).toBeVisible();
    await expect(card).toContainText("Stayed");
    await expect(card).toContainText(/in Stuck/);
    await expect(card).toContainText("From start");
    await page.screenshot({ path: "test-results/task-journey-hover.png" });
  });
});
