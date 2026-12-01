import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { hashPortalPassword } from "../../src/lib/auth/portal-password";

/**
 * One portal for guests and members (v0.190), on a real database: the server
 * lets the workspace's own people past the portal's password on their verified
 * session alone, never a Guest seat or someone with no session, and the page
 * gives each of them the right view. Only against the local stack: it sets a
 * password on the portal and puts it back.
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

async function jwtOf(email: string, password: string): Promise<string> {
  const client = createClient(URL_, env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session) throw new Error(`Could not sign in ${email}: ${error?.message}`);
  return data.session.access_token;
}

async function signInPage(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByTestId("login-password").fill(password);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/workspace\/[^/]+$/, { timeout: 120_000 });
}

test("members skip the portal's password on the server; guests, other seats and no session do not", async ({ page, request }) => {
  test.setTimeout(300_000);
  const db = service();
  const workspace = (await db.from("workspaces").select("id").eq("slug", "rmit").single()).data!;
  const portal = (await db.from("department_portals").select("id, token, enabled, password_hash, credential_version").eq("workspace_id", workspace.id).is("department_id", null).single()).data!;
  const hash = await hashPortalPassword("staff never type this");
  const board = (jwt: string | null, password: string | null = null) =>
    request.post(`/api/portal/${portal.token}/board`, { data: { range: "3m", password }, headers: jwt ? { Authorization: `Bearer ${jwt}` } : {} });

  try {
    await db.from("department_portals").update({ enabled: true, password_hash: hash }).eq("id", portal.id);
    const [owner, member, guestSeat] = await Promise.all([jwtOf("admin@rmit.local", "admin123"), jwtOf("duc@rmit.local", "Password123!"), jwtOf("jane@rmit.local", "Password123!")]);

    // Nobody signed in, and a Guest seat: the password, as before.
    expect((await board(null)).status()).toBe(401);
    expect((await board(guestSeat)).status()).toBe(401);
    expect((await board(`${member}x`)).status()).toBe(401);
    // The right password still opens it for anyone.
    expect((await board(null, "staff never type this")).status()).toBe(200);
    // Staff of this workspace: through on their session, owner and plain member alike.
    for (const jwt of [owner, member]) {
      const answer = await board(jwt);
      expect(answer.status(), await answer.text()).toBe(200);
      expect(Array.isArray((await answer.json()).items)).toBe(true);
    }
    // The same for a request's detail and journey (the panel the guest view opens).
    const anyItem = ((await (await board(member)).json()).items as Array<{ id: string }>)[0];
    if (anyItem) {
      expect((await request.post(`/api/portal/${portal.token}/tasks/${anyItem.id}`, { data: {}, headers: { Authorization: `Bearer ${member}` } })).status()).toBe(200);
      expect((await request.post(`/api/portal/${portal.token}/tasks/${anyItem.id}`, { data: {} })).status()).toBe(401);
    }
    // The gate still says a password is wanted: it answers the same for everyone.
    expect((await (await request.get(`/api/portal/${portal.token}`)).json()).needsPassword).toBe(true);
    // The removed staff write routes are gone.
    expect((await request.post(`/api/portal/${portal.token}/comments`, { data: {}, headers: { Authorization: `Bearer ${owner}` } })).status()).toBe(404);
    expect((await request.post(`/api/portal/${portal.token}/assets`, { data: {}, headers: { Authorization: `Bearer ${owner}` } })).status()).toBe(404);

    // The page: a member gets Requests with no password prompt; as a guest, the prompt.
    await signInPage(page, "duc@rmit.local", "Password123!");
    await page.goto("/rmit/portal");
    await expect(page.getByTestId("portal-member-bar")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("portal-board")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("portal-password")).toHaveCount(0);
    await page.goto("/rmit/portal?as=guest");
    await expect(page.getByTestId("portal-password")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("portal-member-bar")).toHaveCount(0);
  } finally {
    await db.from("department_portals").update({ enabled: portal.enabled, password_hash: portal.password_hash }).eq("id", portal.id);
  }
});

test("All work for admins and allocators; a plain member and a Guest seat never get it", async ({ page }) => {
  test.setTimeout(240_000);
  // An admin, from the old address: All work, with the switch.
  await signInPage(page, "emily@rmit.local", "Password123!");
  await page.goto("/workspace/rmit/internal-portal?group=team");
  await expect(page).toHaveURL(/\/rmit\/portal\?group=team&scope=all$/);
  await expect(page.getByTestId("internal-portal-board").getByTestId("item-row").first()).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId("portal-scope-switch")).toBeVisible();

  // A plain member asking for it: Requests, no switch.
  await page.context().clearCookies();
  await page.evaluate(() => window.localStorage.clear());
  await signInPage(page, "duc@rmit.local", "Password123!");
  await page.goto("/rmit/portal?scope=all");
  await expect(page.getByTestId("portal-member-bar")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("portal-scope-switch")).toHaveCount(0);
  await expect(page.getByTestId("internal-portal-board")).toHaveCount(0);

  // A Guest seat: the guests' portal, nothing else.
  await page.evaluate(() => window.localStorage.clear());
  await signInPage(page, "jane@rmit.local", "Password123!").catch(() => undefined);
  await page.goto("/rmit/portal?scope=all");
  await expect(page.getByTestId("portal-short-link-waiting")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("portal-member-bar")).toHaveCount(0);
  await expect(page.getByTestId("internal-portal-board")).toHaveCount(0);
});

test("All work lists what is still on Task Allocation, under each allocator's own access", async ({ page }) => {
  test.setTimeout(240_000);
  const db = service();
  const workspace = (await db.from("workspaces").select("id").eq("slug", "rmit").single()).data!;
  const queue = (await db.from("boards").select("id").eq("workspace_id", workspace.id).eq("system", "TASK_ALLOCATION").single()).data!;
  const waiting = (await db.from("items").select("id, name").eq("board_id", queue.id).is("parent_item_id", null).is("archived_at", null).limit(1)).data ?? [];
  test.skip(waiting.length === 0, "Nothing is waiting on Task Allocation on this stack");
  const name = waiting[0]!.name as string;

  // A plain member made an allocator for this run (an editor's seat on Task Allocation), and put back after.
  const allocator = (await db.from("profiles").select("id").eq("email", "amv.alloc@rmit.local").single()).data!;
  const seat = (await db.from("board_members").select("id").eq("board_id", queue.id).eq("user_id", allocator.id).maybeSingle()).data;
  if (!seat) await db.from("board_members").insert({ board_id: queue.id, user_id: allocator.id, role: "EDITOR" });
  try {
    for (const [email, password] of [["emily@rmit.local", "Password123!"], ["amv.alloc@rmit.local", "Password123!"]] as const) {
      await page.evaluate(() => window.localStorage.clear()).catch(() => undefined);
      await page.context().clearCookies();
      await signInPage(page, email, password);
      await page.goto("/rmit/portal?scope=all&range=all");
      const row = page.getByTestId("internal-portal-board").locator(`[data-testid="item-row"][data-item-name="${name.replace(/"/g, '\\"')}"]`).first();
      await expect(row, email).toBeVisible({ timeout: 90_000 });
      await expect(row.getByTestId("waiting-allocation-chip"), email).toBeVisible();
    }
  } finally {
    if (!seat) await db.from("board_members").delete().eq("board_id", queue.id).eq("user_id", allocator.id);
  }
});
