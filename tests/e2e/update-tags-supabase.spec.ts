import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

/**
 * Tags in updates on a real database, read by two people.
 *
 * An admin tags a task, a board and a tracker kept to a team they are not on,
 * a private board, a sheet, and an asset and a block of the task; an older
 * update names a block on the kept task. A member who may see none of the
 * kept things opens the same task: those tags are chips that cannot be
 * opened, name only their kind, and say why on hover; the asset and the
 * task's own block still open. Only against the local stack: it writes.
 */
const PROVIDER = process.env.E2E_PROVIDER ?? process.env.PW_PROVIDER ?? "local";
test.skip(PROVIDER !== "supabase", "Supabase only");

const env = Object.fromEntries(
  readFileSync(".env.local", "utf8")
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith("#") && l.includes("="))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^['"]|['"]$/g, "")]),
);
const URL_ = env.NEXT_PUBLIC_SUPABASE_URL ?? "";
if (PROVIDER === "supabase" && !URL_.includes("127.0.0.1")) throw new Error("Refusing: this spec writes to the database and runs only against the local stack");
const service = (): SupabaseClient => createClient(URL_, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

const SHARED_BOARD = "rmitinerary-2026";
const SECRET = "E2E Tag secret";

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByTestId("login-password").fill(password);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/workspace\/[^/]+$/, { timeout: 60_000 });
}

/** Types "@" and a name into the composer, waits for the option and picks it. */
async function tag(page: Page, query: string, kind: string, label: string) {
  await page.keyboard.type(`@${query}`, { delay: 20 });
  const option = page.locator(`[data-testid="tag-option"][data-kind="${kind}"]`, { hasText: label });
  await expect(option).toBeVisible({ timeout: 20_000 });
  await option.click();
  await page.keyboard.type(" ");
}

interface Fixture {
  wsId: string;
  teamId: string;
  secretBoardId: string;
  privateBoardId: string;
  hiddenTaskId: string;
  trackerId: string;
  sheetId: string;
  sharedTaskId: string;
  assetId: string;
  blockId: string;
  hiddenBlockId: string;
  /** The update naming the kept task's block, posted before the test's own. */
  olderCommentId: string;
  /** The seat this test gave Jun on the shared board, to take away again; null when Jun already had one. */
  junSeatId: string | null;
}

