import { expect, test, type Page } from "@playwright/test";
import { clickRowButton, resetLocalData, row, signInAs } from "./helpers";

/**
 * The receipt's link to its task (v0.169.0), on the local demo: switched on in
 * the form editor, given on the receipt, opening the task read-only with
 * nobody signed in, the same link after the task is archived, and closed
 * when the editor switches it off again.
 */

const TITLE = "Graduation banners task link";

async function signOut(page: Page) {
  await page.getByTestId("user-menu").click();
  await page.getByRole("menuitem", { name: /sign out/i }).click();
  await expect(page).toHaveURL(/\/login/, { timeout: 20_000 });
}

async function setTaskLink(page: Page, on: boolean) {
  await page.goto("/workspace/rmit/book/form");
  await page.getByTestId("editor-tab-review").click();
  const toggle = page.getByTestId("editor-share-task-link");
  await expect(toggle).toBeVisible({ timeout: 30_000 });
  if ((await toggle.getAttribute("aria-checked")) !== String(on)) await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", String(on));
  await page.getByTestId("booking-editor-publish").click();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByTestId("booking-editor-publish")).toBeDisabled({ timeout: 20_000 });
}

/** A visitor books TITLE through the form; the receipt's task link. */
async function bookAsVisitor(page: Page, title: string): Promise<string> {
  await page.goto("/rmit/booking");
  await expect(page.getByTestId("booking-wizard")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("booking-name").fill("Priya Nair");
  await page.getByTestId("booking-email").fill("priya.link@rmit.edu.au");
  await page.getByTestId("booking-department").click();
  await page.getByRole("option").first().click();
  await page.getByTestId("booking-title").fill(title);
  await page.getByTestId("booking-priority").click();
  await page.getByTestId("booking-priority-high").click();
  await page.getByTestId("booking-due").fill("2026-12-01");
  await page.getByTestId("booking-service-design").click();
  if (await page.getByTestId("booking-sub-print").count()) await page.getByTestId("booking-sub-print").click();
  await page.getByTestId("booking-next").click();
  await page.getByTestId("booking-answer-design-what").fill("Banners.");
  await page.getByTestId("booking-answer-design-specs").fill("Pull-up.");
  await page.getByTestId("booking-answer-design-copy-yes-final-and-approved").click();
  await page.getByTestId("booking-next").click();
  await page.getByTestId("booking-skip-assets").click();
  await page.getByTestId("booking-submit").click();
  await expect(page.getByTestId("booking-task-link")).toBeVisible({ timeout: 30_000 });
  return page.getByTestId("booking-task-link-url").inputValue();
}

test.describe("the receipt's task link", () => {
  test.setTimeout(240_000);
  test.beforeEach(async ({ page }) => {
    await resetLocalData(page);
  });

  test("shows the task's whole history, its move off Task Allocation included, and its journey", async ({ page }) => {
    const title = "Journey on the task link";
    await signInAs(page, "Danh");
    await setTaskLink(page, true);
    await signOut(page);
    const link = await bookAsVisitor(page, title);

    // The team allocates it.
    await signInAs(page, "Danh");
    await page.goto("/workspace/rmit/boards/task-allocation");
    await expect(row(page, title)).toBeVisible({ timeout: 30_000 });
    await clickRowButton(row(page, title), `Open ${title}`);
    // Shared already: the receipt's link, on, for anyone, in the Share dialog; and the panel says so.
    const panel = page.getByTestId("item-panel");
    await expect(panel.getByTestId("panel-shared-badge")).toContainText("Shared", { timeout: 15_000 });
    await panel.getByTestId("panel-menu").click();
    await page.getByTestId("panel-share").click();
    const shareDialog = page.getByTestId("share-item-dialog");
    await expect(shareDialog.getByTestId("share-booking-link")).toBeVisible({ timeout: 15_000 });
    await expect(shareDialog.getByTestId("share-booking-link-on")).toBeChecked();
    await expect(shareDialog.getByTestId("share-booking-link-access")).toContainText("Anyone with the link");
    await expect(shareDialog.getByTestId("share-booking-link-url")).toHaveValue(link);
    // The dialog's own link is still there, for a password or an end date, and off until switched on.
    await expect(shareDialog.getByTestId("share-enabled")).not.toBeChecked();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("allocation-section")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("allocation-target").click();
    await page.getByTestId("allocation-board-rmitinerary-2026").click();
    await page.getByTestId("allocation-submit").click();
    await page.getByTestId("confirm-action").click();
    await expect(row(page, title)).toHaveCount(0, { timeout: 20_000 });
    await signOut(page);

    // The link, signed out: the move is in its history, as on the task itself.
    await page.goto(new URL(link).pathname);
    const linkPage = page.getByTestId("task-link-page");
    await expect(linkPage).toContainText(title, { timeout: 30_000 });
    await expect(linkPage.getByTestId("popup-main")).toContainText(/moved the item to RMITinerary 2026 from Task Allocation/i, { timeout: 15_000 });

    // And its journey, from the menu: booked, then allocated.
    await linkPage.getByTestId("shared-menu").click();
    await page.getByTestId("open-task-journey").click();
    const journey = page.getByTestId("task-journey");
    await expect(journey).toBeVisible();
    await expect(journey.locator('[data-testid="journey-step"][data-kind="allocated"]')).toContainText("RMITinerary 2026");
  });

  test("given on the receipt, opens the task with nobody signed in, survives archiving, closes when switched off", async ({ page }) => {
    await signInAs(page, "Danh");
    await setTaskLink(page, true);
    await signOut(page);

    // A visitor books.
    await page.goto("/rmit/booking");
    await expect(page.getByTestId("booking-wizard")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("booking-name").fill("Priya Nair");
    await page.getByTestId("booking-email").fill("priya.link@rmit.edu.au");
    await page.getByTestId("booking-department").click();
    await page.getByRole("option").first().click();
    await page.getByTestId("booking-title").fill(TITLE);
    await page.getByTestId("booking-priority").click();
    await page.getByTestId("booking-priority-high").click();
    await page.getByTestId("booking-due").fill("2026-12-01");
    await page.getByTestId("booking-service-design").click();
    if (await page.getByTestId("booking-sub-print").count()) await page.getByTestId("booking-sub-print").click();
    await page.getByTestId("booking-next").click();
    await page.getByTestId("booking-answer-design-what").fill("Banners.");
    await page.getByTestId("booking-answer-design-specs").fill("Pull-up.");
    await page.getByTestId("booking-answer-design-copy-yes-final-and-approved").click();
    await page.getByTestId("booking-next").click();
    await page.getByTestId("booking-skip-assets").click();
    await page.getByTestId("booking-submit").click();
    const linkBox = page.getByTestId("booking-task-link");
    await expect(linkBox).toBeVisible({ timeout: 30_000 });
    const link = await page.getByTestId("booking-task-link-url").inputValue();
    expect(link).toMatch(/\/rmit\/booking\/t\/[0-9a-f-]{36}\.[0-9a-f]{40}$/);

    // Opens the task, read-only, with nobody signed in.
    await page.goto(new URL(link).pathname);
    await expect(page.getByTestId("task-link-page")).toContainText(TITLE, { timeout: 30_000 });
    // The pop-up's layout, and nothing the team does from here: no allocation hint, no empty links.
    const linkPage = page.getByTestId("task-link-page");
    await expect(linkPage.getByTestId("popup-card")).toBeVisible();
    await expect(linkPage.getByTestId("allocation-section")).toHaveCount(0);
    await expect(linkPage.getByTestId("linked-items")).toHaveCount(0);
    await expect(linkPage.getByTestId("panel-menu")).toHaveCount(0);
    // Its own menu: the link to copy; no board for somebody signed out.
    await linkPage.getByTestId("shared-menu").click();
    await expect(page.getByTestId("shared-menu-copy")).toBeVisible();
    await expect(page.getByTestId("shared-menu-open-board")).toHaveCount(0);
    await page.keyboard.press("Escape");

    // Archived by the team: the same link still opens it.
    await signInAs(page, "Danh");
    await page.goto("/workspace/rmit/boards/task-allocation");
    const request = row(page, TITLE);
    await expect(request).toBeVisible({ timeout: 30_000 });
    await request.hover();
    await request.getByRole("button", { name: `More actions for ${TITLE}` }).click();
    await page.getByRole("menuitem", { name: "Archive" }).click();
    const confirm = page.getByRole("button", { name: /^Archive/ }).last();
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
    await expect(request).toHaveCount(0, { timeout: 20_000 });
    await page.goto(new URL(link).pathname);
    await expect(page.getByTestId("task-link-page")).toContainText(TITLE, { timeout: 30_000 });
    await expect(page.getByTestId("task-link-archived")).toBeVisible();
    // Signed in: the menu opens it where it is, the board's archive.
    await page.getByTestId("shared-menu").click();
    await page.getByTestId("shared-menu-open-board").click();
    await expect(page).toHaveURL(/\/workspace\/rmit\/boards\/[^/]+\/archive\?item=/, { timeout: 30_000 });

    // Switched off in the editor: the link closes.
    await setTaskLink(page, false);
    await page.goto(new URL(link).pathname);
    await expect(page.getByTestId("task-link-closed")).toContainText("switched off", { timeout: 30_000 });
  });
});
