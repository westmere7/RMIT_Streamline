import { expect, test, type Page } from "@playwright/test";
import { clickRowButton, futureDue, resetLocalData, row, signInAs } from "./helpers";

/**
 * The receipt's link to its task (v0.169.0), on the local demo: switched on in
 * the form editor, given on the receipt, opening the task read-only with
 * nobody signed in, the same link after the task is archived. Since v0.191.0
 * it opens the task's share: on and for anyone from the booking, then as the
 * task's Share settings say; the editor's switch closes the links already
 * given only when asked to.
 */

const TITLE = "Graduation banners task link";

async function signOut(page: Page) {
  await page.getByTestId("user-menu").click();
  await page.getByRole("menuitem", { name: /sign out/i }).click();
  await expect(page).toHaveURL(/\/login/, { timeout: 20_000 });
}

async function setTaskLink(page: Page, on: boolean, given: "keep" | "switch off" = "keep") {
  await page.goto("/workspace/rmit/book/form");
  await page.getByTestId("editor-tab-review").click();
  const toggle = page.getByTestId("editor-share-task-link");
  await expect(toggle).toBeVisible({ timeout: 30_000 });
  if ((await toggle.getAttribute("aria-checked")) !== String(on)) {
    await toggle.click();
    // Switched off: asked about the links already given.
    if (!on) {
      const ask = page.getByTestId("confirm-dialog");
      await expect(ask).toContainText("Switch off links already given?");
      if (given === "keep") await ask.getByTestId("confirm-cancel").click();
      else {
        await ask.getByTestId("confirm-action").click();
        await expect(page.getByText(/links? switched off/)).toBeVisible({ timeout: 20_000 });
      }
      await expect(ask).toHaveCount(0);
    }
  }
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
  await page.getByTestId("booking-due").fill(futureDue());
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

  test("the task's Share settings decide what the receipt link opens: Workspace hands over, New link retires it", async ({ page }) => {
    const title = "Share settings on the task link";
    await signInAs(page, "Danh");
    await setTaskLink(page, true);
    await signOut(page);
    const link = await bookAsVisitor(page, title);

    await signInAs(page, "Danh");
    await page.goto("/workspace/rmit/boards/task-allocation");
    await expect(row(page, title)).toBeVisible({ timeout: 30_000 });
    await clickRowButton(row(page, title), `Open ${title}`);
    const panel = page.getByTestId("item-panel");
    await panel.getByTestId("panel-menu").click();
    await page.getByTestId("panel-share").click();
    const dialog = page.getByTestId("share-item-dialog");
    await expect(dialog.getByTestId("share-link")).toHaveValue(link, { timeout: 15_000 });

    // Workspace only: the dialog says the requester is shut out, and the receipt link hands over to the share's own page.
    await dialog.getByTestId("share-access-private").click();
    await expect(dialog.getByTestId("share-receipt-note")).toContainText("can't open it");
    await page.goto(new URL(link).pathname);
    await expect(page).toHaveURL(/\/share\/item\/[a-z0-9]+$/, { timeout: 30_000 });

    // Back to anyone, then New link: the receipt address is retired and says so; the dialog shows the new address.
    await page.goto("/workspace/rmit/boards/task-allocation");
    await clickRowButton(row(page, title), `Open ${title}`);
    await panel.getByTestId("panel-menu").click();
    await page.getByTestId("panel-share").click();
    await dialog.getByTestId("share-access-public").click();
    await expect(dialog.getByTestId("share-access-public")).toHaveAttribute("aria-pressed", "true");
    await dialog.getByTestId("share-regenerate").click();
    await dialog.getByTestId("share-regenerate-confirm").click();
    await expect(dialog.getByTestId("share-link")).toHaveValue(/\/share\/item\/[a-z0-9]+$/, { timeout: 15_000 });
    await expect(dialog.getByTestId("share-receipt-note")).toHaveCount(0);
    const fresh = await dialog.getByTestId("share-link").inputValue();
    await page.goto(new URL(link).pathname);
    await expect(page.getByTestId("task-link-closed")).toHaveAttribute("data-reason", "replaced", { timeout: 30_000 });
    await page.goto(new URL(fresh).pathname);
    await expect(page.getByText(title).first()).toBeVisible({ timeout: 30_000 });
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
    // Shared already, by its booking: one link, on, for anyone, the receipt's own address; and the panel says so.
    const panel = page.getByTestId("item-panel");
    await expect(panel.getByTestId("panel-shared-badge")).toContainText("Shared", { timeout: 15_000 });
    await panel.getByTestId("panel-menu").click();
    await page.getByTestId("panel-share").click();
    const shareDialog = page.getByTestId("share-item-dialog");
    await expect(shareDialog.getByTestId("share-enabled")).toBeChecked({ timeout: 15_000 });
    await expect(shareDialog.getByTestId("share-access-public")).toHaveAttribute("aria-pressed", "true");
    await expect(shareDialog.getByTestId("share-link")).toHaveValue(link);
    await expect(shareDialog.getByTestId("share-receipt-note")).toContainText("booking receipt");
    await expect(shareDialog.getByTestId("share-booking-link")).toHaveCount(0);
    await shareDialog.getByRole("button", { name: "Close" }).click();
    await expect(shareDialog).toHaveCount(0);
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
    await page.getByTestId("booking-due").fill(futureDue());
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

    // The editor stops giving links, keeping the ones given: this one still opens.
    await setTaskLink(page, false, "keep");
    await page.goto(new URL(link).pathname);
    await expect(page.getByTestId("task-link-page")).toContainText(TITLE, { timeout: 30_000 });
    // Asked to switch those off too: it closes.
    await setTaskLink(page, true);
    await setTaskLink(page, false, "switch off");
    await page.goto(new URL(link).pathname);
    await expect(page.getByTestId("task-link-closed")).toHaveAttribute("data-reason", "off", { timeout: 30_000 });
    await expect(page.getByTestId("task-link-closed")).toContainText("switched off");
  });
});
