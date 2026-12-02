import { expect, test, type Page } from "@playwright/test";
import { row } from "./helpers";

/**
 * End-to-end audit of the Supabase provider: every flow that writes through a
 * repository, so an RLS gap or a bad column mapping fails here rather than in
 * someone's face.
 *
 * Runs only against a Supabase-backed app (`E2E_PROVIDER=supabase`), because it
 * signs in with a password and shares one database with everyone else. It cleans
 * up the rows it creates.
 *
 *   npm run test:e2e:supabase
 */
const PROVIDER = process.env.E2E_PROVIDER ?? "local";
/** Seeded accounts share one password (scripts/db-seed.mts). */
const DEMO_PASSWORD = process.env.SEED_PASSWORD ?? "Password123!";
const ADMIN_EMAIL = process.env.E2E_EMAIL ?? "admin@rmit.local";
const ADMIN_PASSWORD = process.env.E2E_PASSWORD ?? "admin123";
const BOARD = "/workspace/rmit/boards/rmitinerary-2026";
/** Unique per run so a failed run never collides with the next one. */
const RUN = `smoke-${Date.now().toString(36)}`;
/** Fixed seed ids (src/data/seed/seed-data.ts). */
const EMILY_ID = "00000001-0000-4000-8000-000000000002";
const ADMIN_ID = "00000001-0000-4000-8000-000000000019";

test.skip(PROVIDER !== "supabase", "Supabase audit; set E2E_PROVIDER=supabase to run");
test.describe.configure({ mode: "serial" });

async function signIn(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByTestId("login-password").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Continue" }).click();
  // Signing in lands on the workspace last used, which after another spec may be another one.
  await expect(page).toHaveURL(/\/workspace\/[^/]+$/, { timeout: 30_000 });
  if (!/\/workspace\/rmit$/.test(page.url())) await page.goto("/workspace/rmit");
  await expect(page).toHaveURL(/\/workspace\/rmit$/, { timeout: 30_000 });
}

/**
 * Runs `act` and waits for the PostgREST call it triggers, so a test never races
 * an optimistic update: the assertion is that the row reached Postgres.
 */
async function expectWrite(page: Page, table: string, method: "POST" | "PATCH" | "DELETE", act: () => Promise<void>): Promise<void> {
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().includes(`/rest/v1/${table}`) && r.request().method() === method, { timeout: 30_000 }),
    act(),
  ]);
  expect(response.ok(), `${method} ${table} → ${response.status()} ${await response.text().catch(() => "")}`).toBeTruthy();
}

/**
 * Clicks through a confirmation. The dialog animates in, so the click waits for
 * it to settle, and the dialog closing is the proof that onConfirm actually ran.
 */
async function confirm(page: Page): Promise<void> {
  const dialog = page.getByTestId("confirm-dialog");
  const action = page.getByTestId("confirm-action");
  await expect(action).toBeVisible({ timeout: 10_000 });
  await expect(action).toBeEnabled();
  // The dialog animates in from a menu that is animating out; the first click can
  // land while neither owns the pointer, so retry until the dialog acknowledges it.
  for (let attempt = 0; attempt < 4; attempt++) {
    await page.waitForTimeout(250);
    if ((await dialog.count()) === 0) return;
    await action.click({ timeout: 5000 }).catch(() => undefined);
    if (await dialog.waitFor({ state: "detached", timeout: 5000 }).then(() => true).catch(() => false)) return;
  }
  throw new Error("the confirmation dialog never closed");
}

/**
 * Fails the test on any error the app logs. Repository failures are reported by
 * useBoardMutations as `[board] …` with the error as a second argument, which
 * console text renders as a handle — so the arguments are resolved too, and
 * printed, because a swallowed write error is exactly what this suite hunts.
 */
