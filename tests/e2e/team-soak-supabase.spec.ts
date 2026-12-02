import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

/**
 * A working morning, compressed, on the DISPOSABLE Supabase stack: sixteen
 * people working at once for several minutes rather than in one burst. Eight
 * keep editing one linked tracker sheet (their own rows, over and over); eight
 * keep working the board (statuses, updates, ticking asset lines on their own
 * task). Then all sixteen type into the same sheet cell at once.
 *
 * Afterwards the database must hold exactly the last thing each person did, the
 * task's assets must match the sheet, every screen must agree, and no page may
 * have thrown or said "Could not save". Every action is timed.
 *
 *   E2E_PROVIDER=supabase PW_PROVIDER=supabase npx playwright test -c <config at :3300> tests/e2e/team-soak-supabase.spec.ts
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
const TAG = `SOAK ${RUN}`;
const SHEET_PEOPLE = ["admin", "danh", "duc", "emily", "hil", "linh", "minh", "sarah"];
const BOARD_PEOPLE = ["thao", "tuyet", "jun", "tom", "chloe", "grace", "priya", "ravi"];
const ALL = [...SHEET_PEOPLE, ...BOARD_PEOPLE];
const password = (name: string) => (name === "admin" ? "admin123" : "Password123!");
/** How long everyone keeps working. */
const DURATION_MS = Number(process.env.SOAK_MS ?? 4 * 60_000);
const ROWS_EACH = 3;
const CONVERGE = { timeout: 90_000 };
const service = (): SupabaseClient => createClient(URL_, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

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
      return `${step.padEnd(30)} n=${String(sorted.length).padStart(3)}  p50 ${String(pct(sorted, 50)).padStart(6)} ms  p95 ${String(pct(sorted, 95)).padStart(6)} ms  max ${String(sorted[sorted.length - 1]).padStart(6)} ms`;
    })
    .join("\n");
}

