import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

/**
 * The team at full size (sixteen people) on the DISPOSABLE Supabase stack,
 * timed: everyone signs in and opens the same board, then the same linked
 * tracker sheet, types into it in the same moment, then merges, a formula and
 * more typing all at once; then everyone opens the same task and its journey.
 * After each step the database must hold every edit, the task's assets must
 * follow, and every screen must show the same thing without a reload.
 *
 * Each step's time is taken per person and reported as the middle (p50), the
 * slow end (p95) and the slowest, so it says what a busy morning feels like.
 *
 *   E2E_PROVIDER=supabase PW_PROVIDER=supabase npx playwright test -c <config at :3300> tests/e2e/team-load-supabase.spec.ts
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

const RUN = Date.now().toString(36).slice(-5);
const TAG = `TEAM ${RUN}`;
// Sixteen members (no guests: a guest may not edit a sheet).
const STAFF = ["admin", "danh", "duc", "emily", "hil", "linh", "minh", "sarah", "thao", "tuyet", "jun", "tom", "chloe", "grace", "priya", "ravi"];
const PEOPLE = STAFF.map((name) => [`${name}@rmit.local`, name === "admin" ? "admin123" : "Password123!"] as const);
const N = PEOPLE.length;
const CONVERGE = { timeout: 60_000 };
const service = (): SupabaseClient => createClient(URL_, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

/** Per-person times for each step, summarised at the end. */
const times: Record<string, number[]> = {};
async function timed<T>(step: string, run: () => Promise<T>): Promise<T> {
  const t = performance.now();
  try {
    return await run();
  } finally {
    (times[step] ??= []).push(Math.round(performance.now() - t));
  }
}
function summary(): string {
  const pct = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!;
  return Object.entries(times)
    .map(([step, list]) => {
      const sorted = [...list].sort((a, b) => a - b);
      return `${step.padEnd(34)} n=${String(sorted.length).padStart(2)}  p50 ${String(pct(sorted, 50)).padStart(6)} ms  p95 ${String(pct(sorted, 95)).padStart(6)} ms  max ${String(sorted[sorted.length - 1]).padStart(6)} ms`;
    })
    .join("\n");
}

async function signedIn(browser: Browser, email: string, password: string): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  const page = await context.newPage();
  page.setDefaultTimeout(90_000);
  await timed("0 sign in", async () => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByTestId("login-password").fill(password);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(/\/workspace\/[^/]+$/, { timeout: 120_000 });
  });
  return page;
}

const cell = (page: Page, row: number, col: number) => page.locator(`[data-testid="tracker-grid"] tbody tr[data-r="${row}"] td[data-c="${col}"]`);
async function saved(page: Page) {
  await expect(page.getByText(/Unsaved changes|Saving…/)).toHaveCount(0, { timeout: 60_000 });
}

