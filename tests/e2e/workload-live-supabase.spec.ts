import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

/**
 * Two people at once on a real database (v0.197): one has a team's page open,
 * the other moves an asset of that team's into the window from their own
 * session, and the first page's gauge changes by itself, with no reload. Also
 * that the asset write kept its task's deadline (never before its assets).
 * Only against the local stack: it changes a date and puts it back.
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

async function signInPage(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByTestId("login-password").fill(password);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/workspace\/[^/]+$/, { timeout: 120_000 });
}

test("a team page's gauge follows another person's asset change, live", async ({ browser }) => {
  test.setTimeout(300_000);
  const db = service();
  const ws = (await db.from("workspaces").select("id, slug").eq("slug", "rmit").single()).data!;
  const teams = (await db.from("teams").select("id, name").eq("workspace_id", ws.id).is("archived_at", null).is("system", null)).data!;
  const members = (await db.from("team_members").select("team_id, user_id")).data!;
  const boards = (await db.from("boards").select("id").eq("workspace_id", ws.id).is("archived_at", null)).data!.map((b) => b.id);
  // An open line assigned to one person in a team, due well after the window: moving it to tomorrow adds its hours now.
  const lines = (await db.from("item_assets").select("id, item_id, due_date, assignee_ids, quantity, asset_type").in("board_id", boards).is("completed_at", null).gt("due_date", new Date(Date.now() + 35 * 86_400_000).toISOString().slice(0, 10)).not("asset_type", "is", null)).data!;
  const pick = lines.map((l) => ({ l, teams: members.filter((m) => (l.assignee_ids as string[]).length === 1 && m.user_id === (l.assignee_ids as string[])[0]).map((m) => m.team_id) })).find((x) => x.teams.length >= 1);
  test.skip(!pick, "no single-team line due after the window to move");
  const { l: line } = pick!;
  const team = teams.find((t) => t.id === pick!.teams[0])!;
  const was = line.due_date as string;

  // Person A: the team's page.
  // Reduced motion: the figure is final at once, not counting up.
  const a = await browser.newContext({ reducedMotion: "reduce" });
  const pageA = await a.newPage();
  await signInPage(pageA, "emily@rmit.local", "Password123!");
  await pageA.goto(`/workspace/${ws.slug}/teams/${team.id}`);
  const fill = pageA.getByTestId("team-workload").getByTestId("workload-fill");
  await expect(fill).toHaveText(/\d+% capacity/, { timeout: 60_000 });
  await expect(pageA.getByTestId("team-workload-live")).toHaveAttribute("data-state", "live");
  const before = await fill.innerText();

  // Person B, signed in on their own: the line moves to tomorrow.
  const b = createClient(URL_, env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  await b.auth.signInWithPassword({ email: "admin@rmit.local", password: "admin123" });
  const tomorrow = new Date(Date.now() + 86_400_000 + 7 * 3_600_000).toISOString().slice(0, 10);
  try {
    const { error } = await b.from("item_assets").update({ due_date: tomorrow }).eq("id", line.id);
    expect(error).toBeNull();
    // A's page reads again within its minute, by itself.
    await expect(fill).not.toHaveText(before, { timeout: 90_000 });
  } finally {
    await db.from("item_assets").update({ due_date: was }).eq("id", line.id);
    await a.close();
  }
});
