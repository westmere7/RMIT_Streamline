import { expect, test, type Page } from "@playwright/test";
import { openBoard, resetLocalData, signInAs } from "./helpers";

/** Right-click a main menu item in the sidebar and pick one of its quick links. */
async function pick(page: Page, item: RegExp, testId: string) {
  await page.getByTestId("sidebar").getByRole("link", { name: item }).click({ button: "right" });
  await page.getByTestId(testId).click();
}

test.describe("main menu quick links", () => {
  test.beforeEach(async ({ page }) => {
    await resetLocalData(page);
    await signInAs(page, "Danh");
  });

  test("each main menu item's right-click goes straight into its page, even when already there", async ({ page }) => {
    await pick(page, /^My Work/, "nav-menu-my-work-assets");
    await expect(page).toHaveURL(/my-work\?tab=assets/);
    await expect(page.getByTestId("my-work-tab-assets")).toHaveAttribute("aria-selected", "true");
    // Already on My Work: the tab still follows.
    await pick(page, /^My Work/, "nav-menu-my-work-starred");
    await expect(page.getByTestId("my-work-tab-starred")).toHaveAttribute("aria-selected", "true");

    await pick(page, /^Inbox/, "nav-menu-inbox-updates");
    await expect(page.getByTestId("inbox-tab-updates")).toHaveAttribute("aria-selected", "true");
    await pick(page, /^Inbox/, "nav-menu-inbox-notifications");
    await expect(page.getByTestId("inbox-tab-notifications")).toHaveAttribute("aria-selected", "true");

    await pick(page, /^Calendar/, "nav-menu-calendar-week");
    await expect(page.getByTestId("calendar-view-week")).toHaveAttribute("aria-selected", "true");

    await pick(page, /^Dashboard/, "nav-menu-dashboard-workload");
    await expect(page).toHaveURL(/settings\?section=workload/);

    // Automations: one board's rules, from a sub-menu of the boards.
    await page.getByTestId("sidebar").getByRole("link", { name: /^Automations/ }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "One board" }).click();
    await page.locator('[data-testid^="nav-menu-automations-board-"]').first().click();
    await expect(page).toHaveURL(/automations\?board=/);

    await pick(page, /^Portal and Booking/, "nav-menu-portal-editor");
    await expect(page).toHaveURL(/\/book\/form$/);
  });

  test("the menu ends with the page in a new tab or as a link", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.getByTestId("sidebar").getByRole("link", { name: "Home", exact: true }).last().click({ button: "right" });
    await expect(page.getByTestId("nav-menu-home-settings")).toBeVisible();
    await expect(page.getByTestId("nav-menu-home-new-tab")).toBeVisible();
    await page.getByTestId("nav-menu-home-copy-link").click();
    await expect(page.getByText("Link copied")).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/workspace\/[^/]+$/);

    await page.getByTestId("sidebar").getByRole("link", { name: /^Portal and Booking/ }).click({ button: "right" });
    await page.getByTestId("nav-menu-portal-copy-booking").click();
    await expect(page.getByText("Booking link copied")).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/[^/]+\/booking$/);
  });

  test("a … on each main menu item opens the same menu as a right-click", async ({ page }) => {
    const sidebar = page.getByTestId("sidebar");
    await sidebar.getByRole("link", { name: /^Calendar/ }).hover();
    await sidebar.getByRole("button", { name: "Options for Calendar" }).click();
    await page.getByRole("menuitem", { name: "Week" }).click();
    await expect(page.getByTestId("calendar-view-week")).toHaveAttribute("aria-selected", "true");
    await sidebar.getByRole("link", { name: /^Portal and Booking/ }).hover();
    await sidebar.getByRole("button", { name: "Options for Portal and Booking" }).click();
    await expect(page.getByRole("menuitem", { name: "Copy booking link" })).toBeVisible();
  });

  test("search settings: a task picked from the results opens in a pop-up, the page stays", async ({ page }) => {
    await page.getByTestId("sidebar").getByRole("link", { name: /^Calendar/ }).click();
    await expect(page).toHaveURL(/\/calendar/);
    await page.keyboard.press("Control+f");
    await page.getByTestId("search-settings").click();
    const popup = page.getByTestId("search-setting-openTasksInPopup");
    await expect(popup).toHaveAttribute("aria-checked", "false");
    await popup.click();
    await expect(popup).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await page.getByTestId("palette-input").fill("DOOH");
    // Nothing shaped like the side panel shows on the way: the task fills in inside the pop-up's own frame.
    await page.evaluate(() => {
      (window as unknown as { sawPanel: boolean }).sawPanel = false;
      new MutationObserver(() => {
        if (document.querySelector('[data-testid="item-panel-skeleton"]')) (window as unknown as { sawPanel: boolean }).sawPanel = true;
      }).observe(document.body, { childList: true, subtree: true });
    });
    // A task, not the DOOH board the same words find.
    await page.locator('[cmdk-item][data-value^="item-"]').first().click();
    await expect(page.getByTestId("item-popup")).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { sawPanel: boolean }).sawPanel)).toBe(false);
    await expect(page).toHaveURL(/\/calendar/);
  });

  test("search settings: archived from the start, the last Looking for kept, Go to hidden, and Everywhere on a board", async ({ page }) => {
    await page.keyboard.press("Control+f");
    await expect(page.getByTestId("palette-input")).toBeVisible();
    await expect(page.getByText("Go to")).toBeVisible();
    await expect(page.getByTestId("search-include-archived")).toHaveAttribute("aria-pressed", "false");
    await page.getByTestId("search-settings").click();
    for (const key of ["includeArchived", "rememberKind", "showGoTo", "startOnBoard"]) await page.getByTestId(`search-setting-${key}`).click();
    await expect(page.getByTestId("search-setting-showGoTo")).toHaveAttribute("aria-checked", "false");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("search-include-archived")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("Go to")).toHaveCount(0);
    await page.getByTestId("palette-kind-boards").click();
    await page.keyboard.press("Escape");

    // Kept in this browser: a reload, then search on a board.
    await page.reload();
    await openBoard(page);
    await page.keyboard.press("Control+f");
    await expect(page.getByTestId("palette-kind-boards")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("search-include-archived")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Everywhere" })).toHaveAttribute("aria-pressed", "true");
  });

  test("the browser's own right-click menu is off, except on fields, links, pictures and selected text", async ({ page }) => {
    // Whether a right-click got the browser's menu: an event nobody took is the browser's.
    const browserMenu = (selector: string) =>
      page.evaluate((sel) => {
        const target = document.querySelector(sel)!;
        const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 });
        target.dispatchEvent(event);
        return !event.defaultPrevented;
      }, selector);
    await expect(page.getByTestId("sidebar")).toBeVisible();
    expect(await browserMenu("main h1, main h2, main p")).toBe(false);
    expect(await browserMenu('[data-testid="sidebar-search"]')).toBe(false);
    expect(await browserMenu("a[href]")).toBe(true);
    await page.keyboard.press("Control+f");
    expect(await browserMenu('[data-testid="palette-input"]')).toBe(true);
    await page.keyboard.press("Escape");
    // Text picked out on the page.
    await page.evaluate(() => {
      const p = document.querySelector("main p, main h1")!;
      const range = document.createRange();
      range.selectNodeContents(p);
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);
    });
    expect(await browserMenu("main p, main h1")).toBe(true);
  });
});
