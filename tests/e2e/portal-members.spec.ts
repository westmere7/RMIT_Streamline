import { expect, test, type Page } from "@playwright/test";
import { resetLocalData, signInAs, switchAccount } from "./helpers";
import { bookThroughPortal } from "./portal-helpers";

/**
 * One portal for guests and members (v0.190). At /<workspace>/portal an active
 * member gets the signed-in view: Requests (the guests' board, with the app's
 * own panel and booking) and, for admins and allocators, All work (every team
 * board's tasks, once the internal portal). Guests get the portal as before.
 */
const nav = (page: Page) => page.getByRole("navigation", { name: "Workspace navigation" });

/** The "N requests" figure over All work's board. */
async function requestTotal(page: Page): Promise<number> {
  const text = await page.getByTestId("internal-portal-page").locator("header").innerText();
  return Number(/(\d+)\s*requests/.exec(text)![1]);
}

async function openPortalAndBooking(page: Page) {
  await page.goto("/workspace/rmit/book");
  await expect(page.getByRole("heading", { name: "Portal and Booking", level: 1 })).toBeVisible({ timeout: 20_000 });
}

/** Opens the portal to guests from its card, if it is not already. */
async function openToGuests(page: Page) {
  await openPortalAndBooking(page);
  const toggle = page.getByTestId("portal-card").getByTestId("portal-toggle");
  await expect(toggle).toBeVisible({ timeout: 20_000 });
  if ((await toggle.getAttribute("aria-checked")) !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
}

test.describe("the portal for members", () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalData(page);
  });

  test("an admin opens it on All work from Home, opens a task in the app's panel, and switches to Requests", async ({ page }) => {
    await signInAs(page, "Danh");
    await openPortalAndBooking(page);
    await expect(page.getByTestId("portal-link-block")).toBeVisible({ timeout: 20_000 });
    await page.goto("/workspace/rmit");
    // Not in the menu; one Portal card on Home, opened here on All work, with the guests' link to copy.
    await expect(nav(page).getByRole("link", { name: /Internal portal|All work/ })).toHaveCount(0);
    const card = page.getByTestId("home-portal-link").first();
    await expect(card).toHaveAttribute("href", "/rmit/portal?scope=all", { timeout: 20_000 });
    await expect(page.getByTestId("home-portal-link-copy").first()).toBeAttached();
    await expect(page.getByTestId("home-internal-portal-link")).toHaveCount(0);
    await card.click();

    await expect(page).toHaveURL(/\/rmit\/portal\?scope=all$/);
    expect(page.context().pages()).toHaveLength(1);
    await expect(page.getByTestId("portal-member-bar")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("portal-scope-all")).toHaveAttribute("aria-current", "page");
    const board = page.getByTestId("internal-portal-board");
    await expect(board.getByTestId("item-row").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("portal-book-button")).toHaveCount(0);

    // A row opens the real panel, with the board's own task menu.
    const first = board.getByTestId("item-row").first();
    const name = (await first.getAttribute("data-item-name"))!;
    await first.hover();
    await first.getByRole("button", { name: `Open ${name}` }).click();
    await expect(page).toHaveURL(/[?&]task=/);
    const panel = page.getByRole("dialog", { name });
    await expect(panel).toBeVisible({ timeout: 20_000 });
    await expect(panel.getByRole("button", { name: "More actions for this task" })).toBeVisible();
    await expect(panel.getByTestId("panel-board-link")).toHaveAttribute("href", /^\/workspace\/rmit\/boards\//);
    await panel.getByRole("button", { name: "Close panel" }).click();
    await expect(page).not.toHaveURL(/[?&]task=/);

    // Requests, with the portal still closed to guests: said so, and All work a click away.
    await page.getByTestId("portal-scope-requests").click();
    await expect(page).toHaveURL(/\/rmit\/portal$/);
    await expect(page.getByTestId("portal-closed-to-guests")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("portal-closed-to-guests")).toContainText("Closed to guests");
    await page.getByTestId("portal-closed-all-work").click();
    await expect(page).toHaveURL(/\/rmit\/portal\?scope=all$/);
    await expect(board.getByTestId("item-row").first()).toBeVisible({ timeout: 30_000 });

    // Back to the workspace.
    await page.getByTestId("portal-member-back").click();
    await expect(page).toHaveURL(/\/workspace\/rmit$/);
  });

  test("Requests: the guests' board, with the app's own panel and booking, and the guests' view a click away", async ({ page }) => {
    await signInAs(page, "Danh");
    await openToGuests(page);
    await page.goto("/rmit/portal");
    await expect(page.getByTestId("portal-member-bar")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("portal-scope-requests")).toHaveAttribute("aria-current", "page");
    const board = page.getByTestId("portal-board");
    await expect(board).toBeVisible({ timeout: 30_000 });
    // No staff sign-in offered to someone already in.
    await expect(page.getByTestId("portal-signin")).toHaveCount(0);

    // Book a task opens the app's own pop-up, not the public form in a new tab.
    await page.getByTestId("portal-book-button").click();
    await expect(page.getByTestId("book-via-form")).toBeVisible({ timeout: 20_000 });
    expect(page.context().pages()).toHaveLength(1);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("book-via-form")).toHaveCount(0);

    // A request on a board this admin can see opens the app's panel, which edits.
    const first = board.getByTestId("item-row").first();
    if ((await first.count()) > 0) {
      const name = (await first.getAttribute("data-item-name"))!;
      await first.hover();
      await first.getByRole("button", { name: `Open ${name}` }).click();
      const panel = page.getByRole("dialog", { name });
      await expect(panel).toBeVisible({ timeout: 20_000 });
      await expect(panel.getByRole("button", { name: "More actions for this task" })).toBeVisible();
      await panel.getByRole("button", { name: "Close panel" }).click();
      await expect(page).not.toHaveURL(/[?&]task=/);
    }

    // View as guest: the portal as guests get it, in a new tab.
    const asGuest = page.getByTestId("portal-view-as-guest");
    await expect(asGuest).toHaveAttribute("href", "/rmit/portal?as=guest");
    await expect(asGuest).toHaveAttribute("target", "_blank");
    await page.goto("/rmit/portal?as=guest");
    await expect(page.getByTestId("portal-board")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("portal-member-bar")).toHaveCount(0);
    await expect(page.getByTestId("portal-book-button")).toHaveAttribute("target", "_blank");
  });

  test("a request opens the app's panel only on a board the member can see; elsewhere the read-only one", async ({ page }) => {
    await signInAs(page, "Danh");
    await openToGuests(page);
    // A guest's booking: it waits on Task Allocation, which only admins and allocators open.
    await page.goto("/rmit/portal?as=guest");
    const form = await bookThroughPortal(page, "Members see this", "Booked by a department.");
    await form.close();

    // The admin: the app's own panel, with the task's menu.
    await page.goto("/rmit/portal");
    const row = page.locator('[data-testid="item-row"][data-item-name="Members see this"]').first();
    await expect(row).toBeVisible({ timeout: 30_000 });
    await row.hover();
    await row.getByRole("button", { name: "Open Members see this" }).click();
    const panel = page.getByRole("dialog", { name: "Members see this" });
    await expect(panel).toBeVisible({ timeout: 20_000 });
    await expect(panel.getByRole("button", { name: "More actions for this task" })).toBeVisible();
    await panel.getByRole("button", { name: "Close panel" }).click();

    // All work lists it too, still waiting, and opens it in the app's panel there.
    await page.goto("/rmit/portal?scope=all");
    const waiting = page.getByTestId("internal-portal-board").locator('[data-testid="item-row"][data-item-name="Members see this"]').first();
    await expect(waiting).toBeVisible({ timeout: 30_000 });
    await expect(waiting.getByTestId("waiting-allocation-chip")).toBeVisible();
    await waiting.hover();
    await waiting.getByRole("button", { name: "Open Members see this" }).click();
    const fromAll = page.getByRole("dialog", { name: "Members see this" });
    await expect(fromAll).toBeVisible({ timeout: 20_000 });
    await expect(fromAll.getByRole("button", { name: "More actions for this task" })).toBeVisible();
    await fromAll.getByRole("button", { name: "Close panel" }).click();

    // A member who does not allocate: the same request in the portal's read-only panel.
    await page.goto("/workspace/rmit");
    await switchAccount(page, "Jun");
    await page.goto("/rmit/portal");
    await expect(page.getByTestId("portal-member-bar")).toBeVisible({ timeout: 30_000 });
    await expect(row).toBeVisible({ timeout: 30_000 });
    await row.hover();
    await row.getByRole("button", { name: "Open Members see this" }).click();
    const readOnly = page.getByTestId("item-panel");
    await expect(readOnly).toBeVisible({ timeout: 20_000 });
    await expect(readOnly).toContainText("Booked by a department.");
    await expect(readOnly.getByRole("button", { name: "More actions for this task" })).toHaveCount(0);
    await expect(readOnly.getByRole("textbox")).toHaveCount(0);
  });

  test("old internal portal links move to All work, keeping what they asked for", async ({ page }) => {
    await signInAs(page, "Danh");
    await page.goto("/workspace/rmit/internal-portal?view=kanban");
    await expect(page).toHaveURL(/\/rmit\/portal\?view=kanban&scope=all$/);
    const lanes = page.getByRole("radiogroup", { name: "Lanes by" });
    await expect(lanes.getByRole("radio", { name: "Team" })).toBeVisible({ timeout: 30_000 });
    await lanes.getByRole("radio", { name: "Team" }).click();
    await expect(page.getByText("Brand", { exact: true }).first()).toBeVisible();

    await page.goto("/workspace/rmit/internal-portal?group=team");
    await expect(page).toHaveURL(/\/rmit\/portal\?group=team&scope=all$/);
    await expect(page.getByRole("region", { name: "Group Brand" })).toBeVisible({ timeout: 30_000 });

    // A task's menu opens its board.
    const first = page.getByTestId("internal-portal-board").getByTestId("item-row").first();
    await expect(first).toBeVisible({ timeout: 30_000 });
    const name = (await first.getAttribute("data-item-name"))!;
    await first.click({ button: "right" });
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitem")).toHaveText(["Open", "Open task's board"]);
    await menu.getByRole("menuitem", { name: "Open task's board" }).click();
    await expect(page).toHaveURL(/\/workspace\/rmit\/boards\/[^/?]+\?item=/);
    await expect(page.getByRole("dialog", { name })).toBeVisible({ timeout: 20_000 });
  });

  test("a member who does not allocate gets Requests only", async ({ page }) => {
    await signInAs(page, "Danh");
    await openToGuests(page);
    await switchAccount(page, "Jun");
    // Home: the Portal card opens Requests.
    await expect(page.getByTestId("home-portal-link").first()).toHaveAttribute("href", "/rmit/portal", { timeout: 20_000 });
    await openPortalAndBooking(page);
    await expect(page.getByTestId("internal-portal-open")).toHaveCount(0);
    // An old internal link, or ?scope=all: Requests, with no way to All work.
    await page.goto("/workspace/rmit/internal-portal");
    await expect(page).toHaveURL(/\/rmit\/portal\?scope=all$/);
    await expect(page.getByTestId("portal-member-bar")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("portal-board")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("portal-scope-switch")).toHaveCount(0);
    await expect(page.getByTestId("internal-portal-board")).toHaveCount(0);
  });

  test("an allocator who is not an admin gets All work, with only the boards they can open", async ({ page }) => {
    // Danh keeps a private board with one task on it: Jun is not on it.
    await signInAs(page, "Danh");
    await page.getByTestId("sidebar-add-new").click();
    await page.getByTestId("sidebar-add-board").click();
    await page.getByLabel("Board name").fill("Leads private board");
    await page.getByLabel("Visibility").click();
    await page.getByRole("option", { name: /private/i }).click();
    await page.getByRole("button", { name: /create board/i }).click();
    await expect(page.getByRole("heading", { level: 1 }).filter({ hasText: "Leads private board" })).toBeVisible({ timeout: 15_000 });
    const add = page.getByRole("textbox", { name: /^Add item to / }).first();
    await add.fill("Leads only plan");
    await add.press("Enter");
    await expect(page.locator('[data-testid="item-row"][data-item-name="Leads only plan"]')).toBeVisible({ timeout: 15_000 });

    // The admin finds it on All work.
    await openPortalAndBooking(page);
    await page.getByTestId("internal-portal-open").click();
    await expect(page).toHaveURL(/\/rmit\/portal\?scope=all$/);
    const board = page.getByTestId("internal-portal-board");
    await expect(board.getByTestId("item-row").first()).toBeVisible({ timeout: 30_000 });
    const adminTotal = await requestTotal(page);
    await page.getByPlaceholder("Search items").fill("Leads only plan");
    await expect(board.locator('[data-testid="item-row"][data-item-name="Leads only plan"]')).toBeVisible({ timeout: 20_000 });

    // Jun, a member, is given a seat that edits Task Allocation: that makes them an allocator.
    await page.evaluate(async () => {
      const open = indexedDB.open("rmit-streamline");
      const db: IDBDatabase = await new Promise((resolve, reject) => {
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      const boards: Array<{ id: string; system: string | null }> = await new Promise((resolve) => {
        const read = db.transaction("boards").objectStore("boards").getAll();
        read.onsuccess = () => resolve(read.result);
      });
      const allocation = boards.find((board) => board.system === "TASK_ALLOCATION")!;
      await new Promise<void>((resolve) => {
        const tx = db.transaction("boardMembers", "readwrite");
        tx.objectStore("boardMembers").put({ id: crypto.randomUUID(), boardId: allocation.id, userId: "00000001-0000-4000-8000-000000000003", role: "EDITOR" });
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      db.close();
    });

    // The portal has no account menu: back into the app to change who is signed in.
    await page.goto("/workspace/rmit");
    await switchAccount(page, "Jun");
    await openPortalAndBooking(page);
    await page.getByTestId("internal-portal-open").click();
    await expect(page).toHaveURL(/\/rmit\/portal\?scope=all$/);
    await expect(page.getByTestId("portal-scope-switch")).toBeVisible({ timeout: 30_000 });
    await expect(board.getByTestId("item-row").first()).toBeVisible({ timeout: 30_000 });
    // The private board's task is not theirs to see, here or anywhere: one fewer, and no search finds it.
    expect(await requestTotal(page)).toBe(adminTotal - 1);
    await page.getByPlaceholder("Search items").fill("Leads only plan");
    await expect(page.getByTestId("internal-portal-page")).toContainText("Searching every year");
    await expect(board.locator('[data-testid="item-row"][data-item-name="Leads only plan"]')).toHaveCount(0);
    await expect(board.getByTestId("item-row")).toHaveCount(0, { timeout: 20_000 });
  });

  test("the portal's settings do not shut admins out: with Portal and Booking out of the menu, Home still offers it", async ({ page }) => {
    await signInAs(page, "Danh");
    // Before an admin has opened Portal and Booking there is no guest link; Home still opens All work.
    const card = page.getByTestId("home-portal-link").first();
    await expect(card).toHaveAttribute("href", "/rmit/portal?scope=all", { timeout: 20_000 });
    await expect(page.getByTestId("home-portal-link-copy")).toHaveCount(0);
    await openPortalAndBooking(page);
    await expect(page.getByTestId("portal-link-block")).toBeVisible({ timeout: 20_000 });
    await page.goto("/workspace/rmit");
    // Home: the portal, then the form.
    const links = page.getByTestId("home-portal-links").first();
    await expect(links.locator("li")).toHaveCount(2, { timeout: 20_000 });
    await expect(links.locator("li").nth(0)).toContainText("Portal");
    await expect(links.locator("li").nth(1)).toContainText("Booking form");

    await page.goto("/workspace/rmit/settings");
    const menuSwitch = page.getByTestId("setting-portal-menu");
    await expect(menuSwitch).toHaveAttribute("aria-checked", "true", { timeout: 20_000 });
    await menuSwitch.click();
    await expect(menuSwitch).toHaveAttribute("aria-checked", "false");

    await page.goto("/workspace/rmit");
    await expect(nav(page).getByRole("link", { name: "Portal and Booking" })).toHaveCount(0);
    await expect(page.getByTestId("home-portal-link").first()).toHaveAttribute("href", "/rmit/portal?scope=all", { timeout: 20_000 });
    await expect(page.getByTestId("home-portal-link-copy")).toHaveCount(0);
    await expect(page.getByTestId("home-booking-link")).toHaveCount(0);
    await page.getByTestId("home-portal-link").first().click();
    await expect(page).toHaveURL(/\/rmit\/portal\?scope=all$/);
    await expect(page.getByTestId("internal-portal-board").getByTestId("item-row").first()).toBeVisible({ timeout: 30_000 });
  });

  test("a guest seat gets the guests' portal, never the member view", async ({ page }) => {
    await signInAs(page, "Danh");
    await openToGuests(page);
    await switchAccount(page, "Jane");
    await openPortalAndBooking(page);
    await expect(page.getByTestId("portal-link-block")).toHaveCount(0);
    await expect(page.getByTestId("internal-portal-open")).toHaveCount(0);
    await page.goto("/workspace/rmit/internal-portal");
    await expect(page).toHaveURL(/\/rmit\/portal\?scope=all$/);
    await expect(page.getByTestId("portal-board")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("portal-member-bar")).toHaveCount(0);
    await expect(page.getByTestId("internal-portal-board")).toHaveCount(0);
  });
});