test("sixteen people: the board, one shared sheet with merges and formulas, one task, all at once and timed", async ({ browser }) => {
  test.setTimeout(40 * 60_000);
  const db = service();
  const workspace = (await db.from("workspaces").select("id").eq("slug", "rmit").single()).data!;
  const board = (await db.from("boards").select("id, slug, team_id").eq("workspace_id", workspace.id).eq("slug", "dooh-production").single()).data!;
  const group = (await db.from("board_groups").select("id, name").eq("board_id", board.id).order("position").limit(1).single()).data!;
  const profiles = (await db.from("profiles").select("id, email").in("email", PEOPLE.map(([e]) => e))).data!;
  expect(profiles.length).toBe(N);
  const admin = profiles.find((p) => p.email === "admin@rmit.local")!.id as string;

  // The four beyond the usual ten get an editor's seat on the board for the run.
  const seatRows = (await db.from("board_members").select("id, user_id, role").eq("board_id", board.id)).data! as Array<{ id: string; user_id: string; role: string }>;
  const seats = seatRows.map((s) => s.user_id);
  const added = profiles.filter((p) => !seats.includes(p.id)).map((p) => ({ board_id: board.id, user_id: p.id, role: "EDITOR" }));
  const addedSeats = added.length ? ((await db.from("board_members").insert(added).select("id")).data ?? []).map((s) => s.id as string) : [];
  // A viewer's seat among them is an editor's for the run, and put back after.
  const viewers = seatRows.filter((s) => s.role === "VIEWER" && profiles.some((p) => p.id === s.user_id));
  if (viewers.length) await db.from("board_members").update({ role: "EDITOR" }).in("id", viewers.map((v) => v.id));

  // The task, and a tracker sheet holding its assets: one row each, a Sizes column read into the spec, a Notes column nobody maps.
  const task = (await db.from("items").insert({ board_id: board.id, group_id: group.id, name: `${TAG} kit`, position: -1, created_by: admin }).select("id").single()).data!;
  const columns = [
    { id: "c-name", name: "Asset", type: "text", width: 160 },
    { id: "c-qty", name: "Qty", type: "number", width: 90 },
    { id: "c-size", name: "Sizes", type: "text", width: 140 },
    { id: "c-note", name: "Notes", type: "text", width: 200 },
  ];
  const rows = Array.from({ length: N }, (_, i) => ({ id: `r${i}`, kind: "data", cells: { "c-name": `${TAG} asset ${i}` } }));
  const mapping = { name: "c-name", type: { columnId: null, value: null }, quantity: { columnId: "c-qty", value: null }, pic: { columnId: null, value: null }, due: { columnId: null, value: null }, done: { columnId: null, values: [] }, spec: ["c-size"], links: [] };
  const tracker = (await db.from("trackers").insert({ workspace_id: workspace.id, team_id: board.team_id, name: `${TAG} tracker`, created_by: admin }).select("id").single()).data!;
  const sheet = (await db.from("tracker_sheets").insert({ tracker_id: tracker.id, name: "Deliverables", position: 0, columns, rows, frozen_columns: 0, item_id: task.id, asset_mapping: mapping }).select("id").single()).data!;
  const sheetUrl = `/workspace/rmit/spreadsheets/${tracker.id}?sheet=${sheet.id}`;
  const readSheet = async () => (await db.from("tracker_sheets").select("rows").eq("id", sheet.id).single()).data!.rows as Array<{ id: string; cells: Record<string, unknown>; spans?: Record<string, { col: string; row?: string }> }>;
  const lines = async () => (await db.from("item_assets").select("name, quantity, notes").eq("item_id", task.id)).data ?? [];

  const pages: Page[] = [];
  try {
    // 0. Everyone signs in at once.
    pages.push(...(await Promise.all(PEOPLE.map(([email, password]) => signedIn(browser, email, password)))));

    // 1. Everyone opens the board at once.
    await Promise.all(pages.map((page) => timed("1 open the board", async () => {
      await page.goto(`/workspace/rmit/boards/${board.slug}`);
      await expect(page.locator(`[data-testid="item-row"][data-item-name="${TAG} kit"]`)).toBeVisible({ timeout: 90_000 });
    })));

    // 2. Everyone opens the sheet at once.
    await Promise.all(pages.map((page) => timed("2 open the sheet", async () => {
      await page.goto(sheetUrl);
      await expect(cell(page, N - 1, 0)).toContainText(`${TAG} asset ${N - 1}`, { timeout: 90_000 });
      // Editable once the linked task's rights are known: the editing tools show, as a person would see.
      await expect(page.getByRole("button", { name: "Insert row" })).toBeVisible({ timeout: 30_000 }).catch(async (error) => {
        console.log(`CANNOT EDIT: ${STAFF[pages.indexOf(page)]} (${await page.locator("[data-testid=linked-sheet-bar]").innerText().catch(() => "no bar")})`);
        throw error;
      });
    })));

    // 3. Everyone types a quantity into their own row in the same moment: every value is kept, and the task's assets follow.
    await Promise.all(pages.map((page, i) => timed("3 type and save (own row)", async () => {
      await cell(page, i, 1).click();
      await page.keyboard.type(String(i + 1));
      await page.keyboard.press("Enter");
      await saved(page);
    })));
    try {
      await timed("3 all in the database", () => expect.poll(async () => (await readSheet()).filter((r) => typeof r.cells["c-qty"] === "number").length, CONVERGE).toBe(N));
    } catch (error) {
      // Which edits went missing, and what those people's screens say.
      const now = await readSheet();
      const missing = Array.from({ length: N }, (_, i) => i).filter((i) => typeof now.find((r) => r.id === `r${i}`)!.cells["c-qty"] !== "number");
      for (const i of missing) {
        const page = pages[i]!;
        const indicator = await page.locator("[aria-live=polite]").allInnerTexts();
        const shown = await cell(page, i, 1).innerText();
        console.log(`MISSING row ${i} (${STAFF[i]}): screen shows "${shown}", save state ${JSON.stringify(indicator)}`);
      }
      throw error;
    }
    const typed = await readSheet();
    for (let i = 0; i < N; i++) expect(typed.find((r) => r.id === `r${i}`)!.cells["c-qty"]).toBe(i + 1);
    await timed("3 assets follow", () => expect.poll(async () => (await lines()).reduce((sum, l) => sum + ((l.quantity as number | null) ?? 0), 0), CONVERGE).toBe((N * (N + 1)) / 2));
    expect((await lines()).length).toBe(N);
    await Promise.all(pages.map((page) => timed("3 every screen shows all", () => Promise.all(Array.from({ length: N }, (_, i) => expect(cell(page, i, 1)).toHaveText(String(i + 1), CONVERGE))))));

    // 4. All at once: one person merges Sizes down three rows (after typing them), one puts a formula in Notes, everyone else types a note.
    await Promise.all(pages.map((page, i) => timed("4 merge / formula / note", async () => {
      if (i === 0) {
        await cell(page, 0, 2).click();
        await page.keyboard.type("300x250, 728x90");
        await page.keyboard.press("Enter");
        await cell(page, 0, 2).click();
        await cell(page, 2, 2).click({ modifiers: ["Shift"] });
        await page.getByRole("button", { name: "Merge cells" }).click();
        // The two rows below take the merged Sizes into their assets' spec: the merge says so first.
        const confirm = page.getByRole("alertdialog");
        await expect(confirm).toContainText("The task has 2 assets changed.");
        await confirm.getByRole("button", { name: "Merge" }).click();
        await expect(cell(page, 0, 2)).toHaveAttribute("rowspan", "3");
      } else if (i === 1) {
        await cell(page, 0, 3).click();
        await page.keyboard.type(`=SUM(B1:B${N})`);
        await page.keyboard.press("Enter");
      } else {
        await cell(page, i, 3).click();
        await page.keyboard.type(`note ${i}`);
        await page.keyboard.press("Enter");
      }
      await saved(page);
    })));
    const total = (N * (N + 1)) / 2;
    await timed("4 all in the database", () =>
      expect
        .poll(async () => {
          const now = await readSheet();
          const r0 = now.find((r) => r.id === "r0")!;
          const notes = now.filter((r) => typeof r.cells["c-note"] === "string" && String(r.cells["c-note"]).startsWith("note ")).length;
          return [!!r0.spans?.["c-size"], String(r0.cells["c-note"] ?? "").startsWith("=SUM("), notes].join("|");
        }, CONVERGE)
        .toBe(`true|true|${N - 2}`),
    );
    // Every quantity is still there: nobody's typing undid anybody else's.
    const after = await readSheet();
    for (let i = 0; i < N; i++) expect(after.find((r) => r.id === `r${i}`)!.cells["c-qty"]).toBe(i + 1);
    // The merged Sizes cell is in the spec of each of the three assets it covers.
    await timed("4 assets follow", () => expect.poll(async () => (await lines()).filter((l) => l.notes === "Sizes: 300x250, 728x90").length, CONVERGE).toBe(3));
    await Promise.all(pages.map((page) => timed("4 every screen shows all", async () => {
      await expect(cell(page, 0, 2)).toHaveAttribute("rowspan", "3", CONVERGE);
      await expect(cell(page, 0, 3)).toHaveText(String(total), CONVERGE);
      for (let i = 2; i < N; i++) await expect(cell(page, i, 3)).toHaveText(`note ${i}`, CONVERGE);
    })));

    // 5. Everyone opens the task and its journey at once.
    const taskUrl = `/workspace/rmit/boards/${board.slug}?item=${task.id}`;
    await Promise.all(pages.map((page) => timed("5 open the task", async () => {
      await page.goto(taskUrl);
      const panel = page.getByTestId("item-panel").or(page.getByTestId("item-popup"));
      await expect(panel).toContainText(`${TAG} kit`, { timeout: 90_000 });
      await expect(panel.getByTestId("item-trackers")).toBeVisible({ timeout: 60_000 });
    })));
    await Promise.all(pages.map((page) => timed("5 open its journey", async () => {
      const panel = page.getByTestId("item-panel").or(page.getByTestId("item-popup"));
      await panel.getByTestId("panel-menu").click();
      await page.getByTestId("open-task-journey").click();
      await expect(page.getByTestId("task-journey").getByTestId("journey-step").first()).toBeVisible({ timeout: 60_000 });
    })));
  } finally {
    console.log(`\n${N} PEOPLE, TIMINGS\n${summary()}\n`);
    await Promise.all(pages.map((page) => page.context().close().catch(() => undefined)));
    await db.from("tracker_sheets").delete().eq("id", sheet.id);
    await db.from("trackers").delete().eq("id", tracker.id);
    await db.from("items").delete().eq("id", task.id);
    if (addedSeats.length) await db.from("board_members").delete().in("id", addedSeats);
    if (viewers.length) await db.from("board_members").update({ role: "VIEWER" }).in("id", viewers.map((v) => v.id));
  }
});