async function setUp(db: SupabaseClient): Promise<Fixture> {
  await tearDown(db);
  const ws = (await db.from("workspaces").select("id").eq("slug", "rmit").single()).data!;
  const admin = (await db.from("profiles").select("id").eq("email", "admin@rmit.local").single()).data!;
  /** The one row a fixture write or read returns: every one here selects only its id. */
  const one = async (query: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<{ id: string }> => {
    const { data, error } = await query;
    if (error || !data) throw new Error(error?.message ?? "no row");
    return data as { id: string };
  };
  // A team that keeps its boards to itself, with nobody on it: only admins see it.
  const team = await one(db.from("teams").insert({ workspace_id: ws.id, name: `${SECRET} team`, board_visibility: "TEAM" }).select("id").single());
  const secretBoard = await one(db.from("boards").insert({ workspace_id: ws.id, team_id: team.id, name: `${SECRET} board`, slug: "e2e-tag-secret-board", owner_id: admin.id }).select("id").single());
  const privateBoard = await one(db.from("boards").insert({ workspace_id: ws.id, team_id: null, name: `${SECRET} private board`, slug: "e2e-tag-private-board", visibility: "PRIVATE", owner_id: admin.id }).select("id").single());
  const group = await one(db.from("board_groups").insert({ board_id: secretBoard.id, name: "Work" }).select("id").single());
  const hidden = await one(db.from("items").insert({ board_id: secretBoard.id, group_id: group.id, name: `${SECRET} hidden task`, created_by: admin.id }).select("id").single());
  const tracker = await one(db.from("trackers").insert({ workspace_id: ws.id, team_id: team.id, name: `${SECRET} tracker`, created_by: admin.id }).select("id").single());
  const sheet = await one(db.from("tracker_sheets").insert({ tracker_id: tracker.id, name: `${SECRET} sheet` }).select("id").single());
  // The task both people can read, on a board open to the workspace.
  const shared = await one(db.from("boards").select("id").eq("workspace_id", ws.id).eq("slug", SHARED_BOARD).single());
  const sharedGroup = await one(db.from("board_groups").select("id").eq("board_id", shared.id).order("position").limit(1).single());
  const task = await one(db.from("items").insert({ board_id: shared.id, group_id: sharedGroup.id, name: "E2E Tag shared task", created_by: admin.id, position: -1 }).select("id").single());
  const asset = await one(db.from("item_assets").insert({ item_id: task.id, board_id: shared.id, name: "E2E Tag poster", created_by: admin.id }).select("id").single());
  // A block on the task (two lines sharing a block id), and one on the kept task.
  const blockId = randomUUID();
  for (const [i, name] of ["Kit banner", "Kit flyer"].entries()) await one(db.from("item_assets").insert({ item_id: task.id, board_id: shared.id, name, block_id: blockId, block_name: "E2E Tag kit", position: 10 + i, created_by: admin.id }).select("id").single());
  const hiddenBlockId = randomUUID();
  await one(db.from("item_assets").insert({ item_id: hidden.id, board_id: secretBoard.id, name: `${SECRET} line`, block_id: hiddenBlockId, block_name: `${SECRET} kit`, created_by: admin.id }).select("id").single());
  // A Links cell on the shared task pointing at the kept board.
  const linkColumn = await one(db.from("board_columns").insert({ board_id: shared.id, name: "E2E Tag link", type: "LINK", settings: { kind: "none" }, position: 9999, width: 170 }).select("id").single());
  await one(
    db
      .from("item_column_values")
      .insert({ item_id: task.id, column_id: linkColumn.id, value_json: { type: "LINK", url: "", text: null, target: { kind: "board", id: secretBoard.id } } })
      .select("id")
      .single(),
  );
  const older = await one(db.from("comments").insert({ item_id: task.id, author_id: admin.id, body: `Earlier: {#block:${hiddenBlockId}}`, created_at: new Date(Date.now() - 3_600_000).toISOString() }).select("id").single());
  // Jun may write on the shared board (to try the picker), and on nothing kept.
  const junId = (await one(db.from("profiles").select("id").eq("email", "jun@rmit.local").single())).id as string;
  const seated = (await db.from("board_members").select("id, role").eq("board_id", shared.id).eq("user_id", junId).maybeSingle()).data;
  let junSeatId: string | null = null;
  if (!seated) junSeatId = (await one(db.from("board_members").insert({ board_id: shared.id, user_id: junId, role: "EDITOR" }).select("id").single())).id as string;
  else if (seated.role === "VIEWER") throw new Error("Jun is a viewer on the shared board; pick another board");
  return {
    junSeatId, wsId: ws.id, teamId: team.id, secretBoardId: secretBoard.id, privateBoardId: privateBoard.id, hiddenTaskId: hidden.id, trackerId: tracker.id, sheetId: sheet.id, sharedTaskId: task.id, assetId: asset.id, blockId, hiddenBlockId, olderCommentId: older.id };
}

async function tearDown(db: SupabaseClient) {
  const tasks = (await db.from("items").select("id").eq("name", "E2E Tag shared task")).data ?? [];
  if (tasks.length) {
    await db.from("comments").delete().in("item_id", tasks.map((t) => t.id));
    await db.from("items").delete().in("id", tasks.map((t) => t.id));
  }
  await db.from("board_columns").delete().eq("name", "E2E Tag link");
  await db.from("trackers").delete().eq("name", `${SECRET} tracker`);
  await db.from("boards").delete().in("slug", ["e2e-tag-secret-board", "e2e-tag-private-board"]);
  await db.from("teams").delete().eq("name", `${SECRET} team`);
}

test("tags in an update open for those who may see them and stay locked, unnamed, for those who may not", async ({ page, browser }) => {
  test.setTimeout(300_000);
  const db = service();
  const f = await setUp(db);
  try {
    const taskUrl = `/workspace/rmit/boards/${SHARED_BOARD}?item=${f.sharedTaskId}&tab=updates`;

    // --- The admin tags one of everything.
    await signIn(page, "admin@rmit.local", "admin123");
    await page.goto(taskUrl);
    const composer = page.getByTestId("comment-input");
    await expect(composer).toBeVisible({ timeout: 60_000 });
    await composer.click();

    // One "@" for people and tags: a few people, then the categories, and no more.
    await page.getByTestId("format-mention").click();
    const list = page.getByTestId("mention-list");
    await expect(list.getByTestId("mention-option").first()).toBeVisible({ timeout: 20_000 });
    expect(await list.getByTestId("mention-option").count()).toBeLessThanOrEqual(4);
    await expect(list.locator('[data-testid="tag-category"][data-kind="people"]')).toBeVisible();
    await expect(list.locator('[data-testid="tag-category"][data-kind="sheet"]')).toBeVisible({ timeout: 20_000 });
    await expect(list.locator('[data-testid="tag-category"][data-kind="block"]')).toBeVisible();
    expect(await list.getByTestId("tag-option").count()).toBe(0);
    // A category picked lists that kind alone, and Backspace steps back.
    await list.locator('[data-testid="tag-category"][data-kind="sheet"]').click();
    await expect(list).toHaveAttribute("data-scope", "sheet");
    await expect(list.locator('[data-testid="tag-option"][data-kind="sheet"]', { hasText: `${SECRET} sheet` })).toBeVisible({ timeout: 20_000 });
    expect(await list.locator('[data-testid="tag-option"]:not([data-kind="sheet"]), [data-testid="mention-option"]').count()).toBe(0);
    await page.keyboard.press("Backspace");
    await expect(page.getByTestId("tag-scope-back")).toHaveCount(0);
    await expect(list.locator('[data-testid="tag-category"][data-kind="tracker"]')).toBeVisible();
    // Trackers by keyboard: down to its row, Enter.
    const rows = await list.locator('[role="option"]').evaluateAll((all) => all.map((row) => row.getAttribute("data-kind") ?? "person"));
    for (let i = 0; i < rows.indexOf("tracker"); i++) await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(list.locator('[data-testid="tag-option"][data-kind="tracker"]', { hasText: `${SECRET} tracker` })).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("tag-scope-back").click();
    await expect(list).not.toHaveAttribute("data-scope", /./);
    // Everyone, under People.
    await list.locator('[data-testid="tag-category"][data-kind="people"]').click();
    await expect(list).toHaveAttribute("data-scope", "people");
    await expect(list.getByTestId("mention-option").first()).toBeVisible();
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
    await expect(page.getByTestId("mention-list")).toHaveCount(0);

    await page.keyboard.type("Check ");

    // Tasks come from the server: the picker says it is searching on the way.
    await page.keyboard.type("@E2E Tag secret hid", { delay: 20 });
    await expect(page.getByTestId("tag-list-loading").or(page.locator('[data-testid="tag-option"][data-kind="task"]'))).toBeVisible({ timeout: 10_000 });
    const hiddenOption = page.locator('[data-testid="tag-option"][data-kind="task"]', { hasText: `${SECRET} hidden task` });
    await expect(hiddenOption).toBeVisible({ timeout: 20_000 });
    await hiddenOption.click();
    await page.keyboard.type(" ");
    await tag(page, "E2E Tag secret team", "team", `${SECRET} team`);
    await tag(page, "E2E Tag secret board", "board", `${SECRET} board`);
    await tag(page, "E2E Tag secret private", "board", `${SECRET} private board`);
    await tag(page, "E2E Tag secret tracker", "tracker", `${SECRET} tracker`);
    await tag(page, "E2E Tag secret sheet", "sheet", `${SECRET} sheet`);
    await tag(page, "poster", "asset", "E2E Tag poster");
    await tag(page, "kit", "block", "E2E Tag kit");
    await expect(page.getByTestId("tag-chip-editor")).toHaveCount(8);
    await page.getByTestId("comment-submit").click();

    // Stored by id alone, never by name.
    const posted = () => db.from("comments").select("body").eq("item_id", f.sharedTaskId).neq("id", f.olderCommentId);
    await expect.poll(async () => (await posted()).data?.[0]?.body ?? "", { timeout: 15_000 }).toContain("{#block:");
    const body = (await posted().single()).data!.body as string;
    for (const token of [`{#block:${f.blockId}}`, `{#task:${f.hiddenTaskId}}`, `{#team:${f.teamId}}`, `{#board:${f.secretBoardId}}`, `{#board:${f.privateBoardId}}`, `{#tracker:${f.trackerId}}`, `{#sheet:${f.sheetId}}`, `{#asset:${f.assetId}}`]) expect(body).toContain(token);
    expect(body).not.toContain(SECRET);

    // The admin may open every one of them, and sees their names: the older update's block too.
    const chips = page.getByTestId("comment").getByTestId("tag-chip");
    await expect(chips).toHaveCount(9, { timeout: 20_000 });
    await expect(page.locator('[data-testid="comment"] [data-testid="tag-chip"][data-state="open"]')).toHaveCount(9, { timeout: 20_000 });
    const keptBlock = page.locator(`[data-testid="comment"] [data-testid="tag-chip"][data-kind="block"][href]`);
    await expect(keptBlock).toHaveText(`${SECRET} kit`);
    await expect(keptBlock).toHaveAttribute("href", /tab=assets/);
    await expect(page.locator('[data-testid="comment"] [data-testid="tag-chip"][data-kind="task"]')).toHaveText(`${SECRET} hidden task`);
    await expect(page.locator('[data-testid="comment"] [data-testid="tag-chip"][data-kind="team"]')).toHaveAttribute("href", `/workspace/rmit/teams/${f.teamId}`);

    // The asset opens in place: the Assets tab, that line open and in view.
    await page.locator('[data-testid="comment"] [data-testid="tag-chip"][data-kind="asset"]').click();
    const line = page.locator(`[data-testid="assets-tab"] [data-asset-id="${f.assetId}"]`);
    await expect(line).toBeVisible({ timeout: 20_000 });
    await expect(line.getByTestId("asset-details")).toBeVisible();
    await expect(line).toHaveAttribute("data-flash", "true");

    // So does the block: the Assets tab, that block in view and lit for a moment.
    await page.goto(taskUrl);
    const ownBlock = page.locator('[data-testid="comment"] button[data-testid="tag-chip"][data-kind="block"]');
    await expect(ownBlock).toHaveText("E2E Tag kit", { timeout: 30_000 });
    await ownBlock.click();
    const block = page.locator(`[data-testid="assets-tab"] [data-block-id="${f.blockId}"]`);
    await expect(block).toBeVisible({ timeout: 20_000 });
    await expect(block).toHaveAttribute("data-flash", "true");
    await expect(block.getByTestId("asset-line")).toHaveCount(2);

    // A Links cell pointing at the kept board: the admin reads its name and can open it.
    await page.goto(taskUrl.replace("tab=updates", "tab=overview"));
    const adminLink = page.getByTestId("link-target").getByTestId("tag-chip");
    await expect(adminLink).toHaveText(`${SECRET} board`, { timeout: 30_000 });
    await expect(adminLink).toHaveAttribute("href", /e2e-tag-secret-board/);

    // --- A member on none of it opens the same task.
    const juns = await browser.newContext();
    const jun = await juns.newPage();
    try {
      await signIn(jun, "jun@rmit.local", "Password123!");
      await jun.goto(taskUrl);
      const junChips = jun.getByTestId("comment").getByTestId("tag-chip");
      await expect(junChips).toHaveCount(9, { timeout: 60_000 });
      // Seven locked (the kept task's block among them), settled (not loading), and this task's asset and block open.
      await expect(jun.locator('[data-testid="comment"] [data-testid="tag-chip"][data-state="locked"]')).toHaveCount(7, { timeout: 30_000 });
      await expect(jun.locator('[data-testid="comment"] [data-testid="tag-chip"][data-kind="asset"]')).toHaveAttribute("data-state", "open");
      await expect(jun.locator('[data-testid="comment"] [data-testid="tag-chip"][data-kind="asset"]')).toHaveText("E2E Tag poster");
      await expect(jun.locator('[data-testid="comment"] [data-testid="tag-chip"][data-kind="block"][data-state="open"]')).toHaveText("E2E Tag kit");
      const lockedBlock = jun.locator('[data-testid="comment"] [data-testid="tag-chip"][data-kind="block"][data-state="locked"]');
      await expect(lockedBlock).toHaveText("Asset block");
      await lockedBlock.focus();
      await expect(jun.getByRole("tooltip").filter({ hasText: "You don't have access to this asset block's task, or it was deleted." })).toHaveCount(1);
      await lockedBlock.blur();

      // A locked chip is never a link, names only its kind, and says why.
      const lockedBoard = jun.locator('[data-testid="comment"] [data-testid="tag-chip"][data-kind="board"]').first();
      await expect(lockedBoard).toHaveAttribute("aria-disabled", "true");
      await expect(lockedBoard).toHaveText("Board");
      expect(await jun.locator('[data-testid="comment"] a[data-testid="tag-chip"][data-state="locked"]').count()).toBe(0);
      await lockedBoard.hover();
      await expect(jun.getByRole("tooltip")).toContainText("You don't have access to this board, or it was deleted.");
      // Moved away the way a pointer moves (a single jump leaves Radix thinking it is on its way to the tooltip).
      await jun.mouse.move(600, 600, { steps: 12 });
      // The reason reaches the keyboard too: a locked chip takes focus.
      const lockedTask = jun.locator('[data-testid="comment"] [data-testid="tag-chip"][data-kind="task"]');
      await lockedTask.focus();
      await expect(jun.getByRole("tooltip").filter({ hasText: "You don't have access to this task's board, or it was deleted." })).toHaveCount(1);
      await lockedTask.blur();
      const lockedTeam = jun.locator('[data-testid="comment"] [data-testid="tag-chip"][data-kind="team"]');
      await lockedTeam.focus();
      await expect(jun.getByRole("tooltip").filter({ hasText: "You don't have access to this team, or it was deleted." })).toHaveCount(1);
      await lockedTeam.blur();
      // Clicking does nothing. (Forced: Playwright itself treats an aria-disabled element as not clickable.)
      const before = jun.url();
      await jun.locator('[data-testid="comment"] [data-testid="tag-chip"][data-kind="team"]').click({ force: true });
      await jun.waitForTimeout(500);
      expect(jun.url()).toBe(before);

      // Nothing kept from Jun is named anywhere on the page.
      await expect(jun.locator("body")).not.toContainText(SECRET);

      // The same Links cell is locked for Jun: the kind, no link, no name.
      await jun.goto(taskUrl.replace("tab=updates", "tab=overview"));
      const junLink = jun.getByTestId("link-target").getByTestId("tag-chip");
      await expect(junLink).toHaveAttribute("data-state", "locked", { timeout: 30_000 });
      await expect(junLink).toHaveText("Board");
      expect(await jun.locator('a[data-testid="tag-chip"]').filter({ hasText: SECRET }).count()).toBe(0);
      await expect(jun.locator("body")).not.toContainText(SECRET);
      await jun.goto(taskUrl);
      await expect(jun.getByTestId("comment-input")).toBeVisible({ timeout: 60_000 });

      // Jun's own picker offers none of it: not in any category browsed,
      await jun.getByTestId("comment-input").click();
      await jun.getByTestId("format-mention").click();
      const junList = jun.getByTestId("mention-list");
      await expect(junList.locator('[data-testid="tag-category"][data-kind="task"]')).toBeVisible({ timeout: 20_000 });
      const junKinds = await junList.getByTestId("tag-category").evaluateAll((all) => all.map((row) => row.getAttribute("data-kind")!));
      for (const kind of junKinds) {
        await junList.locator(`[data-testid="tag-category"][data-kind="${kind}"]`).click();
        await expect(junList).toHaveAttribute("data-scope", kind);
        await expect(jun.getByTestId("tag-list-loading")).toHaveCount(0, { timeout: 20_000 });
        await expect(junList).not.toContainText(SECRET);
        await jun.keyboard.press("Backspace");
      }
      await jun.keyboard.press("Backspace");
      await expect(junList).toHaveCount(0);
      // nor when searched.
      await jun.keyboard.type("@E2E Tag", { delay: 20 });
      await expect(junList.locator('[data-testid="tag-option"][data-kind="asset"]', { hasText: "E2E Tag poster" })).toBeVisible({ timeout: 20_000 });
      await expect(junList.locator('[data-testid="tag-option"][data-kind="block"]', { hasText: "E2E Tag kit" })).toBeVisible();
      await expect(jun.getByTestId("tag-list-loading")).toHaveCount(0, { timeout: 20_000 });
      await expect(junList).not.toContainText(SECRET);
      // Searched outright, the hidden task is not found either.
      await jun.keyboard.type(" secret", { delay: 20 });
      await expect(jun.getByTestId("tag-list-loading")).toHaveCount(0, { timeout: 20_000 });
      await expect(jun.locator('[data-testid="tag-option"]')).toHaveCount(0);
    } finally {
      await juns.close();
    }
  } finally {
    if (f.junSeatId) await db.from("board_members").delete().eq("id", f.junSeatId);
    await tearDown(db);
  }
});