function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  const record = (text: string) => {
    errors.push(text);
    console.log(`APP ERROR: ${text}`);
  };
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (!/\[board\]|\[data\]|\[tracker\]|SupabaseQueryError|row-level security|violates|permission denied|Could not/i.test(text)) return;
    void Promise.all(message.args().map((a) => a.jsonValue().catch(() => null)))
      .then((values) => {
        const detail = values
          .map((v) => (typeof v === "string" ? v : v && typeof v === "object" ? ((v as { message?: string }).message ?? JSON.stringify(v)) : ""))
          .filter(Boolean)
          .join(" | ");
        record(detail || text);
      })
      .catch(() => record(text));
  });
  page.on("pageerror", (error) => record(`pageerror: ${error.message}`));
  return errors;
}

test.describe("supabase provider", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
  });

  test("reads the seeded workspace", async ({ page }) => {
    const errors = watchForErrors(page);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Admin");
    // Sidebar teams come from Postgres. Names are the workspace's to change, so
    // this asks that teams are listed at all rather than naming one.
    await expect(page.locator("aside").getByText("Teams", { exact: true })).toBeVisible();
    await expect(page.locator("aside").getByRole("button", { name: /^Options for / }).first()).toBeAttached({ timeout: 30_000 });
    await page.goto(BOARD);
    await expect(page.getByTestId("board-table")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("item-row").first()).toBeVisible();
    await expect(page.getByTestId("group-Design")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("creates, renames and deletes an item", async ({ page }) => {
    const errors = watchForErrors(page);
    await page.goto(BOARD);
    await expect(page.getByTestId("board-table")).toBeVisible({ timeout: 30_000 });

    const name = `${RUN} item`;
    const input = page.getByTestId("add-item-Design");
    await input.fill(name);
    await expectWrite(page, "items", "POST", async () => {
      await input.press("Enter");
    });

    // Reload before touching it again: the row has to be in the database, and
    // the reloaded page holds the stored id rather than the optimistic one.
    await page.reload();
    await expect(page.getByTestId("board-table")).toBeVisible({ timeout: 30_000 });
    const created = row(page, name);
    await expect(created).toBeVisible({ timeout: 20_000 });

    await created.getByTestId("item-name").dblclick();
    // Exact: the panel's "Edit item name" button matches the label too.
    const rename = page.getByLabel("Item name", { exact: true });
    await rename.fill(`${RUN} renamed`);
    await expectWrite(page, "items", "PATCH", async () => {
      await rename.press("Enter");
    });
    const renamed = row(page, `${RUN} renamed`);
    await expect(renamed).toBeVisible({ timeout: 20_000 });

    // Delete it again: cleanup, and it exercises the cascade.
    await renamed.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
    // The DELETE has to reach Postgres, not just the cache.
    const [deleted] = await Promise.all([
      page.waitForResponse((r) => r.url().includes("/rest/v1/items") && r.request().method() === "DELETE", { timeout: 30_000 }),
      confirm(page),
    ]);
    expect(deleted.ok()).toBeTruthy();
    await expect(renamed).toHaveCount(0, { timeout: 20_000 });
    await page.reload();
    await expect(page.getByTestId("board-table")).toBeVisible({ timeout: 30_000 });
    await expect(renamed).toHaveCount(0, { timeout: 20_000 });
    expect(errors).toEqual([]);
  });

  test("writes every column type", async ({ page }) => {
    const errors = watchForErrors(page);
    await page.goto(BOARD);
    await expect(page.getByTestId("board-table")).toBeVisible({ timeout: 30_000 });
    const item = row(page, "RMITinerary Explorer");

    // Each write flips to a value the cell does not already hold, so the test is
    // idempotent however the previous run left the board.
    const status = item.getByTestId("status-cell");
    const statusNow = (await status.textContent()) ?? "";
    const nextStatus = statusNow.includes("Done") ? "Stuck" : "Done";
    await status.click();
    await expectWrite(page, "item_column_values", "POST", async () => {
      await page.getByRole("option", { name: nextStatus }).click();
    });
    await expect(status).toContainText(nextStatus, { timeout: 20_000 });

    const priority = item.getByTestId("priority-cell");
    const priorityNow = (await priority.textContent()) ?? "";
    const nextPriority = priorityNow.includes("Low") ? "High" : "Low";
    await priority.click();
    await expectWrite(page, "item_column_values", "POST", async () => {
      await page.getByRole("option", { name: nextPriority }).click();
    });
    await expect(priority).toContainText(nextPriority, { timeout: 20_000 });

    // Person → toggling Duc notifies or un-notifies him; either way the label changes.
    const person = item.getByTestId("person-cell");
    const peopleBefore = (await person.getAttribute("aria-label")) ?? "";
    await person.click();
    const picker = page.getByTestId("person-picker");
    await picker.getByPlaceholder("Search people…").fill("Duc");
    await expectWrite(page, "item_column_values", "POST", async () => {
      await picker.getByText("Duc Tran").click();
    });
    await page.keyboard.press("Escape");
    await expect(person).not.toHaveAttribute("aria-label", peopleBefore, { timeout: 20_000 });
    // The person picker closes before the date cell is clicked, or that click only dismisses it.
    await expect(picker).toBeHidden();

    // Date.
    await item.getByTestId("date-cell").click();
    await page.getByRole("button", { name: "Tomorrow" }).click();
    await page.keyboard.press("Escape");

    await page.reload();
    await expect(row(page, "RMITinerary Explorer").getByTestId("status-cell")).toContainText(nextStatus, { timeout: 30_000 });
    expect(errors).toEqual([]);
  });

  test("comments on an item", async ({ page }) => {
    const errors = watchForErrors(page);
    await page.goto(BOARD);
    await expect(page.getByTestId("board-table")).toBeVisible({ timeout: 30_000 });
    await row(page, "Cover concept – final artwork").getByTestId("item-name").click();
    const panel = page.getByTestId("item-panel");
    await expect(panel).toBeVisible();
    await panel.getByRole("tab", { name: /Updates/ }).click();
    const body = `${RUN} comment`;
    await page.getByTestId("comment-input").fill(body);
    await expectWrite(page, "comments", "POST", async () => {
      await page.getByTestId("comment-submit").click();
    });
    await expect(panel.getByTestId("comment").filter({ hasText: body })).toBeVisible({ timeout: 20_000 });
    await page.reload();
    await page.getByTestId("item-panel").getByRole("tab", { name: /Updates/ }).click();
    await expect(page.getByText(body)).toBeVisible({ timeout: 30_000 });

    // Remove it again: exercises the delete path and leaves the board as found.
    const posted = page.getByTestId("comment").filter({ hasText: body });
    await posted.hover();
    // Two presses: the bin, then "Delete?" (item-updates.tsx, ConfirmDelete).
    await posted.getByTestId("comment-delete").click();
    await expectWrite(page, "comments", "DELETE", async () => {
      await posted.getByTestId("comment-delete-confirm").click();
    });
    await expect(posted).toHaveCount(0, { timeout: 20_000 });
    expect(errors).toEqual([]);
  });

  test("favourites a board", async ({ page }) => {
    const errors = watchForErrors(page);
    await page.goto(BOARD);
    const star = page.getByTestId("favourite-toggle");
    await expect(star).toBeVisible({ timeout: 30_000 });
    const pressed = await star.getAttribute("aria-pressed");
    await expectWrite(page, "board_favourites", pressed === "true" ? "DELETE" : "POST", async () => {
      await star.click();
    });
    await expect(star).toHaveAttribute("aria-pressed", pressed === "true" ? "false" : "true", { timeout: 20_000 });
    // Put it back.
    await expectWrite(page, "board_favourites", pressed === "true" ? "POST" : "DELETE", async () => {
      await star.click();
    });
    await expect(star).toHaveAttribute("aria-pressed", pressed ?? "false", { timeout: 20_000 });
    expect(errors).toEqual([]);
  });

  test("adds and removes a group and a column", async ({ page }) => {
    const errors = watchForErrors(page);
    await page.goto(BOARD);
    await expect(page.getByTestId("board-table")).toBeVisible({ timeout: 30_000 });

    // Groups
    await expectWrite(page, "board_groups", "POST", async () => {
      await page.getByTestId("add-group").click();
    });
    const group = page.getByTestId("group-New group").last();
    await expect(group).toBeVisible({ timeout: 20_000 });
    await group.hover();
    await group.getByRole("button", { name: /Options for New group/ }).click();
    const groupMenu = page.getByRole("menu");
    await expect(groupMenu).toBeVisible({ timeout: 10_000 });
    await groupMenu.getByRole("menuitem", { name: "Delete group", exact: true }).click();
    // Asserted at the HTTP level: the confirmation animates in from a menu that
    // is animating out, so the click needs retries, and the DELETE reaching
    // Postgres is the thing being audited.
    const [groupDeleted] = await Promise.all([
      page.waitForResponse((r) => r.url().includes("/rest/v1/board_groups") && r.request().method() === "DELETE", { timeout: 30_000 }),
      confirm(page),
    ]);
    expect(groupDeleted.ok()).toBeTruthy();

    // Columns
    await page.getByTestId("add-column").first().click();
    const addColumnMenu = page.getByRole("menu");
    await expect(addColumnMenu).toBeVisible({ timeout: 10_000 });
    await expectWrite(page, "board_columns", "POST", async () => {
      await addColumnMenu.getByRole("menuitem", { name: "Number", exact: true }).click();
    });
    const headerMenu = page.getByRole("button", { name: "Number column options", exact: true }).first();
    await expect(headerMenu).toBeVisible({ timeout: 20_000 });
    await headerMenu.click();
    const columnMenu = page.getByRole("menu");
    await expect(columnMenu).toBeVisible({ timeout: 10_000 });
    await columnMenu.getByRole("menuitem", { name: "Delete column", exact: true }).click();
    const [columnDeleted] = await Promise.all([
      page.waitForResponse((r) => r.url().includes("/rest/v1/board_columns") && r.request().method() === "DELETE", { timeout: 30_000 }),
      confirm(page),
    ]);
    expect(columnDeleted.ok()).toBeTruthy();

    // Both are gone once the board reloads from the database.
    await page.reload();
    await expect(page.getByTestId("board-table")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Number column options", exact: true })).toHaveCount(0, { timeout: 20_000 });
    expect(errors).toEqual([]);
  });

  test("opens every board view", async ({ page }) => {
    const errors = watchForErrors(page);
    for (const [view, testid] of [
      ["kanban", "kanban"],
      ["timeline", "timeline"],
      ["calendar", "calendar"],
    ] as const) {
      await page.goto(`${BOARD}?view=${view}`);
      await expect(page.getByTestId(testid)).toBeVisible({ timeout: 30_000 });
    }
    expect(errors).toEqual([]);
  });

  test("reads the other pages", async ({ page }) => {
    const errors = watchForErrors(page);
    for (const [path, heading] of [
      ["/workspace/rmit/my-work", "My Work"],
      ["/workspace/rmit/inbox", "Inbox"],
      ["/workspace/rmit/spreadsheets", "Spreadsheets"],
      ["/workspace/rmit/members", "Members"],
      ["/workspace/rmit/settings", "Settings"],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toContainText(heading, { timeout: 30_000 });
    }
    // Snapshots are the Owners', and say they reach every workspace.
    await page.goto("/workspace/rmit/settings?section=snapshots");
    await expect(page.getByTestId("settings-scope")).toHaveText("Every workspace", { timeout: 20_000 });
    expect(errors).toEqual([]);
  });

  test("opens a tracker sheet", async ({ page }) => {
    const errors = watchForErrors(page);
    await page.goto("/workspace/rmit/spreadsheets");
    await page.getByRole("link").filter({ hasText: "Asset Tracker" }).first().click();
    await expect(page.getByTestId("tracker-grid")).toBeVisible({ timeout: 30_000 });
    expect(errors).toEqual([]);
  });

  test("searches across the workspace", async ({ page }) => {
    const errors = watchForErrors(page);
    await page.goto(BOARD);
    await expect(page.getByTestId("board-table")).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press("Control+f");
    await page.getByPlaceholder(/Search/).first().fill("Explorer");
    await expect(page.getByText("RMITinerary Explorer").first()).toBeVisible({ timeout: 20_000 });
    expect(errors).toEqual([]);
  });

  test("opens a person's profile from the members list", async ({ page }) => {
    const errors = watchForErrors(page);
    await page.goto("/workspace/rmit/members");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Members", { timeout: 30_000 });

    await page.getByTestId("member-profile-link").filter({ hasText: "Emily Carter" }).click();
    await expect(page.getByTestId("profile-name")).toHaveText("Emily Carter", { timeout: 30_000 });
    // Contact details, her teams, the figures, and her work.
    await expect(page.getByText("emily@rmit.local")).toBeVisible();
    await expect(page.getByTestId("profile-teams")).toBeVisible();
    await expect(page.getByTestId("profile-figures")).toBeVisible();
    await expect(page.getByTestId("profile-tab-boards")).toBeVisible();
    await expect(page.getByTestId("profile-task").first()).toBeVisible({ timeout: 20_000 });
    // Admins edit a member's details, joined or not (v0.96, migration 0111); the email stays the server's to change.
    await expect(page.getByTestId("profile-edit")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("edits your own contact details", async ({ page }) => {
    const errors = watchForErrors(page);
    await page.goto(`/workspace/rmit/people/${ADMIN_ID}`);
    await expect(page.getByTestId("profile-name")).toBeVisible({ timeout: 30_000 });

    const title = `Administrator ${RUN}`;
    await page.getByTestId("profile-edit").click();
    await expect(page.getByTestId("edit-profile-dialog")).toBeVisible({ timeout: 10_000 });
    const before = await page.getByLabel("Job title").inputValue();
    await page.getByLabel("Job title").fill(title);
    await expectWrite(page, "profiles", "PATCH", async () => {
      await page.getByTestId("profile-save").click();
    });
    await expect(page.locator("#main").getByText(title)).toBeVisible({ timeout: 20_000 });

    // Stored, not just cached.
    await page.reload();
    await expect(page.locator("#main").getByText(title)).toBeVisible({ timeout: 30_000 });

    // Put it back.
    await page.getByTestId("profile-edit").click();
    await page.getByLabel("Job title").fill(before);
    await expectWrite(page, "profiles", "PATCH", async () => {
      await page.getByTestId("profile-save").click();
    });
    expect(errors).toEqual([]);
  });

  test("converts an uploaded avatar to WebP and stores it", async ({ page }) => {
    const errors = watchForErrors(page);
    await page.goto(`/workspace/rmit/people/${ADMIN_ID}`);
    await expect(page.getByTestId("profile-name")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("profile-edit").click();
    await expect(page.getByTestId("edit-profile-dialog")).toBeVisible({ timeout: 10_000 });

    // A real 512x512 PNG drawn in the page, so the test covers the downscale to
    // 256 and the WebP re-encode, not just the upload call. It is framed in the
    // crop dialog first, and uploaded on "Use photo".
    await page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 512;
      canvas.height = 512;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#e61e2b";
      context.fillRect(0, 0, 512, 512);
      context.fillStyle = "#ffffff";
      context.fillRect(128, 128, 256, 256);
      const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      const input = document.querySelector('[data-testid="avatar-input"]') as HTMLInputElement;
      const transfer = new DataTransfer();
      transfer.items.add(new File([png!], "avatar.png", { type: "image/png" }));
      input.files = transfer.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const [upload] = await Promise.all([
      page.waitForRequest((r) => r.url().includes("/storage/v1/object/") && r.method() !== "GET", { timeout: 30_000 }),
      page.getByTestId("avatar-crop-confirm").click(),
    ]);
    // Stored in the avatars bucket, as a .webp file, and small: the source PNG is
    // 512x512 while what leaves the browser is a 256px WebP.
    expect(upload.url()).toContain("avatars");
    expect(upload.url()).toContain("avatar.webp");
    expect(upload.postDataBuffer()?.byteLength ?? 0).toBeLessThan(30_000);

    // The profile now points at the stored WebP.
    const avatar = page.getByTestId("edit-profile-dialog").locator("img").first();
    await expect(avatar).toHaveAttribute("src", /\.webp/, { timeout: 30_000 });

    // Clean up so the demo workspace looks untouched.
    await page.getByRole("button", { name: "Remove photo" }).click();
    await expect(page.getByTestId("edit-profile-dialog").locator("img")).toHaveCount(0, { timeout: 20_000 });
    expect(errors).toEqual([]);
  });

  test("sends a direct message and reads it back", async ({ page }) => {
    const errors = watchForErrors(page);
    await page.goto(`/workspace/rmit/messages?to=${EMILY_ID}`);
    await expect(page.getByTestId("message-thread")).toBeVisible({ timeout: 30_000 });

    const body = `${RUN} direct message`;
    await page.getByTestId("message-input").fill(body);
    await expectWrite(page, "direct_messages", "POST", async () => {
      await page.getByTestId("message-send").click();
    });
    await expect(page.getByTestId("message-bubble").filter({ hasText: body })).toBeVisible({ timeout: 20_000 });

    // In the database, not just the cache.
    await page.reload();
    await expect(page.getByTestId("message-bubble").filter({ hasText: body })).toBeVisible({ timeout: 30_000 });

    // The conversation is now at the top of the people list.
    await expect(page.getByTestId("message-person").first()).toContainText("Emily Carter");

    // Unsend it, which also leaves the workspace as it was found.
    await page.getByTestId("message-bubble").filter({ hasText: body }).hover();
    await expectWrite(page, "direct_messages", "DELETE", async () => {
      await page.getByRole("button", { name: "Delete message" }).last().click();
    });
    await expect(page.getByTestId("message-bubble").filter({ hasText: body })).toHaveCount(0, { timeout: 20_000 });
    expect(errors).toEqual([]);
  });

  /**
   * The database has to refuse what the UI hides. This talks to PostgREST
   * directly as a guest, so it tests row-level security rather than the buttons:
   * a guest inherits nothing from workspace-visible boards (see
   * private.board_role in supabase/policies/0001_rls_policies.sql).
   */
  test("row-level security refuses a guest, not just the UI", async ({ request }) => {
    // scripts/e2e-supabase.mjs puts these in the environment of the test process.
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    test.skip(!url || !key, "Supabase URL/anon key not available to the test process");

    const rest = (token: string, path: string) =>
      request.get(`${url}/rest/v1/${path}`, { headers: { apikey: key!, Authorization: `Bearer ${token}` } });

    const signInAs = async (email: string) => {
      const response = await request.post(`${url}/auth/v1/token?grant_type=password`, {
        headers: { apikey: key!, "Content-Type": "application/json" },
        data: { email, password: DEMO_PASSWORD },
      });
      expect(response.ok(), `sign in as ${email} → ${response.status()}`).toBeTruthy();
      return (await response.json()).access_token as string;
    };

    // Jane is a GUEST. Creative Requests is workspace-visible, which guests do
    // not inherit, so the rows must not come back at all.
    const guest = await signInAs("jane@rmit.local");
    const boards = await rest(guest, "boards?slug=eq.creative-requests&select=id,name");
    expect(boards.ok()).toBeTruthy();
    expect(await boards.json(), "a guest must not see a workspace-visible board").toEqual([]);

    // An admin can see it, which proves the query itself is right.
    const admin = await signInAs(ADMIN_EMAIL === "admin@rmit.local" ? "danh@rmit.local" : ADMIN_EMAIL);
    const adminBoards = await rest(admin, "boards?slug=eq.creative-requests&select=id,name");
    const adminRows = (await adminBoards.json()) as Array<{ id: string }>;
    expect(adminRows.length, "the board exists for someone allowed to see it").toBe(1);
    const boardId = adminRows[0]!.id;

    // The items are hidden from the guest too, and a write is refused.
    const guestItems = await rest(guest, `items?board_id=eq.${boardId}&select=id`);
    expect(await guestItems.json()).toEqual([]);

    const adminItems = (await (await rest(admin, `items?board_id=eq.${boardId}&select=id,name&limit=1`)).json()) as Array<{ id: string; name: string }>;
    const target = adminItems[0]!;
    const write = await request.patch(`${url}/rest/v1/items?id=eq.${target.id}`, {
      headers: { apikey: key!, Authorization: `Bearer ${guest}`, "Content-Type": "application/json", Prefer: "return=representation" },
      data: { name: "guest should not be able to write this" },
    });
    // PostgREST reports an RLS-blocked update as "nothing matched", never as a success.
    expect(write.status(), "a guest write must not be applied").toBeLessThan(500);
    expect(await write.json().catch(() => []), "no row may be updated").toEqual([]);

    // And the row really is untouched.
    const after = (await (await rest(admin, `items?id=eq.${target.id}&select=name`)).json()) as Array<{ name: string }>;
    expect(after[0]!.name).toBe(target.name);
  });

  /**
   * Notification settings: stored per person, honoured when the next
   * notification is written, and readable only by their owner.
   */
  test("notification settings round-trip and are private to their owner", async ({ page, request }) => {
    const errors = watchForErrors(page);
    await page.goto("/workspace/rmit/inbox");
    await expect(page.getByRole("heading", { name: "Inbox" })).toBeVisible({ timeout: 30_000 });

    await page.getByTestId("notification-settings-button").click();
    await expect(page.getByTestId("notification-settings")).toBeVisible({ timeout: 30_000 });

    // Change one, and watch it reach Postgres.
    await expectWrite(page, "notification_preferences", "POST", async () => {
      await page.getByTestId("delivery-MENTION-UPDATE").click();
    });
    await expect(page.getByTestId("delivery-MENTION-UPDATE")).toHaveAttribute("aria-checked", "true");

    // It is stored, not just on screen.
    await page.reload();
    await page.getByTestId("notification-settings-button").click();
    await expect(page.getByTestId("delivery-MENTION-UPDATE")).toHaveAttribute("aria-checked", "true", { timeout: 30_000 });

    // Nobody else can read the row, even though the delivery view can answer
    // the one question a sender needs.
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (url && key) {
      const token = await (async () => {
        const response = await request.post(`${url}/auth/v1/token?grant_type=password`, {
          headers: { apikey: key, "Content-Type": "application/json" },
          data: { email: "jun@rmit.local", password: DEMO_PASSWORD },
        });
        expect(response.ok(), `sign in as jun → ${response.status()}`).toBeTruthy();
        return (await response.json()).access_token as string;
      })();
      const headers = { apikey: key, Authorization: `Bearer ${token}` };

      const others = await request.get(`${url}/rest/v1/notification_preferences?user_id=eq.${ADMIN_ID}&select=user_id`, { headers });
      expect(await others.json(), "one person's settings are not readable by another").toEqual([]);

      const rules = await request.get(`${url}/rest/v1/notification_delivery_rules?user_id=eq.${ADMIN_ID}&select=user_id,types`, { headers });
      const ruleRows = (await rules.json()) as Array<{ types: Record<string, string> }>;
      expect(ruleRows.length, "a colleague can read the delivery rule it needs to address them").toBe(1);
      expect(ruleRows[0]!.types.MENTION).toBe("UPDATE");
    }

    // Put it back the way it was found.
    await page.getByTestId("delivery-MENTION-NOTIFICATION").click();
    await expect(page.getByTestId("delivery-MENTION-NOTIFICATION")).toHaveAttribute("aria-checked", "true", { timeout: 30_000 });
    expect(errors).toEqual([]);
  });

  test("unsubscribing from a board is stored, and does not touch access to it", async ({ page }) => {
    const errors = watchForErrors(page);
    await page.goto(BOARD);
    await expect(page.getByTestId("board-table")).toBeVisible({ timeout: 30_000 });

    await page.getByTestId("board-menu").click();
    await expectWrite(page, "notification_preferences", "POST", async () => {
      await page.getByTestId("toggle-board-subscription").click();
    });

    await page.reload();
    await expect(page.getByTestId("board-table")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("board-menu").click();
    await expect(page.getByTestId("toggle-board-subscription")).toContainText("Resume notifications", { timeout: 30_000 });

    // Resubscribe, leaving the workspace as it was found.
    await page.getByTestId("toggle-board-subscription").click();
    await expect(page.getByRole("menu")).toHaveCount(0);
    await page.getByTestId("board-menu").click();
    await expect(page.getByTestId("toggle-board-subscription")).toContainText("Mute notifications", { timeout: 30_000 });
    expect(errors).toEqual([]);
  });

});
