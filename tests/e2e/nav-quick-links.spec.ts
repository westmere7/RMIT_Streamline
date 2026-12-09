import { expect, test, type Page } from "@playwright/test";
import { resetLocalData, signInAs } from "./helpers";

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
    await page.getByRole("option", { name: /DOOH/ }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page).toHaveURL(/\/calendar/);
  });
});
