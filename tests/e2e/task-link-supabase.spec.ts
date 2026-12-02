import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

/**
 * The receipt's task link on a real database (v0.169.0): given when the form
 * says so, the same for the life of the task, opened with no session through
 * the server's check, still open once allocated and archived, refused when
 * tampered with. Since v0.191.0 it opens the task's share, which the booking
 * made (on, for anyone) and the task's Share settings then decide, under the
 * real rules (0165, policies 0012/0033). Local stack only.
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
const service = (): SupabaseClient => createClient(URL_, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

test("the receipt's task link: same link for the task's life, archived included, and the task's share decides", async ({ page, request }) => {
  test.setTimeout(240_000);
  const db = service();
  const workspace = (await db.from("workspaces").select("id, booking_key, booking_form").eq("slug", "contents").single()).data!;
  const department = (await db.from("stakeholder_departments").select("name").eq("workspace_id", workspace.id).eq("status", "ACTIVE").limit(1).single()).data!.name as string;
  const form = await (await request.get(`/api/book/contents?key=${workspace.booking_key}`)).json();
  const setLink = async (on: boolean) => {
    const template = structuredClone(form.template);
    template.review.shareTaskLink = on;
    const r = await db.from("workspaces").update({ booking_form: template }).eq("id", workspace.id);
    if (r.error) throw new Error(r.error.message);
  };
  let itemId = "";
  try {
    await setLink(true);
    const booked = await request.post("/api/book/contents", {
      data: {
        key: workspace.booking_key,
        request: {
          requesterName: "Link Test", requesterEmail: `link.${RUN}@example.com`, department, title: `TASKLINK ${RUN}`, brief: "", assetTypes: [], assets: [],
          serviceTypeId: "svc-design", subServices: [], teamId: null, dueDate: "2026-12-01", priority: "High", referenceUrl: null,
          answers: { "design-what": { kind: "text", text: "x" }, "design-specs": { kind: "text", text: "x" }, "design-copy": { kind: "choice", values: ["Yes, final and approved"] } },
        },
      },
    });
    expect(booked.status(), await booked.text()).toBe(201);
    const receipt = await booked.json();
    itemId = receipt.itemId;
    expect(receipt.taskLink).toMatch(/^\/contents\/booking\/t\/[0-9a-f-]{36}\.[0-9a-f]{40}$/);
    const token = receipt.taskLink.split("/booking/t/")[1] as string;
    const open = () => request.get(`/api/booking-link/${token}`);

    // The booking shared the task: on, for anyone, made by the booking.
    const share = (await db.from("item_shares").select("id, token, enabled, access, expires_at, password_hash, from_booking, receipt_link").eq("item_id", itemId).single()).data!;
    expect(share).toMatchObject({ enabled: true, access: "PUBLIC", expires_at: null, password_hash: null, from_booking: true, receipt_link: true });

    // Opens with no session.
    const first = await open();
    expect(first.status(), await first.text()).toBe(200);
    expect((await first.json()).itemId).toBe(itemId);

    // Where else it opens: no board for nobody; the board for a member who can see it.
    const openings = (jwt?: string) => request.get(`/api/booking-link/${token}/openings`, jwt ? { headers: { Authorization: `Bearer ${jwt}` } } : {});
    expect((await (await openings()).json()).board).toBeNull();
    const signedIn = await createClient(URL_, env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } }).auth.signInWithPassword({ email: "admin@rmit.local", password: "admin123" });
    const jwt = signedIn.data.session!.access_token;
    expect((await (await openings(jwt)).json()).board).toBe(`/workspace/contents/boards/task-allocation?item=${itemId}`);
    expect((await request.get(`/api/booking-link/${itemId}.${"0".repeat(40)}/openings`)).status()).toBe(404);

    // Tampered: another signature, or this signature on another id.
    expect((await request.get(`/api/booking-link/${itemId}.${"0".repeat(40)}`)).status()).toBe(404);
    expect((await request.get(`/api/booking-link/${"11111111-1111-4111-8111-111111111111"}.${token.split(".")[1]}`)).status()).toBe(404);
    expect((await request.get("/api/booking-link/nonsense")).status()).toBe(404);

    // Its Share dialog asks the server for the same link (v0.189.1): for someone who can edit the task, and nobody else.
    const staffLink = (bearer?: string) => request.get(`/api/booking-link-for/${itemId}`, bearer ? { headers: { Authorization: `Bearer ${bearer}` } } : {});
    const forAdmin = await staffLink(jwt);
    expect(forAdmin.status(), await forAdmin.text()).toBe(200);
    expect((await forAdmin.json()).link).toBe(receipt.taskLink);
    expect((await staffLink()).status()).toBe(401);
    const member = await createClient(URL_, env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } }).auth.signInWithPassword({ email: "duc@rmit.local", password: "Password123!" });
    expect(member.error, member.error?.message).toBeNull();
    const forMember = await staffLink(member.data.session!.access_token);
    expect(forMember.status(), await forMember.text()).toBe(403);

    // The page itself, as the requester sees it.
    await page.goto(receipt.taskLink);
    await expect(page.getByTestId("task-link-page")).toContainText(`TASKLINK ${RUN}`, { timeout: 60_000 });

    // Allocated to a team's board, then archived: the same link still opens it.
    const target = (await db.from("boards").select("id").eq("workspace_id", workspace.id).is("system", null).is("archived_at", null).limit(1).single()).data!;
    const group = (await db.from("board_groups").select("id").eq("board_id", target.id).order("position").limit(1).single()).data!;
    // A task nobody booked has none.
    const plain = (await db.from("items").select("id").eq("board_id", target.id).is("booked_via", null).is("parent_item_id", null).is("archived_at", null).limit(1).maybeSingle()).data;
    if (plain) {
      const none = await request.get(`/api/booking-link-for/${plain.id}`, { headers: { Authorization: `Bearer ${jwt}` } });
      expect(none.status(), await none.text()).toBe(200);
      expect((await none.json()).link).toBeNull();
    }
    // Allocated the app's way, so the move is in its history; the link carries that move (v0.188.1).
    const allocated = await request.post("/api/allocate", { data: { itemId, boardId: target.id }, headers: { Authorization: `Bearer ${jwt}` } });
    expect(allocated.status(), await allocated.text()).toBe(200);
    void group;
    const moved = await open();
    expect(moved.status()).toBe(200);
    const history = (await moved.json()).activities as Array<{ eventType: string; metadata: { from?: string; to?: string } }>;
    expect(history.some((a) => a.eventType === "ITEM_MOVED" && !!a.metadata.from && !!a.metadata.to)).toBe(true);
    await db.from("items").update({ archived_at: new Date().toISOString() }).eq("id", itemId);
    const archived = await open();
    expect(archived.status(), await archived.text()).toBe(200);
    expect((await archived.json()).itemId).toBe(itemId);
    expect((await (await openings(jwt)).json()).board).toMatch(/\/archive\?item=[0-9a-f-]{36}$/);

    // The form stops giving links: this task keeps its own.
    await setLink(false);
    expect((await open()).status()).toBe(200);
    expect((await (await staffLink(jwt)).json()).link).toBe(receipt.taskLink);

    // The task's Share settings, changed by an admin under the real rules, decide.
    const admin = createClient(URL_, env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
    await admin.auth.signInWithPassword({ email: "admin@rmit.local", password: "admin123" });
    const setShare = async (patch: Record<string, unknown>) => {
      const r = await admin.from("item_shares").update(patch).eq("item_id", itemId).select("id");
      expect(r.error, r.error?.message).toBeNull();
      expect(r.data).toHaveLength(1);
    };
    // A member who cannot manage the board changes nothing, and nobody signed out reads a share.
    const memberClient = createClient(URL_, env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
    await memberClient.auth.signInWithPassword({ email: "duc@rmit.local", password: "Password123!" });
    expect((await memberClient.from("item_shares").update({ receipt_link: false }).eq("item_id", itemId).select("id")).data ?? []).toHaveLength(0);
    expect((await createClient(URL_, env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } }).from("item_shares").select("token").eq("item_id", itemId)).data ?? []).toHaveLength(0);

    await setShare({ enabled: false });
    const off = await open();
    expect(off.status()).toBe(404);
    expect((await off.json()).reason).toBe("off");
    await setShare({ enabled: true, expires_at: "2020-01-01" });
    expect((await (await open()).json()).reason).toBe("expired");
    await setShare({ expires_at: null, access: "PRIVATE" });
    expect(await (await open()).json()).toEqual({ handover: `/share/item/${share.token}` });
    // The page hands over to the share's own page, which asks for a sign-in.
    await page.goto(receipt.taskLink);
    await expect(page).toHaveURL(new RegExp(`/share/item/${share.token}$`), { timeout: 60_000 });
    await setShare({ access: "PUBLIC", password_hash: "c2FsdA==:aGFzaA==" });
    expect(await (await open()).json()).toEqual({ handover: `/share/item/${share.token}` });
    await setShare({ password_hash: null });
    expect((await open()).status()).toBe(200);

    // New link: the receipt address is retired, and says so.
    await setShare({ token: `replaced${RUN}token00`, receipt_link: false });
    const replaced = await open();
    expect(replaced.status()).toBe(404);
    expect((await replaced.json()).error).toMatch(/replaced/);
    expect((await (await staffLink(jwt)).json()).link).toBeNull();
    await page.goto(receipt.taskLink);
    await expect(page.getByTestId("task-link-closed")).toHaveAttribute("data-reason", "replaced", { timeout: 60_000 });
  } finally {
    await db.from("workspaces").update({ booking_form: workspace.booking_form }).eq("id", workspace.id);
    if (itemId) await db.from("items").delete().eq("id", itemId);
  }
});
