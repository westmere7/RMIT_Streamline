import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

/**
 * An avatar upload on a real database and storage (v0.193.3): it goes up as
 * WebP; when that request never gets an answer (Firefox's "NetworkError when
 * attempting to fetch resource" on some images), it goes again as a JPEG and
 * the profile points at that. Only against the local stack: it writes.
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

// A flat purple shape on transparency, like the one that failed in Firefox (24x24 PNG).
const SHAPE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAYAAADgdz34AAAAeElEQVR4nGNgGOqAkVQNNTH//6OLtSxhZKTYghosBhNjERO1DMeljolahuNSz4JLglqAiRaG1iA5liYWIAOaWVAD9cXQ9QEMjFowjIOoBVrwDU0ftCAV2wTrgxoyCkFkCwj6oAVPbUWMeqKCqIVIS7Cpo3mdTHMAAJQlKv+b+N+QAAAAAElFTkSuQmCC",
  "base64",
);

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByTestId("login-password").fill(password);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/workspace\/[^/]+$/, { timeout: 120_000 });
}

async function uploadAvatar(page: Page) {
  await page.getByTestId("user-menu").click();
  await page.getByTestId("menu-profile-header").click();
  await page.getByTestId("profile-edit").click();
  await page.getByTestId("avatar-input").setInputFiles({ name: "shape.png", mimeType: "image/png", buffer: SHAPE });
  await page.getByTestId("avatar-crop-confirm").click();
}

test("an avatar goes up as WebP, and as a JPEG when the WebP request never gets an answer", async ({ page }) => {
  test.setTimeout(240_000);
  const db = createClient(URL_, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const person = (await db.from("profiles").select("id, avatar_url").eq("email", "hil@rmit.local").single()).data!;
  try {
    await signIn(page, "hil@rmit.local", "Password123!");

    // Straight through: WebP.
    await uploadAvatar(page);
    await expect(page.getByText("Avatar updated")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/Stored as WebP/)).toBeVisible();
    await expect.poll(async () => (await db.from("profiles").select("avatar_url").eq("id", person.id).single()).data!.avatar_url as string, { timeout: 20_000 }).toMatch(/\/avatar\.webp\?v=/);
    await page.keyboard.press("Escape");

    // The WebP request drops with no answer, as Firefox's did: the JPEG goes instead.
    const tried: string[] = [];
    await page.route(/\/storage\/v1\/object\/avatars\//, async (route) => {
      tried.push(route.request().url());
      if (/avatar\.webp/.test(route.request().url()) && route.request().method() === "POST") return route.abort("failed");
      return route.continue();
    });
    await page.reload();
    await uploadAvatar(page);
    await expect(page.getByText(/Stored as JPEG/)).toBeVisible({ timeout: 30_000 });
    expect(tried.some((u) => /avatar\.webp/.test(u))).toBe(true);
    expect(tried.some((u) => /avatar\.jpg/.test(u))).toBe(true);
    await expect.poll(async () => (await db.from("profiles").select("avatar_url").eq("id", person.id).single()).data!.avatar_url as string, { timeout: 20_000 }).toMatch(/\/avatar\.jpg\?v=/);
    await page.keyboard.press("Escape");

    // Neither gets through: one plain message, not the browser's own.
    await page.unroute(/\/storage\/v1\/object\/avatars\//);
    await page.route(/\/storage\/v1\/object\/avatars\//, (route) => (route.request().method() === "POST" ? route.abort("failed") : route.continue()));
    await page.reload();
    await uploadAvatar(page);
    await expect(page.getByText("Could not update the avatar")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("The upload couldn't reach the server. Check your connection and try again.")).toBeVisible();
  } finally {
    await db.from("profiles").update({ avatar_url: person.avatar_url }).eq("id", person.id);
  }
});
