import { expect, test, type Page } from "@playwright/test";
import { clickRowButton, futureDue, resetLocalData, row, signInAs, switchAccount } from "./helpers";

/**
 * Task booking: the built-in Admin team and Task Allocation board, the four-step
 * booking wizard on the public link, the form editor's draft-and-publish, and a
 * manager allocating a request to a team board.
 */

const TASK_ALLOCATION_URL = "/workspace/rmit/boards/task-allocation";

/**
 * The destination is the Portal and Booking now, at the same URL. An
 * administrator lands on the portal, with the form editor one tab across. Two
 * booking forms since v0.156: the pop-up inside the app, signed in, and the one
 * external link (/rmit/booking).
 */
async function openBookPage(page: Page) {
  await page.getByTestId("sidebar-book-task").click();
  await expect(page).toHaveURL(/\/workspace\/rmit\/book$/);
  await openEditorTab(page);
  await expect(page.getByTestId("booking-editor")).toBeVisible({ timeout: 15_000 });
}

/** The in-app booking form: Task Allocation's Book via form, a pop-up signed in as the member. */
async function openBookingForm(page: Page) {
  await page.goto(TASK_ALLOCATION_URL);
  await page.getByTestId("book-via-form-button").click();
  await expect(page.getByTestId("book-via-form")).toBeVisible();
  await expect(page.getByTestId("booking-wizard")).toBeVisible({ timeout: 15_000 });
}

/** The form editor, opened from the Booking form card, for anyone who may shape the form. */
async function openEditorTab(page: Page) {
  const edit = page.getByTestId("booking-edit-form");
  await expect(edit).toBeVisible({ timeout: 15_000 });
  await edit.click();
  await expect(page).toHaveURL(/\/workspace\/rmit\/book\/form$/);
}

/** A stakeholder has no account here: signed in, the session answers for them and the form asks no name. */
async function signOut(page: Page) {
  await page.getByTestId("user-menu").click();
  await page.getByRole("menuitem", { name: /sign out/i }).click();
  await expect(page).toHaveURL(/\/login/, { timeout: 15_000 });
}

/** What step one asks for besides the title and the service: the department, how urgent, and by when. */
async function fillRequestBasics(page: Page) {
  await page.getByTestId("booking-department").click();
  await page.getByRole("option").first().click();
  await page.getByTestId("booking-priority").click();
  await page.getByTestId("booking-priority-high").click();
  await page.getByTestId("booking-due").fill(futureDue());
}