const problems: string[] = [];
async function signedIn(browser: Browser, name: string): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  const page = await context.newPage();
  page.setDefaultTimeout(90_000);
  page.on("pageerror", (error) => problems.push(`${name}: page error: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource|favicon|ResizeObserver/i.test(message.text())) problems.push(`${name}: console: ${message.text().slice(0, 200)}`);
  });
  await timed("sign in", async () => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(`${name}@rmit.local`);
    await page.getByTestId("login-password").fill(password(name));
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(/\/workspace\/[^/]+$/, { timeout: 120_000 });
  });
  return page;
}

const cell = (page: Page, row: number, col: number) => page.locator(`[data-testid="tracker-grid"] tbody tr[data-r="${row}"] td[data-c="${col}"]`);
const rowOf = (page: Page, name: string) => page.locator(`[data-testid="item-row"][data-item-name="${name}"]`).first();
async function saved(page: Page) {
  await expect(page.getByText(/Unsaved changes|Saving…/)).toHaveCount(0, { timeout: 90_000 });
}
const pause = (min: number, max: number) => new Promise((r) => setTimeout(r, min + Math.random() * (max - min)));

test("sixteen people working for minutes: sheet and board, every last edit kept, every screen agreeing", async ({ browser }) => {
  test.setTimeout(45 * 60_000);
  const db = service();
  const workspace = (await db.from("workspaces").select("id").eq("slug", "rmit").single()).data!;
  const board = (await db.from("boards").select("id, slug, team_id").eq("workspace_id", workspace.id).eq("slug", "dooh-production").single()).data!;
  const group = (await db.from("board_groups").select("id, name").eq("board_id", board.id).order("position").limit(1).single()).data!;
  const status = (await db.from("board_columns").select("id, settings").eq("board_id", board.id).eq("type", "STATUS").order("position").limit(1).single()).data!;
  const labels = (status.settings as { labels: Array<{ id: string; name: string }> }).labels;
  const profiles = (await db.from("profiles").select("id, email").in("email", ALL.map((n) => `${n}@rmit.local`))).data!;
  expect(profiles.length).toBe(ALL.length);
  const admin = profiles.find((p) => p.email === "admin@rmit.local")!.id as string;

  // Everyone an editor of the board for the run.
  const seatRows = (await db.from("board_members").select("id, user_id, role").eq("board_id", board.id)).data! as Array<{ id: string; user_id: string; role: string }>;
  const added = profiles.filter((p) => !seatRows.some((s) => s.user_id === p.id)).map((p) => ({ board_id: board.id, user_id: p.id, role: "EDITOR" }));
  const addedSeats = added.length ? ((await db.from("board_members").insert(added).select("id")).data ?? []).map((s) => s.id as string) : [];
  const viewers = seatRows.filter((s) => s.role === "VIEWER" && profiles.some((p) => p.id === s.user_id));
  if (viewers.length) await db.from("board_members").update({ role: "EDITOR" }).in("id", viewers.map((v) => v.id));

  // A task holding the sheet's assets, and one task each for the board people, with four asset lines each.
  const kit = (await db.from("items").insert({ board_id: board.id, group_id: group.id, name: `${TAG} kit`, position: -2, created_by: admin }).select("id").single()).data!;
  const own = (await db.from("items").insert(BOARD_PEOPLE.map((n, i) => ({ board_id: board.id, group_id: group.id, name: `${TAG} ${n}`, position: -1 - i / 100, created_by: admin }))).select("id, name")).data!;
  const idOf = Object.fromEntries(own.map((t) => [t.name as string, t.id as string]));
  const lineRows = BOARD_PEOPLE.flatMap((n) => Array.from({ length: 4 }, (_, k) => ({ item_id: idOf[`${TAG} ${n}`]!, board_id: board.id, name: `${TAG} ${n} line ${k}`, quantity: 1, position: k, created_by: admin })));
  await db.from("item_assets").insert(lineRows);

  const columns = [
    { id: "c-name", name: "Asset", type: "text", width: 170 },
    { id: "c-qty", name: "Qty", type: "number", width: 90 },
    { id: "c-note", name: "Notes", type: "text", width: 220 },
  ];
  const sheetRows = SHEET_PEOPLE.flatMap((n, p) => Array.from({ length: ROWS_EACH }, (_, k) => ({ id: `r${p * ROWS_EACH + k}`, kind: "data", cells: { "c-name": `${TAG} ${n} ${k}` } })));
  const mapping = { name: "c-name", type: { columnId: null, value: null }, quantity: { columnId: "c-qty", value: null }, pic: { columnId: null, value: null }, due: { columnId: null, value: null }, done: { columnId: null, values: [] }, spec: ["c-note"], links: [] };
  const tracker = (await db.from("trackers").insert({ workspace_id: workspace.id, team_id: board.team_id, name: `${TAG} tracker`, created_by: admin }).select("id").single()).data!;
  const sheet = (await db.from("tracker_sheets").insert({ tracker_id: tracker.id, name: "Deliverables", position: 0, columns, rows: sheetRows, frozen_columns: 0, item_id: kit.id, asset_mapping: mapping }).select("id").single()).data!;
  const readSheet = async () => (await db.from("tracker_sheets").select("rows").eq("id", sheet.id).single()).data!.rows as Array<{ id: string; cells: Record<string, unknown> }>;

  // What each person last did, to hold the database and the screens to.
  const lastQty: Record<string, number> = {};
  const lastNote: Record<string, string> = {};
  const lastStatus: Record<string, string> = {};
  const posted: Record<string, number> = {};
  const lineDone: Record<string, boolean> = {};
  let sheetEdits = 0;
  let boardEdits = 0;

  const sheetPages: Page[] = [];
  const boardPages: Page[] = [];
  try {
    const pages = await Promise.all(ALL.map((n) => signedIn(browser, n)));
    sheetPages.push(...pages.slice(0, SHEET_PEOPLE.length));
    boardPages.push(...pages.slice(SHEET_PEOPLE.length));
    await Promise.all(sheetPages.map((page) => timed("open the sheet", async () => {
      await page.goto(`/workspace/rmit/spreadsheets/${tracker.id}?sheet=${sheet.id}`);
      await expect(cell(page, sheetRows.length - 1, 0)).toContainText(TAG, { timeout: 90_000 });
      await expect(page.getByRole("button", { name: "Insert row" })).toBeVisible({ timeout: 90_000 });
    })));
    await Promise.all(boardPages.map((page, i) => timed("open the board", async () => {
      await page.goto(`/workspace/rmit/boards/${board.slug}`);
      await expect(rowOf(page, `${TAG} ${BOARD_PEOPLE[i]}`)).toBeVisible({ timeout: 90_000 });
    })));

    const until = Date.now() + DURATION_MS;
    const sheetWorker = async (page: Page, p: number) => {
      while (Date.now() < until) {
        const k = Math.floor(Math.random() * ROWS_EACH);
        const r = p * ROWS_EACH + k;
        const noteTurn = Math.random() < 0.35;
        const value = noteTurn ? `${SHEET_PEOPLE[p]} note ${Math.floor(Math.random() * 1000)}` : String(1 + Math.floor(Math.random() * 99));
        await timed(noteTurn ? "sheet: type a note" : "sheet: type a quantity", async () => {
          await cell(page, r, noteTurn ? 2 : 1).click();
          await page.keyboard.type(value);
          await page.keyboard.press("Enter");
        });
        if (noteTurn) lastNote[`r${r}`] = value;
        else lastQty[`r${r}`] = Number(value);
        sheetEdits++;
        await pause(1500, 5000);
      }
      await timed("sheet: last save", () => saved(page));
    };
    const boardWorker = async (page: Page, b: number) => {
      const name = `${TAG} ${BOARD_PEOPLE[b]}`;
      while (Date.now() < until) {
        const roll = Math.random();
        if (roll < 0.45) {
          const label = labels[Math.floor(Math.random() * labels.length)]!;
          await timed("board: set a status", async () => {
            await rowOf(page, name).locator('button[data-testid="status-cell"]').click();
            await page.getByRole("option", { name: label.name, exact: true }).click();
            await expect(rowOf(page, name).getByTestId("status-cell")).toHaveAttribute("aria-label", new RegExp(`: ${label.name} for `), { timeout: 30_000 });
          });
          lastStatus[name] = label.id;
        } else {
          await timed("board: open the task", async () => {
            await rowOf(page, name).hover();
            await rowOf(page, name).getByRole("button", { name: `Open ${name}` }).click();
            await expect(page.getByTestId("item-panel")).toBeVisible({ timeout: 30_000 });
          });
          const panel = page.getByTestId("item-panel");
          if (roll < 0.75) {
            const body = `${TAG} ${BOARD_PEOPLE[b]} says ${Math.floor(Math.random() * 1e6)}`;
            await timed("board: post an update", async () => {
              await panel.getByRole("tab", { name: /Updates/ }).click();
              await panel.getByTestId("comment-composer").click();
              await page.keyboard.type(body);
              await panel.getByTestId("comment-submit").click();
              await expect(panel.getByText(body)).toBeVisible({ timeout: 30_000 });
            });
            posted[name] = (posted[name] ?? 0) + 1;
          } else {
            const k = Math.floor(Math.random() * 4);
            const line = `${name} line ${k}`;
            const done = !lineDone[line];
            await timed("board: tick an asset", async () => {
              await panel.getByTestId("tab-assets").click();
              await panel.getByRole("checkbox", { name: done ? `Mark ${line} as done` : `Mark ${line} as not done` }).click();
              await expect(panel.getByRole("checkbox", { name: done ? `Mark ${line} as not done` : `Mark ${line} as done` })).toBeVisible({ timeout: 30_000 });
            });
            lineDone[line] = done;
          }
          await page.getByTestId("close-panel").click();
        }
        boardEdits++;
        await pause(1500, 5000);
      }
    };
    await Promise.all([...sheetPages.map(sheetWorker), ...boardPages.map(boardWorker)]);

    // The database holds the last of everything.
    await timed("settle: sheet in the database", () =>
      expect
        .poll(async () => {
          const now = await readSheet();
          const wrong = Object.entries(lastQty).filter(([id, v]) => now.find((r) => r.id === id)?.cells["c-qty"] !== v).length + Object.entries(lastNote).filter(([id, v]) => now.find((r) => r.id === id)?.cells["c-note"] !== v).length;
          return wrong;
        }, CONVERGE)
        .toBe(0),
    );
    await timed("settle: assets match the sheet", () =>
      expect
        .poll(async () => {
          const lines = (await db.from("item_assets").select("tracker_row_id, quantity, notes").eq("item_id", kit.id)).data ?? [];
          return Object.entries(lastQty).filter(([id, v]) => lines.find((l) => l.tracker_row_id === id)?.quantity !== v).length;
        }, CONVERGE)
        .toBe(0),
    );
    for (const [name, labelId] of Object.entries(lastStatus)) {
      await expect.poll(async () => (((await db.from("item_column_values").select("value_json").eq("item_id", idOf[name]!).eq("column_id", status.id).maybeSingle()).data?.value_json ?? {}) as { labelId?: string }).labelId, CONVERGE).toBe(labelId);
    }
    for (const [name, count] of Object.entries(posted)) {
      expect(((await db.from("comments").select("id").eq("item_id", idOf[name]!).like("body", `${TAG}%`)).data ?? []).length, `updates on ${name}`).toBe(count);
    }
    for (const [line, done] of Object.entries(lineDone)) {
      const row = (await db.from("item_assets").select("completed_at").eq("name", line).single()).data!;
      expect(!!row.completed_at, line).toBe(done);
    }

    // Every screen agrees, without a reload.
    await Promise.all(sheetPages.map((page) => timed("settle: every sheet screen agrees", async () => {
      for (const [id, v] of Object.entries(lastQty)) await expect(cell(page, Number(id.slice(1)), 1)).toHaveText(String(v), CONVERGE);
      for (const [id, v] of Object.entries(lastNote)) await expect(cell(page, Number(id.slice(1)), 2)).toHaveText(v, CONVERGE);
    })));
    await Promise.all(boardPages.map((page) => timed("settle: every board screen agrees", async () => {
      for (const [name, labelId] of Object.entries(lastStatus)) {
        const label = labels.find((l) => l.id === labelId)!.name;
        await expect(rowOf(page, name).getByTestId("status-cell")).toHaveAttribute("aria-label", new RegExp(`: ${label} for `), CONVERGE);
      }
    })));

    // Finally all sixteen type into the same cell at once: one value wins, and every sheet screen shows it.
    await Promise.all(boardPages.map((page) => page.goto(`/workspace/rmit/spreadsheets/${tracker.id}?sheet=${sheet.id}`)));
    await Promise.all(boardPages.map((page) => expect(page.getByRole("button", { name: "Insert row" })).toBeVisible({ timeout: 90_000 })));
    const everyone = [...sheetPages, ...boardPages];
    await Promise.all(everyone.map((page, i) => timed("same cell, all at once", async () => {
      await cell(page, 0, 2).click();
      await page.keyboard.type(`same cell ${ALL[i]}`);
      await page.keyboard.press("Enter");
      await saved(page);
    })));
    let winner = "";
    await timed("same cell: settles", () =>
      expect
        .poll(async () => {
          winner = String((await readSheet()).find((r) => r.id === "r0")!.cells["c-note"] ?? "");
          const shown = new Set(await Promise.all(everyone.map((page) => cell(page, 0, 2).innerText())));
          return shown.size === 1 && shown.has(winner) && winner.startsWith("same cell ");
        }, CONVERGE)
        .toBe(true),
    );
    console.log(`same cell: "${winner}" won`);

    console.log(`SOAK: ${sheetEdits} sheet edits and ${boardEdits} board actions in ${Math.round(DURATION_MS / 1000)}s by ${ALL.length} people`);
    const cannotSave = await Promise.all(everyone.map((page) => page.getByText("Could not save").count()));
    expect(cannotSave.reduce((a, b) => a + b, 0), "no screen says Could not save").toBe(0);
    expect(problems.filter((p) => p.includes("page error")), problems.join("\n")).toEqual([]);
  } finally {
    console.log(`\nSOAK TIMINGS\n${summary()}\n`);
    if (problems.length) console.log(`CONSOLE (${problems.length}):\n${[...new Set(problems)].slice(0, 30).join("\n")}`);
    await Promise.all([...sheetPages, ...boardPages].map((page) => page.context().close().catch(() => undefined)));
    await db.from("tracker_sheets").delete().eq("id", sheet.id);
    await db.from("trackers").delete().eq("id", tracker.id);
    await db.from("items").delete().like("name", `${TAG}%`);
    if (addedSeats.length) await db.from("board_members").delete().in("id", addedSeats);
    if (viewers.length) await db.from("board_members").update({ role: "VIEWER" }).in("id", viewers.map((v) => v.id));
  }
});