test.describe("task booking", () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalData(page);
  });

  test("an admin gets the built-in Admin team and Task Allocation board, which cannot be archived", async ({ page }) => {
    await signInAs(page, "Danh");
    // Created on first load; the sidebar picks it up once the context refreshes.
    // A panel of its own under the primary items, the name beside an "Admins" badge.
    const admin = page.getByTestId("sidebar-admin");
    await expect(admin).toBeVisible({ timeout: 15_000 });
    await admin.getByRole("link", { name: /^Admin\b/ }).first().click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Admin");
    await expect(page.getByTestId("team-built-in")).toBeVisible();
    await expect(page.getByRole("button", { name: "Archive" })).toHaveCount(0);
    await expect(page.getByRole("main").getByRole("link", { name: /Task Allocation/ })).toBeVisible();

    await page.goto(TASK_ALLOCATION_URL);
    await expect(page.getByTestId("board-table")).toBeVisible();
    await page.getByRole("button", { name: /board options/i }).click();
    await expect(page.getByRole("menuitem", { name: /archive board/i })).toHaveCount(0);
    await expect(page.getByRole("menuitem", { name: /delete board/i })).toHaveCount(0);
    await page.keyboard.press("Escape");
  });

  test("a member sees neither the Admin team nor the Task Allocation board", async ({ page }) => {
    // Let the owner create them first, then look as a plain member.
    await signInAs(page, "Danh");
    await openBookPage(page);
    await expect(page.getByTestId("booking-public-link")).toHaveAttribute("href", /\/rmit\/booking$/, { timeout: 15_000 });

    await page.getByTestId("user-menu").click();
    await page.getByRole("menuitem", { name: /sign out/i }).click();
    await signInAs(page, "Jun");
    await expect(page.getByTestId("sidebar-admin")).toHaveCount(0);
    await expect(page.getByTestId("sidebar-book-task")).toBeVisible();
    await page.goto(TASK_ALLOCATION_URL);
    await expect(page.getByText(/board not found|this board is private|don't have access to this board/i)).toBeVisible();
  });

  test("a stakeholder walks the four steps and the request lands on Task Allocation", async ({ page }) => {
    await signInAs(page, "Danh");
    await openBookPage(page);
    const link = page.getByTestId("booking-public-link");
    // The one external form: the workspace's short address, no key.
    await expect(link).toHaveAttribute("href", /\/rmit\/booking$/, { timeout: 15_000 });
    const publicUrl = (await link.getAttribute("href"))!;

    await signOut(page);
    await page.goto(publicUrl);
    await expect(page.getByTestId("booking-wizard")).toBeVisible({ timeout: 20_000 });

    // Step one: who is asking, and what kind of work it is. Nothing moves on
    // until the questions the form insists on are answered.
    await expect(page.getByTestId("booking-progress")).toHaveAccessibleName("Step 1 of 4: Overview");
    await page.getByTestId("booking-next").click();
    await expect(page.getByText("Pick the kind of work this is")).toBeVisible();
    await page.getByTestId("booking-name").fill("Priya Nair");
    await page.getByTestId("booking-email").fill("priya.nair@rmit.edu.au");
    // The department is picked from the workspace's own list, and only from it.
    await page.getByTestId("booking-department").click();
    await page.getByRole("option").first().click();
    await expect(page.getByTestId("booking-department")).toHaveAttribute("data-department", /.+/);
    await page.getByTestId("booking-title").fill("Open Day wayfinding posters");
    await page.getByTestId("booking-priority").click();
    await page.getByTestId("booking-priority-high").click();
    await page.getByTestId("booking-due").fill(futureDue());
    await page.getByTestId("booking-service-design").click();
    if (await page.getByTestId("booking-sub-print").count()) await page.getByTestId("booking-sub-print").click(); // only when the service offers work types (v0.99)
    await expect(page.getByTestId("booking-routing")).toContainText("allocation queue");
    await page.getByTestId("booking-next").click();

    // Step two: the Design brief, which nobody who picked Production would see.
    await expect(page.getByTestId("booking-step-brief")).toBeVisible();
    await expect(page.getByTestId("booking-answer-prod-where")).toHaveCount(0);
    await page.getByTestId("booking-next").click();
    await expect(page.getByText("What are you asking for? is required")).toBeVisible();
    await page.getByTestId("booking-answer-design-what").fill("Six A1 posters for the Brunswick campus, brand compliant and print ready.");
    await page.getByTestId("booking-answer-design-specs").fill("A1 portrait for print, plus 1080x1350 for Instagram.");
    await page.getByTestId("booking-answer-design-copy-yes-final-and-approved").click();
    await page.getByTestId("booking-next").click();

    // Step three: the deliverables, optional, one line each.
    await expect(page.getByTestId("booking-step-assets")).toBeVisible();
    const assets = page.getByTestId("booking-assets");
    await assets.getByTestId("asset-add-input").fill("A1 poster");
    await assets.getByTestId("asset-add-submit").click();
    const poster = assets.locator('[data-testid="asset-line"][data-asset-name="A1 poster"]');
    await expect(poster.getByTestId("asset-quantity")).toBeVisible({ timeout: 15_000 });
    await poster.getByTestId("asset-quantity").fill("6");
    await poster.getByTestId("asset-notes").fill("594×841 mm, CMYK, print ready");
    await assets.getByTestId("asset-add-input").fill("Instagram tile");
    await assets.getByTestId("asset-add-input").press("Enter");
    await expect(assets.getByTestId("asset-line")).toHaveCount(2, { timeout: 15_000 });
    await page.getByTestId("booking-next").click();

    // Step four: the recap, and only then is anything sent.
    const review = page.getByTestId("booking-step-review");
    await expect(review).toBeVisible();
    // "Design — Print" when the service offers work types (v0.99), "Design" when it offers none.
    await expect(review).toContainText(/Design( — Print)?/);
    await expect(review).toContainText("Six A1 posters for the Brunswick campus");
    // The ticket is a number in the team's series, so it cannot be known before
    // the booking lands. The receipt is where the stakeholder first sees it.
    await expect(page.getByTestId("booking-ticket-preview")).toHaveCount(0);
    await page.getByTestId("booking-submit").click();

    await expect(page.getByTestId("booking-receipt")).toBeVisible();
    await expect(page.getByTestId("booking-ticket")).toHaveText(/^CP_\d{3,}$/);
    await expect(page.getByTestId("booking-receipt")).toContainText("allocation queue");
    await expect(page.getByTestId("booking-receipt")).toContainText("2 assets");
    // Whatever the team wrote back is on the receipt.
    await expect(page.getByTestId("booking-auto-reply")).toContainText("we have your request");

    // Back inside: the request is on Task Allocation with its answers in the columns.
    await signInAs(page, "Danh");
    await page.goto(TASK_ALLOCATION_URL);
    const request = row(page, "Open Day wayfinding posters");
    await expect(request).toBeVisible();
    // The Requester cell: the person, first name and address.
    await expect(request).toContainText("Priya");
    await expect(request).toContainText("priya.nair@rmit.edu.au");
    await expect(request).toContainText("Design");
    await expect(request).toContainText("High");
    // The asset lines are deliverables on the Assets tab, not subitems on the board.
    await expect(request.getByRole("button", { name: /subitems/i })).toHaveCount(0);
    await clickRowButton(request, "Open Open Day wayfinding posters");
    const panel = page.getByTestId("item-panel");
    // The brief is the description, composed from the service and the answers.
    await expect(panel).toContainText(/Design (Work types|Booked by)/);
    // Numbered on from Overview's four parts (v0.206.0).
    await expect(panel).toContainText("5. What are you asking for?");
    await panel.getByTestId("tab-assets").click();
    await expect(panel.getByTestId("asset-line")).toHaveCount(2, { timeout: 20_000 });
    await expect(panel.locator('[data-testid="asset-line"][data-asset-name="A1 poster"]')).toBeVisible();
    await expect(panel.locator('[data-testid="asset-line"][data-asset-name="Instagram tile"]')).toBeVisible();
  });

  test("the recap goes back to the step that owns each answer", async ({ page }) => {
    await signInAs(page, "Danh");
    await openBookingForm(page);
    await page.getByTestId("booking-title").fill("Alumni magazine cover");
    await fillRequestBasics(page);
    await page.getByTestId("booking-service-design").click();
    if (await page.getByTestId("booking-sub-print").count()) await page.getByTestId("booking-sub-print").click(); // only when the service offers work types (v0.99)
    await page.getByTestId("booking-next").click();
    await page.getByTestId("booking-answer-design-what").fill("Cover artwork for the spring alumni magazine.");
    await page.getByTestId("booking-answer-design-specs").fill("Portrait, with masthead space at the top.");
    await page.getByTestId("booking-answer-design-copy-yes-final-and-approved").click();
    await page.getByTestId("booking-next").click();
    await page.getByTestId("booking-skip-assets").click();

    await expect(page.getByTestId("booking-step-review")).toBeVisible();
    await page.getByTestId("booking-recap-edit-the-request").click();
    await expect(page.getByTestId("booking-step-basics")).toBeVisible();
    // The bar walks back to the recap, because that step has already been reached.
    await page.getByTestId("booking-progress-review").click();
    await expect(page.getByTestId("booking-step-review")).toBeVisible();
  });

  test("old booking links move to the one external form", async ({ page }) => {
    // The keyed link and the members' page both land on /rmit/booking; the workspace was already in them.
    await page.goto("/book/rmit/anyoldkeyanyoldkeyanyoldk");
    await expect(page).toHaveURL(/\/rmit\/booking$/);
    await expect(page.getByTestId("booking-wizard")).toBeVisible({ timeout: 20_000 });
    await page.goto("/book/rmit");
    await expect(page).toHaveURL(/\/rmit\/booking$/);
  });

  test("a member books from inside the app and a manager allocates it to a team board", async ({ page }) => {
    await signInAs(page, "Danh");
    // Booking inside the app is the pop-up, filled in from the account.
    await openBookingForm(page);
    await expect(page.getByTestId("booking-known-requester")).toContainText("Danh Nguyen");
    await expect(page.getByTestId("booking-name")).toHaveCount(0);
    await page.getByTestId("booking-title").fill("Alumni magazine cover");
    await fillRequestBasics(page);
    await page.getByTestId("booking-service-design").click();
    if (await page.getByTestId("booking-sub-print").count()) await page.getByTestId("booking-sub-print").click(); // only when the service offers work types (v0.99)
    await page.getByTestId("booking-next").click();
    await page.getByTestId("booking-answer-design-what").fill("Cover artwork for the spring alumni magazine.");
    await page.getByTestId("booking-answer-design-specs").fill("Portrait, with masthead space at the top.");
    await page.getByTestId("booking-answer-design-copy-yes-final-and-approved").click();
    await page.getByTestId("booking-next").click();
    await page.getByTestId("booking-skip-assets").click();
    await page.getByTestId("booking-submit").click();
    await expect(page.getByTestId("booking-receipt")).toBeVisible();
    // The pop-up closes on the board it was opened from, and the request is on it.
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("book-via-form")).toHaveCount(0);
    await clickRowButton(row(page, "Alumni magazine cover"), "Open Alumni magazine cover");

    await expect(page.getByTestId("item-panel")).toBeVisible();
    await expect(page.getByTestId("allocation-section")).toBeVisible();
    await page.getByTestId("allocation-target").click();
    await page.getByTestId("allocation-board-rmitinerary-2026").click();
    await page.getByTestId("allocation-submit").click();
    // Out of Booked by Form for good: asked first, in allocation's words.
    await expect(page.getByTestId("confirm-dialog")).toContainText("Allocate this request to RMITinerary 2026?");
    await page.getByTestId("confirm-action").click();
    // The request moves rather than being copied, so the panel showing it on
    // Task Allocation has nothing left to show and closes behind it.
    await expect(page.getByTestId("item-panel")).toHaveCount(0, { timeout: 15_000 });
    await expect(row(page, "Alumni magazine cover")).toHaveCount(0);
    // Said in allocation's words, with a way straight to it.
    const toast = page.locator("[data-sonner-toast]").filter({ hasText: "Allocated to RMITinerary 2026" });
    await expect(toast).toBeVisible();
    await toast.getByRole("button", { name: "Open" }).click();
    await expect(page).toHaveURL(/\/boards\/rmitinerary-2026/);
    await expect(page.getByTestId("item-panel").or(page.getByTestId("item-popup"))).toContainText("Alumni magazine cover", { timeout: 15_000 });

    // It is on the team board, and it kept its name.
    await page.goto("/workspace/rmit/boards/rmitinerary-2026");
    await expect(row(page, "Alumni magazine cover")).toBeVisible();
  });

  test("the booking link as a QR code, in a pop-up, gone while the form is off (v0.202.6)", async ({ page }) => {
    await signInAs(page, "Danh");
    await page.goto("/workspace/rmit/book");
    const qr = page.getByTestId("portal-booking-qr");
    await expect(qr).toBeVisible({ timeout: 20_000 });
    await qr.click();
    const dialog = page.getByTestId("portal-booking-qr-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("portal-booking-qr-image").locator("svg")).toBeVisible();
    await expect(dialog).toContainText("/rmit/booking");
    const [download] = await Promise.all([page.waitForEvent("download"), dialog.getByTestId("portal-booking-qr-download").click()]);
    expect(download.suggestedFilename()).toBe("rmit-booking-qr.png");
    await page.keyboard.press("Escape");
    await page.getByTestId("portal-allow-booking").click();
    await expect(qr).toHaveCount(0);
  });

  test("admins are told where a booking went: here, waiting on Task Allocation (v0.202.5)", async ({ page }) => {
    await signInAs(page, "Danh");
    await openBookingForm(page);
    await page.getByTestId("booking-title").fill("Alumni magazine cover");
    await fillRequestBasics(page);
    await page.getByTestId("booking-service-design").click();
    if (await page.getByTestId("booking-sub-print").count()) await page.getByTestId("booking-sub-print").click();
    await page.getByTestId("booking-next").click();
    await page.getByTestId("booking-answer-design-what").fill("Cover artwork for the spring alumni magazine.");
    await page.getByTestId("booking-answer-design-specs").fill("Portrait, with masthead space at the top.");
    await page.getByTestId("booking-answer-design-copy-yes-final-and-approved").click();
    await page.getByTestId("booking-next").click();
    await page.getByTestId("booking-skip-assets").click();
    await page.getByTestId("booking-submit").click();
    await expect(page.getByTestId("booking-receipt")).toBeVisible();

    // Another admin's inbox says what happened to it, in full.
    await page.keyboard.press("Escape");
    await switchAccount(page, "Emily");
    await page.goto("/workspace/rmit/inbox");
    const alert = page.getByText("Danh Nguyen booked “Alumni magazine cover”: waiting on Task Allocation");
    await expect(alert).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/^Open it on Task Allocation to allocate it\. Due /)).toBeVisible();
  });

  test("an admin builds a service in a draft, and nothing changes until it is published", async ({ page }) => {
    await signInAs(page, "Danh");
    await openBookPage(page);
    const publicUrl = (await page.getByTestId("booking-public-link").getAttribute("href"))!;

    // A service of the workspace's own, with a question of its own. Adding one
    // picks it, and its settings open under the cards.
    await page.getByTestId("editor-add-service").click();
    const panel = page.getByTestId("editor-service-panel-new-service");
    await expect(panel).toBeVisible();
    await panel.getByTestId("editor-service-name-new-service").fill("Web");
    // A service's work types are switched on from the workspace's own list (v0.99);
    // the demo has none, so this service offers none.
    // Its questions are on step two, which opens on the service just added (the per-card "Brief" button went in v0.121.1).
    await page.getByTestId("editor-tab-brief").click();
    await expect(page.getByTestId("brief-builder")).toBeVisible();
    // Step two opens on Web's brief: the service picker names it.
    await expect(page.getByTestId("editor-brief-service-picker")).toContainText("Web");
    await page.getByTestId("brief-add-short").click();
    const block = page.locator('[data-testid^="editor-block-"]').first();
    await block.getByLabel("Question", { exact: true }).fill("Which page is it?");
    // New questions start required (v0.104.2); the card has a rich-text switch too (v0.106).
    await expect(block.getByRole("switch", { name: "Required" })).toHaveAttribute("aria-checked", "true");

    // Not served until published: the public link, in another tab, is still on the form it was on.
    const visitor = await page.context().newPage();
    await visitor.goto(publicUrl);
    await expect(visitor.getByTestId("booking-services")).toBeVisible();
    await expect(visitor.getByTestId("booking-service-web")).toHaveCount(0);
    await visitor.close();

    // Published, and now everybody has it.
    await page.getByTestId("booking-editor-publish").click();
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByTestId("booking-editor-publish")).toBeDisabled({ timeout: 15_000 });

    await signOut(page);
    await page.goto(publicUrl);
    await page.getByTestId("booking-name").fill("Priya Nair");
    await page.getByTestId("booking-email").fill("priya.nair@rmit.edu.au");
    await page.getByTestId("booking-title").fill("Open Day landing page");
    await fillRequestBasics(page);
    await page.getByTestId("booking-service-web").click();
    if (await page.getByTestId("booking-sub-landing-page").count()) await page.getByTestId("booking-sub-landing-page").click(); // only when the service offers work types (v0.99)
    await page.getByTestId("booking-next").click();

    // Its one question is required, and its answer becomes the brief.
    await page.getByTestId("booking-next").click();
    await expect(page.getByText("Which page is it? is required")).toBeVisible();
    await page.locator('[data-testid^="booking-answer-"]').first().fill("The Open Day hub page");
    await page.getByTestId("booking-next").click();
    await page.getByTestId("booking-skip-assets").click();
    await page.getByTestId("booking-submit").click();
    await expect(page.getByTestId("booking-receipt")).toBeVisible();

    await signInAs(page, "Danh");
    await page.goto(TASK_ALLOCATION_URL);
    await expect(page.getByTestId("board-table")).toBeVisible();
    const request = row(page, "Open Day landing page");
    await expect(request).toContainText("Web");
    await clickRowButton(request, "Open Open Day landing page");
    await expect(page.getByTestId("item-panel")).toContainText("The Open Day hub page");
  });

  test("a date question asks for a day or a span, with times when it wants them (v0.201)", async ({ page }) => {
    await signInAs(page, "Danh");
    await openBookPage(page);
    const publicUrl = (await page.getByTestId("booking-public-link").getAttribute("href"))!;
    await page.getByTestId("editor-add-service").click();
    await page.getByTestId("editor-service-panel-new-service").getByTestId("editor-service-name-new-service").fill("Shoot");
    await page.getByTestId("editor-tab-brief").click();
    await expect(page.getByTestId("editor-brief-service-picker")).toContainText("Shoot");

    // Added as one date; a range and a time are switched on in its card.
    await page.getByTestId("brief-add-date").click();
    const block = page.locator('[data-testid^="editor-block-"]').first();
    const id = (await block.getAttribute("data-testid"))!.replace("editor-block-", "");
    await block.getByLabel("Question", { exact: true }).fill("When is the shoot?");
    await page.getByTestId(`editor-block-date-range-${id}-range`).click();
    await page.getByTestId(`editor-block-date-time-${id}`).click();
    await expect(page.getByTestId(`editor-block-date-time-${id}`)).toHaveAttribute("aria-checked", "true");

    await page.getByTestId("booking-editor-publish").click();
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByTestId("booking-editor-publish")).toBeDisabled({ timeout: 15_000 });

    await signOut(page);
    await page.goto(publicUrl);
    await page.getByTestId("booking-name").fill("Priya Nair");
    await page.getByTestId("booking-email").fill("priya.nair@rmit.edu.au");
    await page.getByTestId("booking-title").fill("Open Day shoot");
    await fillRequestBasics(page);
    await page.getByTestId("booking-service-shoot").click();
    await page.getByTestId("booking-next").click();

    // Two boxes, From and To, each a date and a time.
    const start = page.getByTestId(`booking-answer-${id}`);
    const end = page.getByTestId(`booking-answer-${id}-end`);
    await expect(start).toHaveAttribute("type", "datetime-local");
    await expect(end).toHaveAttribute("type", "datetime-local");
    await page.getByTestId("booking-next").click();
    await expect(page.getByText("When is the shoot? is required")).toBeVisible();
    await start.fill("2026-12-14T09:00");
    await end.fill("2026-12-12T17:30");
    await page.getByTestId("booking-next").click();
    await expect(page.getByText("The end is before the start")).toBeVisible();
    await end.fill("2026-12-15T17:30");
    await page.getByTestId("booking-next").click();
    await page.getByTestId("booking-skip-assets").click();
    await expect(page.getByTestId("booking-wizard")).toContainText("14 Dec 2026, 9:00 am – 15 Dec 2026, 5:30 pm");
    await page.getByTestId("booking-submit").click();
    await expect(page.getByTestId("booking-receipt")).toBeVisible();

    // The answer is in the brief, as a span.
    await signInAs(page, "Danh");
    await page.goto(TASK_ALLOCATION_URL);
    await expect(page.getByTestId("board-table")).toBeVisible();
    await clickRowButton(row(page, "Open Day shoot"), "Open Open Day shoot");
    await expect(page.getByTestId("item-panel")).toContainText("14 Dec 2026, 9:00 am – 15 Dec 2026, 5:30 pm");
  });

  test("saved blocks go by their question: saved at once, duplicated, and edited in a pop-up with Save and Discard (v0.206.0)", async ({ page }) => {
    await signInAs(page, "Danh");
    await openBookPage(page);
    await page.getByTestId("editor-tab-brief").click();
    // Saved at once, under the question itself: nothing to name.
    const question = (await page.getByTestId("brief-blocks").getByLabel("Question", { exact: true }).first().innerText()).trim();
    await page.locator('[data-testid^="editor-block-save-"]').first().click();
    await expect(page.getByText(`Saved “${question}”`)).toBeVisible();

    const menu = page.getByTestId("brief-saved-blocks-menu");
    await page.getByTestId("brief-saved-blocks").click();
    // One line a row: the question, and nothing under it.
    await expect(menu.getByTestId(/^saved-block-insert-/).first()).toHaveText(question);
    await menu.getByRole("button", { name: `Duplicate saved block ${question}` }).click();
    await expect(menu.getByRole("button", { name: `Edit saved block ${question} (copy)` })).toBeVisible();

    // Edited in a pop-up with no name field, that holds open over unsaved changes; Discard drops them and the menu comes back.
    await menu.getByRole("button", { name: `Edit saved block ${question} (copy)` }).click();
    const dialog = page.getByTestId("saved-block-edit-dialog");
    await expect(dialog).toBeVisible();
    await expect(menu).toHaveCount(0);
    await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveCount(0);
    const label = dialog.getByRole("textbox", { name: "Question" });
    await label.fill("When does it go out?");
    await page.keyboard.press("Escape");
    await expect(page.getByText("Save or discard the changes first")).toBeVisible();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Discard" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(menu.getByRole("button", { name: `Edit saved block ${question} (copy)` })).toBeVisible();

    // Saved: the row goes by the new question.
    await menu.getByRole("button", { name: `Edit saved block ${question} (copy)` }).click();
    await label.fill("When does it go out?");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(menu.getByRole("button", { name: "Edit saved block When does it go out?" })).toBeVisible();
    await expect(menu.getByRole("button", { name: `Edit saved block ${question}`, exact: true })).toBeVisible();
    await expect(page.getByTestId("brief-saved-blocks")).toContainText("2");
  });

  test("a service's right-click menu renames, duplicates, stashes and deletes it, asking first (v0.203.0)", async ({ page }) => {
    await signInAs(page, "Danh");
    await openBookPage(page);
    await page.getByTestId("editor-add-service").click();

    // Rename, in a small pop-up; Enter saves.
    await page.getByTestId("editor-service-new-service").click({ button: "right" });
    await page.getByTestId("service-menu-rename").click();
    const rename = page.getByTestId("rename-service-dialog");
    await rename.getByTestId("rename-service-input").fill("Motion");
    await page.keyboard.press("Enter");
    await expect(rename).toHaveCount(0);
    const motion = page.getByTestId("editor-service-motion");
    await expect(motion).toBeVisible();

    // The same menu from a settings icon beside the drag handle, shown on hover; no tick on the picked card.
    const settings = page.getByTestId("editor-service-settings-motion");
    await page.getByTestId("editor-service-label").hover();
    await expect(settings).toHaveCSS("opacity", "0");
    await expect(motion.locator("svg.lucide-circle-check")).toHaveCount(0);
    await motion.hover();
    await expect(settings).toHaveCSS("opacity", "1");
    await settings.click();
    await page.getByTestId("service-menu-duplicate").click();
    await expect(page.getByTestId("editor-service-motion-copy")).toBeVisible();
    await expect(page.getByRole("menu")).toHaveCount(0);

    // Stashed: the Stashed list appears beside Add a service.
    await expect(page.getByTestId("editor-stashed-services")).toHaveCount(0);
    await motion.click({ button: "right" });
    await page.getByTestId("service-menu-stash").click();
    await expect(page.getByText("Stashed “Motion”")).toBeVisible();
    await expect(page.getByTestId("editor-stashed-services")).toContainText("1");

    // Delete asks first, and Cancel keeps it.
    await motion.click({ button: "right" });
    await page.getByTestId("service-menu-delete").click();
    const ask = page.getByRole("alertdialog");
    await expect(ask).toContainText("Delete Motion?");
    await ask.getByRole("button", { name: "Cancel" }).click();
    await expect(motion).toBeVisible();
    await motion.click({ button: "right" });
    await page.getByTestId("service-menu-delete").click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete service" }).click();
    await expect(motion).toHaveCount(0);

    // Back from the stash, as a copy.
    await page.getByTestId("editor-stashed-services").click();
    await page.getByTestId("stashed-service-motion").click();
    await expect(page.getByTestId("editor-service-motion")).toBeVisible();

    // The same menu in step two's service picker.
    await page.getByTestId("editor-tab-brief").click();
    await page.getByTestId("editor-brief-service-picker").click();
    await page.getByTestId("editor-brief-service-motion").click({ button: "right" });
    await page.getByTestId("service-menu-rename").click();
    await rename.getByTestId("rename-service-input").fill("Motion graphics");
    await rename.getByTestId("rename-service-save").click();
    await expect(page.getByTestId("editor-brief-service-picker")).toContainText("Motion graphics");

    // Deleting from the stash asks first too.
    await page.getByTestId("editor-tab-basics").click();
    await page.getByTestId("editor-stashed-services").click();
    await page.getByTestId("stashed-service-delete-motion").click();
    const askStash = page.getByRole("alertdialog");
    await expect(askStash).toContainText("Forms already using it keep their copy");
    await askStash.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByTestId("editor-stashed-services")).toHaveCount(0);
    await expect(page.getByTestId("editor-service-motion-graphics")).toBeVisible();
  });

  test("Overview takes blocks of its own among parts that move but stay, and their answers end the brief (v0.204.0)", async ({ page }) => {
    // Builds, publishes, books and opens the task: longer than most.
    test.setTimeout(90_000);
    await signInAs(page, "Danh");
    await openBookPage(page);
    const publicUrl = (await page.getByTestId("booking-public-link").getAttribute("href"))!;
    await expect(page.getByTestId("editor-tab-basics")).toContainText("Overview");
    await expect(page.getByTestId("editor-tab-brief")).toContainText("Details");

    const builder = page.getByTestId("basics-blocks");
    const order = () => builder.locator("[data-editor-block] > [data-testid]").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")!).filter((id) => !id.includes("-insert-")));
    await expect.poll(order).toEqual(["editor-title-block", "editor-request-block", "editor-service-question"]);
    // The fixed parts move by a handle, and can't be duplicated or removed.
    for (const id of ["editor-title-block", "editor-request-block", "editor-service-question"]) {
      await expect(page.getByTestId(`${id}-drag`)).toBeVisible();
      await expect(page.getByTestId(id).locator('[data-testid^="editor-block-copy-"], [data-testid^="editor-block-remove-"]')).toHaveCount(0);
    }

    // A question of Overview's own, required as every new question is.
    await page.getByTestId("basics-add-short").click();
    const added = builder.locator('[data-testid^="editor-block-b-"]').last();
    const blockId = (await added.getAttribute("data-testid"))!.replace("editor-block-", "");
    await added.getByLabel("Question", { exact: true }).fill("Budget code");
    await expect(added.getByRole("switch", { name: "Required" })).toHaveAttribute("aria-checked", "true");
    await expect.poll(order).toEqual(["editor-title-block", "editor-request-block", "editor-service-question", `editor-block-${blockId}`]);

    // Moved above the service, and Needed by moved below it, each on its own.
    // From the keyboard: a grip's arrow keys move its entry one place.
    const move = async (handle: string, key: "ArrowUp" | "ArrowDown", times: number) => {
      await page.getByTestId(handle).focus();
      for (let i = 0; i < times; i++) await page.keyboard.press(key);
    };
    // By mouse: dragged up onto the (tall) Service part, anywhere on it, it goes just above it.
    const grip = page.getByTestId(`editor-block-drag-${blockId}`);
    await grip.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const from = (await grip.boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, from.y - 20, { steps: 4 });
    await page.mouse.move(from.x + from.width / 2, from.y - 200, { steps: 12 });
    await page.mouse.up();
    await expect.poll(order).toEqual(["editor-title-block", "editor-request-block", `editor-block-${blockId}`, "editor-service-question"]);
    await move("editor-request-block-drag", "ArrowDown", 2);
    await expect.poll(order).toEqual(["editor-title-block", `editor-block-${blockId}`, "editor-service-question", "editor-request-block"]);

    // Saved blocks work on both steps: saved on Details, added on Overview, then removed again.
    await page.getByTestId("editor-tab-brief").click();
    await page.locator('[data-testid^="editor-block-save-"]').first().click();
    await expect(page.getByText(/^Saved “/)).toBeVisible();
    await page.getByTestId("editor-tab-basics").click();
    await expect.poll(order).toEqual(["editor-title-block", `editor-block-${blockId}`, "editor-service-question", "editor-request-block"]);
    await page.getByTestId("basics-saved-blocks").click();
    await page.getByTestId("basics-saved-blocks-menu").getByTestId(/^saved-block-insert-/).first().click();
    await expect.poll(async () => (await order()).length).toBe(5);
    const inserted = (await order())[4]!;
    await page.getByTestId(inserted.replace("editor-block-", "editor-block-remove-")).click();
    // Deleting asks first (Editor settings, on by default).
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete", exact: true }).click();
    await expect.poll(order).toEqual(["editor-title-block", `editor-block-${blockId}`, "editor-service-question", "editor-request-block"]);

    // The preview runs it in that order, the service set apart.
    await page.getByTestId("booking-editor-preview").click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Form in the editor" }).click();
    const preview = page.getByTestId("booking-preview");
    await expect(preview.getByTestId("booking-progress")).toHaveAccessibleName("Step 1 of 4: Overview");
    const top = async (id: string) => (await preview.getByTestId(id).boundingBox())!.y;
    expect(await top("booking-title")).toBeLessThan(await top(`booking-answer-${blockId}`));
    expect(await top(`booking-answer-${blockId}`)).toBeLessThan(await top("booking-service-block"));
    expect(await top("booking-service-block")).toBeLessThan(await top("booking-due"));
    await page.getByTestId("booking-preview-close").click();

    await page.getByTestId("booking-editor-publish").click();
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByTestId("booking-editor-publish")).toBeDisabled({ timeout: 15_000 });

    // A stakeholder can't leave Overview without it, and its answer comes last in the brief.
    await signOut(page);
    await page.goto(publicUrl);
    await expect(page.getByTestId("booking-wizard")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("booking-name").fill("Priya Nair");
    await page.getByTestId("booking-email").fill("priya.nair@rmit.edu.au");
    await page.getByTestId("booking-title").fill("Open Day budget posters");
    await fillRequestBasics(page);
    await page.getByTestId("booking-service-design").click();
    if (await page.getByTestId("booking-sub-print").count()) await page.getByTestId("booking-sub-print").click();
    await page.getByTestId("booking-next").click();
    await expect(page.getByText("Budget code is required")).toBeVisible();
    await expect(page.getByTestId("booking-progress")).toHaveAccessibleName("Step 1 of 4: Overview");
    await page.getByTestId(`booking-answer-${blockId}`).fill("MKT-204");
    await page.getByTestId("booking-next").click();
    await expect(page.getByTestId("booking-progress")).toHaveAccessibleName("Step 2 of 4: Details");
    await page.getByTestId("booking-answer-design-what").fill("Six A1 posters.");
    await page.getByTestId("booking-answer-design-specs").fill("A1 portrait.");
    await page.getByTestId("booking-answer-design-copy-yes-final-and-approved").click();
    await page.getByTestId("booking-next").click();
    await page.getByTestId("booking-skip-assets").click();
    await expect(page.getByTestId("booking-recap-brief")).toContainText("MKT-204");
    await page.getByTestId("booking-submit").click();
    await expect(page.getByTestId("booking-receipt")).toBeVisible();

    await signInAs(page, "Danh");
    await page.goto(TASK_ALLOCATION_URL);
    const request = row(page, "Open Day budget posters");
    await clickRowButton(request, "Open Open Day budget posters");
    const panel = page.getByTestId("item-panel");
    await expect(panel).toContainText("MKT-204");
    const text = await panel.innerText();
    // The form's order and numbering: Who is asking 1, task name 2, Budget code 3, service 4,
    // Needed by 5 (moved below it); Details carries on from 6.
    expect(text).toContain("3. Budget code");
    expect(text.indexOf("3. Budget code")).toBeLessThan(text.indexOf("6. What are you asking for?"));
  });

  test("right-click menus across the form editor: blocks, fixed parts, choices, saved blocks and stashed services (v0.205.0)", async ({ page }) => {
    await signInAs(page, "Danh");
    await openBookPage(page);
    const builder = page.getByTestId("basics-blocks");
    const menu = page.getByTestId("context-menu");
    const blockIds = () => builder.locator("[data-editor-block] > [data-testid^=editor-block-b-]").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")!.replace("editor-block-", "")));
    const rightClick = async (testId: string) => {
      // One menu at a time: the last one has finished closing first.
      await expect(menu).toHaveCount(0);
      await page.getByTestId(testId).click({ button: "right", position: { x: 8, y: 16 } });
    };

    // Two questions of Overview's own.
    await page.getByTestId("basics-add-short").click();
    await page.getByTestId("basics-add-short").click();
    const [a, b] = await blockIds();
    await page.getByTestId(`editor-block-${a}`).getByLabel("Question", { exact: true }).fill("First");
    await page.getByTestId(`editor-block-${b}`).getByLabel("Question", { exact: true }).fill("Second");

    // A block: Move down, Make optional, Duplicate, Save as a block, Delete.
    await rightClick(`editor-block-${a}`);
    await expect(menu.getByTestId("block-menu-down")).toBeEnabled();
    await menu.getByTestId("block-menu-down").click();
    await expect.poll(blockIds).toEqual([b, a]);
    await rightClick(`editor-block-${a}`);
    await expect(menu.getByTestId("block-menu-down")).toHaveAttribute("data-disabled", "");
    await menu.getByTestId("block-menu-required").click();
    await expect(page.getByTestId(`editor-block-required-${a}`)).toHaveAttribute("aria-checked", "false");
    await rightClick(`editor-block-${a}`);
    await menu.getByTestId("block-menu-duplicate").click();
    await expect.poll(async () => (await blockIds()).length).toBe(3);
    await rightClick(`editor-block-${a}`);
    await menu.getByTestId("block-menu-save").click();
    await expect(page.getByText("Saved “First”")).toBeVisible();
    const copy = (await blockIds())[2]!;
    await rightClick(`editor-block-${copy}`);
    await menu.getByTestId("block-menu-delete").click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete", exact: true }).click();
    await expect.poll(blockIds).toEqual([b, a]);

    // A text box being typed in keeps the browser's own menu, for paste.
    const label = page.getByTestId(`editor-block-${b}`).getByLabel("Question", { exact: true });
    await label.click();
    await label.click({ button: "right" });
    await expect(menu).toHaveCount(0);
    await page.keyboard.press("Escape");

    // The fixed parts: Needed by and urgency switches what it asks; the service part adds a service.
    await rightClick("editor-request-block");
    await menu.getByTestId("basics-menu-ask-priority").click();
    await expect(page.getByTestId("editor-ask-priority")).toHaveAttribute("aria-checked", "false");
    await rightClick("editor-request-block");
    await menu.getByTestId("basics-menu-ask-priority").click();
    await expect(page.getByTestId("editor-ask-priority")).toHaveAttribute("aria-checked", "true");
    await rightClick("editor-service-question");
    await expect(menu.getByTestId("block-menu-up")).toBeVisible();
    await menu.getByTestId("basics-menu-add-service").click();
    await expect(page.getByTestId("editor-service-new-service")).toBeVisible();

    // A choice: its own menu alone, not the question's too; Move right, Delete.
    await page.getByTestId("basics-add-single").click();
    const single = (await blockIds()).at(-1)!;
    const chips = page.getByTestId(`editor-block-options-${single}`).getByLabel("Choice", { exact: true });
    await expect(chips).toHaveCount(2);
    const first = await chips.nth(0).inputValue();
    await expect(menu).toHaveCount(0);
    await chips.nth(0).click({ button: "right" });
    await expect(menu).toHaveCount(1);
    await expect(menu.getByTestId("block-menu-delete")).toHaveCount(0);
    await menu.getByTestId("choice-menu-on").click();
    await expect(chips.nth(1)).toHaveValue(first);
    await expect(menu).toHaveCount(0);
    await chips.nth(1).click({ button: "right" });
    await menu.getByTestId("choice-menu-delete").click();
    await expect(chips).toHaveCount(1);

    // A saved block's row: Insert.
    const before = (await blockIds()).length;
    await page.getByTestId("basics-saved-blocks").click();
    await page.getByTestId("basics-saved-blocks-menu").getByTestId(/^saved-block-insert-/).first().click({ button: "right" });
    await menu.getByTestId("saved-block-menu-insert").click();
    await expect.poll(async () => (await blockIds()).length).toBe(before + 1);

    // A stashed service's row: Add to this form.
    await expect(menu).toHaveCount(0);
    await page.getByTestId("editor-service-brand").click({ button: "right" });
    await menu.getByTestId("service-menu-stash").click();
    await expect(menu).toHaveCount(0);
    await page.getByTestId("editor-stashed-services").click();
    await page.getByTestId("stashed-service-brand").click({ button: "right" });
    await menu.getByTestId("stashed-menu-add").click();
    await expect(page.getByTestId("editor-service-brand-2")).toBeVisible();
  });

  test("Editor settings fade the other blocks while one is edited, and every part that asks something wears a number (v0.206.0)", async ({ page }) => {
    await signInAs(page, "Danh");
    await openBookPage(page);
    // The copy-link button gave way to Editor settings.
    await expect(page.getByTestId("booking-copy-link")).toHaveCount(0);
    // Each kind says what it is for, at once, on hover: in the add row and in the plus between blocks.
    await page.getByTestId("basics-add-long").hover();
    await expect(page.getByRole("tooltip")).toContainText("A paragraph or more");
    await page.getByTestId("basics-insert-1-button").hover();
    await page.getByTestId("basics-insert-1-button").click();
    await page.getByTestId("basics-insert-1-date").hover();
    await expect(page.getByRole("tooltip").filter({ hasText: "One date or a range" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByTestId("basics-add-short").click();
    const added = page.getByTestId("basics-blocks").locator('[data-testid^="editor-block-b-"]').last();
    // Numbers: Who is asking 1, task name 2, Needed by 3, Service 4, the new question 5.
    await expect(page.getByTestId("editor-requester-block")).toContainText("1");
    await expect(page.getByTestId("editor-title-block")).toContainText("2");
    await expect(page.getByTestId("editor-service-question").locator("header, div").first()).toContainText("4");
    await expect(added).toContainText("5");
    // Details carries on: its first question is 6.
    await page.getByTestId("editor-tab-brief").click();
    await expect(page.locator('[data-testid^="editor-block-"]').first()).toContainText("6");
    await page.getByTestId("editor-tab-basics").click();

    // On by default: editing one block fades the rest.
    const title = page.getByTestId("editor-title-block").locator("xpath=ancestor::*[@data-fade-unit][1]");
    await added.getByLabel("Question", { exact: true }).click();
    await expect(title).toHaveCSS("opacity", "0.4");
    await expect(added.locator("xpath=ancestor::*[@data-fade-unit][1]")).toHaveCSS("opacity", "1");
    // Switched off, nothing fades; kept in this browser after a reload.
    await page.getByTestId("booking-editor-settings").click();
    await expect(page.getByTestId("editor-setting-fade")).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("editor-setting-fade").click();
    await page.keyboard.press("Escape");
    await added.getByLabel("Question", { exact: true }).click();
    await expect(title).toHaveCSS("opacity", "1");
    await page.reload();
    await expect(page.getByTestId("booking-editor")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("booking-editor")).not.toHaveAttribute("data-focus-fade", "on");

    const settings = async () => {
      await page.getByTestId("booking-editor-settings").click();
      return page.getByTestId("booking-editor-settings-panel");
    };
    // Fade strength: Light is gentler than Strong.
    let panel = await settings();
    await panel.getByTestId("editor-setting-fade").click();
    await panel.getByTestId("editor-setting-fade-light").click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("booking-editor")).toHaveAttribute("data-fade-strength", "light");
    // The reload dropped the unsaved block: a new one to type in.
    await page.getByTestId("basics-add-short").click();
    const fresh = page.getByTestId("basics-blocks").locator('[data-testid^="editor-block-b-"]').last();
    await fresh.getByLabel("Question", { exact: true }).click();
    await expect(page.getByTestId("editor-title-block").locator("xpath=ancestor::*[@data-fade-unit][1]")).toHaveCSS("opacity", "0.7");

    // Show question numbers off: no badges in the editor.
    panel = await settings();
    await panel.getByTestId("editor-setting-numbers").click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("editor-title-block")).not.toContainText(/^2\s*Task name/);
    await expect(page.getByTestId("editor-title-block")).toContainText(/^Task name/);

    const freshId = (await fresh.getAttribute("data-testid"))!.replace("editor-block-", "");

    // Ask before deleting: on by default; Cancel keeps it, off deletes at once.
    await page.getByTestId(`editor-block-remove-${freshId}`).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
    await expect(fresh).toBeVisible();
    panel = await settings();
    await panel.getByTestId("editor-setting-confirm-delete").click();
    await page.keyboard.press("Escape");
    await page.getByTestId(`editor-block-remove-${freshId}`).click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(page.getByTestId(`editor-block-${freshId}`)).toHaveCount(0);
  });

  test("parts the Dashboard counts wear a tracked mark that says what they feed; the brief-only ones don't (v0.207.0)", async ({ page }) => {
    await signInAs(page, "Danh");
    await openBookPage(page);
    for (const id of ["editor-requester-block-tracked", "editor-request-block-tracked", "editor-service-question-tracked"]) await expect(page.getByTestId(id)).toBeVisible();
    // Parts that can't move wear a lock where a grip would be; parts that move don't (v0.208.1).
    for (const id of ["editor-form-header", "editor-basics-heading", "editor-requester-block"]) await expect(page.getByTestId(`${id}-locked`)).toBeVisible();
    for (const id of ["editor-title-block", "editor-request-block", "editor-service-question"]) await expect(page.getByTestId(id).getByTestId(/-locked$/)).toHaveCount(0);
    await page.getByTestId("editor-requester-block-locked").hover();
    await expect(page.getByRole("tooltip")).toContainText("can't be moved");
    // The task name and Overview's own questions only go into the brief.
    await expect(page.getByTestId("editor-title-block-tracked")).toHaveCount(0);
    await page.getByTestId("basics-add-short").click();
    await expect(page.getByTestId("basics-blocks").locator('[data-testid^="editor-block-b-"]').last().getByTestId(/tracked/)).toHaveCount(0);
    await page.getByTestId("editor-request-block-tracked").hover();
    await expect(page.getByRole("tooltip")).toContainText("Tracked: due dates and urgency");
    await page.getByTestId("editor-tab-assets").click();
    await expect(page.getByTestId("editor-assets-list-tracked")).toBeVisible();
    await expect(page.getByTestId("editor-assets-types-tracked")).toBeVisible();
    await expect(page.getByTestId("editor-assets-link").getByTestId(/tracked/)).toHaveCount(0);
  });

  test("blocks copy and move to another service, every change undoes and redoes, and Ctrl+F finds in the form (v0.212.0)", async ({ page }) => {
    await signInAs(page, "Danh");
    // Off the editor (Portal and Booking keeps it loaded, hidden), Ctrl+F is the app's search.
    await page.getByTestId("sidebar-book-task").click();
    await expect(page).toHaveURL(/\/workspace\/rmit\/book$/);
    await page.keyboard.press("Control+f");
    await expect(page.getByTestId("palette-input")).toBeVisible();
    await expect(page.getByTestId("editor-find-panel")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await openBookPage(page);
    await page.getByTestId("editor-tab-brief").click();
    const picker = page.getByTestId("editor-brief-service-picker");
    const from = (await picker.textContent())!;
    await page.getByTestId("brief-add-short").click();
    const block = page.locator('[data-testid^="editor-block-b-"]').last();
    const blockId = (await block.getAttribute("data-testid"))!.replace("editor-block-", "");
    await block.getByLabel("Question", { exact: true }).fill("TEST copy me");

    // Copy to another service: the copy is there, the original stays.
    await page.getByTestId(`editor-block-drag-${blockId}`).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Copy to" }).click();
    const target = page.locator('[data-testid^="block-menu-copy-to-"]').first();
    const targetName = (await target.textContent())!.trim();
    await target.click();
    await expect(page.getByTestId(`editor-block-${blockId}`)).toBeVisible();
    await page.locator("[data-sonner-toast]").getByRole("button", { name: "Open" }).click();
    await expect(picker).toContainText(targetName);
    const copy = page.locator('[data-testid^="editor-block-b-"]').last();
    await expect(copy.getByLabel("Question", { exact: true })).toHaveText("TEST copy me");
    const copyId = (await copy.getAttribute("data-testid"))!.replace("editor-block-", "");
    expect(copyId).not.toBe(blockId);

    // Move it back: it leaves this service.
    await page.getByTestId(`editor-block-drag-${copyId}`).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Move to" }).click();
    await page.locator('[data-testid^="block-menu-move-to-"]').first().click();
    await expect(page.getByTestId(`editor-block-${copyId}`)).toHaveCount(0);

    // Undo, a step at a time, from the keyboard and the buttons; redo too.
    await page.getByTestId("editor-tab-brief").focus();
    await page.keyboard.press("Control+z");
    await expect(page.getByTestId(`editor-block-${copyId}`)).toBeVisible();
    await page.keyboard.press("Control+Shift+z");
    await expect(page.getByTestId(`editor-block-${copyId}`)).toHaveCount(0);
    await page.getByTestId("editor-undo").click();
    await expect(page.getByTestId(`editor-block-${copyId}`)).toBeVisible();
    await page.getByTestId("editor-redo").click();
    await expect(page.getByTestId(`editor-block-${copyId}`)).toHaveCount(0);
    await expect(page.getByTestId("editor-redo")).toBeDisabled();

    // Ctrl+F is the form's own Find here, not the app's search; a result opens its step and service.
    await page.getByTestId("editor-tab-basics").click();
    await page.keyboard.press("Control+f");
    await expect(page.getByTestId("editor-find-panel")).toBeVisible();
    await expect(page.getByTestId("palette-input")).toHaveCount(0);
    await page.getByTestId("editor-find-input").fill("test COPY");
    await expect(page.locator('[data-testid^="editor-find-result-"]')).toHaveCount(2);
    await page.getByTestId("editor-find-input").press("Enter");
    await expect(page.getByTestId("editor-tab-brief")).toHaveAttribute("aria-selected", "true");
    await expect(picker).toContainText(from.split(/\d/)[0]!.trim());
    await expect(page.getByTestId(`editor-block-${blockId}`)).toBeInViewport();
    await page.keyboard.press("Control+f");
    await page.getByTestId("editor-find-input").fill("nothing like this");
    await expect(page.getByTestId("editor-find-none")).toBeVisible();
    // Locked parts are found too: the submit button's words, on Confirm.
    await page.getByTestId("editor-find-input").fill("Book this task");
    await page.locator('[data-testid^="editor-find-result-"]', { hasText: "Confirm · Submit button" }).first().click();
    await expect(page.getByTestId("editor-tab-review")).toHaveAttribute("aria-selected", "true");
  });

  test("a locked part answers a right-click with Undo, Redo and Find (v0.212.0)", async ({ page }) => {
    await signInAs(page, "Danh");
    await openBookPage(page);
    const title = page.getByTestId("editor-basics-title");
    const before = await title.inputValue();
    await title.fill("TEST heading");
    // The locked heading's title bar: no menu of its own before v0.212.0.
    const heading = page.getByTestId("editor-basics-heading").locator("header");
    await heading.click({ button: "right" });
    await page.getByTestId("block-menu-undo").click();
    await expect(title).toHaveValue(before);
    await heading.click({ button: "right" });
    await page.getByTestId("block-menu-redo").click();
    await expect(title).toHaveValue("TEST heading");
    await heading.click({ button: "right" });
    await page.getByTestId("block-menu-find").click();
    await expect(page.getByTestId("editor-find-input")).toBeFocused();
    // A block that moves has the same three at the end of its menu.
    await page.keyboard.press("Escape");
    await page.getByTestId("basics-add-short").click();
    const block = page.locator('[data-testid^="editor-block-b-"]').last();
    const id = (await block.getAttribute("data-testid"))!.replace("editor-block-", "");
    await page.getByTestId(`editor-block-drag-${id}`).click({ button: "right" });
    await expect(page.getByTestId("block-menu-undo")).toBeVisible();
    await expect(page.getByTestId("block-menu-find")).toBeVisible();
  });

  test("an empty space block leaves room on the form, small, medium or large, and asks nothing (v0.210.0)", async ({ page }) => {
    await signInAs(page, "Danh");
    await openBookPage(page);
    await page.getByTestId("basics-add-short").click();
    await page.getByTestId("basics-add-space").click();
    const space = page.locator('[data-testid^="editor-block-b-"]').last();
    const blockId = (await space.getAttribute("data-testid"))!.replace("editor-block-", "");
    // Nothing to number, require or save; a size, and a preview of the room.
    await expect(space.getByRole("switch", { name: "Required" })).toHaveCount(0);
    await expect(page.getByTestId(`editor-block-save-${blockId}`)).toHaveCount(0);
    const preview = page.getByTestId(`editor-space-preview-${blockId}`);
    const medium = (await preview.boundingBox())!.height;
    await page.getByTestId(`editor-space-size-large-${blockId}`).click();
    await expect(page.getByTestId(`editor-space-size-large-${blockId}`)).toHaveAttribute("aria-checked", "true");
    await expect.poll(async () => (await preview.boundingBox())!.height).toBeGreaterThan(medium);

    // On the form it is room and nothing else.
    await page.getByTestId("booking-editor-preview").click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Form in the editor" }).click();
    const form = page.getByTestId("booking-preview");
    const room = form.getByTestId(`booking-space-${blockId}`);
    await expect(room).toBeAttached();
    // Large: 3rem, give or take the preview's own scaling.
    expect((await room.boundingBox())!.height).toBeGreaterThan(40);
  });

  test("the editor's title sits atop the side panel, and the form zooms from 80% to 120% in steps of 5 (v0.209.2)", async ({ page }) => {
    await signInAs(page, "Danh");
    await openBookPage(page);
    const head = page.getByTestId("booking-editor-aside-head");
    await expect(head).toBeVisible();
    await expect(head).toContainText("Edit the booking form");
    await expect(page.getByRole("heading", { name: "Edit the booking form" })).toHaveCount(1);
    const editor = page.getByTestId("booking-editor");
    await expect(editor).toHaveAttribute("data-zoom", "100");

    for (let i = 0; i < 6; i++) await page.getByTestId("editor-setting-zoom-in").click({ force: true });
    await expect(editor).toHaveAttribute("data-zoom", "120");
    await expect(page.getByTestId("editor-setting-zoom-in")).toBeDisabled();
    for (let i = 0; i < 9; i++) await page.getByTestId("editor-setting-zoom-out").click({ force: true });
    await expect(editor).toHaveAttribute("data-zoom", "80");
    await expect(page.getByTestId("editor-setting-zoom")).toHaveText("80%");
    // Kept in this browser, and a click on the figure goes back to 100%.
    await page.reload();
    await expect(page.getByTestId("booking-editor")).toHaveAttribute("data-zoom", "80");
    await page.getByTestId("editor-setting-zoom").click();
    await expect(page.getByTestId("booking-editor")).toHaveAttribute("data-zoom", "100");

    // Ctrl + scroll over the form zooms the form, a step at a time, and the page is left alone.
    await page.keyboard.press("Escape");
    const card = page.getByTestId("book-task-card");
    const box = (await card.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + 200);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -100);
    await expect(page.getByTestId("booking-editor")).toHaveAttribute("data-zoom", "105");
    await page.mouse.wheel(0, 100);
    await page.mouse.wheel(0, 100);
    await expect(page.getByTestId("booking-editor")).toHaveAttribute("data-zoom", "95");
    await page.keyboard.up("Control");
    expect(await page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(1);
    // Outside the form a Ctrl + scroll is not the editor's.
    const aside = (await page.getByTestId("booking-editor-aside-head").boundingBox())!;
    await page.mouse.move(aside.x + 20, aside.y + 10);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -100);
    await page.keyboard.up("Control");
    await expect(page.getByTestId("booking-editor")).toHaveAttribute("data-zoom", "95");

    await page.getByTestId("booking-editor-back-aside").click();
    await expect(page).toHaveURL(/\/book$/);
  });

  test("work types are added, renamed and deleted from a service, for the whole workspace, and Settings is a click away (v0.209.0)", async ({ page }) => {
    await signInAs(page, "Danh");
    await openBookPage(page);
    await page.getByTestId("editor-service-brand").click();
    await expect(page.getByTestId("editor-service-worktypes-settings-brand")).toHaveText("Add and edit work types in Settings");
    await expect(page.getByTestId("editor-service-worktypes-settings-brand")).toHaveAttribute("href", /settings.*work-types/);

    // New: added to the workspace and offered by this service at once.
    await page.getByTestId("editor-service-worktypes-brand-new").click();
    await page.getByTestId("worktype-name-input").fill("Motion");
    await page.getByTestId("worktype-name-save").click();
    const chip = page.getByTestId("editor-service-worktypes-brand-motion");
    await expect(chip).toBeVisible();
    await expect(chip).toHaveAttribute("aria-pressed", "true");

    // Renamed from its menu: the chip and the form follow.
    await chip.click({ button: "right" });
    await page.getByTestId("context-menu").getByTestId("worktype-menu-rename").click();
    await page.getByTestId("worktype-name-input").fill("Motion graphics");
    await page.getByTestId("worktype-name-save").click();
    const renamed = page.getByTestId("editor-service-worktypes-brand-motion-graphics");
    await expect(renamed).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("context-menu")).toHaveCount(0);

    // Deleted from the workspace, after a warning.
    await renamed.click({ button: "right" });
    await page.getByTestId("context-menu").getByTestId("worktype-menu-delete").click();
    const ask = page.getByRole("alertdialog");
    await expect(ask).toContainText("from the workspace");
    await ask.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(renamed).toHaveCount(0);
  });

  test("a text block is rich text: no level to pick, and its headings head that part of the brief (v0.206.0)", async ({ page }) => {
    await signInAs(page, "Danh");
    await openBookPage(page);
    await page.getByTestId("editor-tab-brief").click();
    await page.getByTestId("brief-add-text").click();
    const block = page.getByTestId("brief-blocks").locator('[data-testid^="editor-block-b-"]').last();
    const id = (await block.getAttribute("data-testid"))!.replace("editor-block-", "");
    await expect(page.getByTestId(`editor-block-level-${id}`)).toHaveCount(0);
    // The app's rich text editor, with its toolbar.
    const editor = page.getByTestId(`editor-block-text-${id}`);
    await expect(editor).toBeVisible();
    await editor.click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type("Sign-off notes");
    await expect(editor).toContainText("Sign-off notes");

    // Add a service, from Details' picker, sets it up on Overview: there, picked, its settings open.
    await page.getByTestId("editor-brief-service-picker").click();
    await page.getByTestId("editor-brief-add-service").click();
    await expect(page.getByTestId("editor-tab-basics")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("editor-service-panel-new-service")).toBeVisible();
  });

  test("an admin keeps forms as templates, with a word about what each is for", async ({ page }) => {
    await signInAs(page, "Danh");
    await openBookPage(page);
    await page.getByTestId("template-save").click();
    await page.getByTestId("template-name").fill("Built-in copy");
    await page.getByTestId("template-description").fill("The form as it shipped.");
    await page.getByTestId("template-save-submit").click();
    await expect(page.getByTestId("template-save-dialog")).toHaveCount(0);

    // Change the form, then reload the saved form over it (saving linked the editor to it).
    await page.getByTestId("editor-basics-title").fill("Your request");
    await expect(page.getByTestId("template-quick-select")).toContainText("Built-in copy");
    await page.getByTestId("template-reload").click();
    await expect(page.getByTestId("editor-basics-title")).toHaveValue("About you and your request");

    // And delete it again.
    await page.getByRole("button", { name: "Delete Built-in copy" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByTestId("template-quick-select")).toContainText("No saved forms yet");
  });

  test("with no saved form picked, one can be saved over from the list, after a warning", async ({ page }) => {
    await signInAs(page, "Danh");
    await openBookPage(page);
    await page.getByTestId("template-save").click();
    await page.getByTestId("template-name").fill("Built-in copy");
    await page.getByTestId("template-save-submit").click();
    await expect(page.getByTestId("template-save-dialog")).toHaveCount(0);

    // Back to the published form: no saved form picked. Change it, then save it over the saved one.
    await page.getByTestId("editor-basics-title").fill("Something else");
    await page.getByTestId("booking-editor-load-live").click();
    await expect(page.getByTestId("template-quick-select")).toContainText("Choose a saved form");
    await page.getByTestId("editor-basics-title").fill("Your request");
    await page.getByTestId("template-quick-select").click();
    await page.locator('[data-testid^="template-overwrite-"]').first().click();
    await expect(page.getByText("Save over “Built-in copy”?")).toBeVisible();
    await page.getByRole("button", { name: "Save over it" }).click();
    await expect(page.getByText("Save over “Built-in copy”?")).toHaveCount(0);

    // Loading it back brings the change with it.
    await page.getByTestId("booking-editor-load-live").click();
    await expect(page.getByTestId("editor-basics-title")).toHaveValue("About you and your request");
    await page.getByTestId("template-quick-select").click();
    await page.getByRole("option", { name: "Built-in copy" }).click();
    await expect(page.getByTestId("editor-basics-title")).toHaveValue("Your request");
  });
});
