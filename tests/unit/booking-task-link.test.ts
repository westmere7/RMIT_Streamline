import { beforeEach, describe, expect, it } from "vitest";
import { fixtureBookingFormTemplate } from "./helpers/booking-fixture";
import { createLocalRepositories } from "@/data/local";
import { SEED_USER_IDS, SEED_WORKSPACE_ID } from "@/data/seed/seed-data";
import type { BookingFormTemplate, BookingRequest, PublicItemPayload } from "@/domain";
import { parseTaskLinkToken } from "@/domain";
import { createServices, type TaskLinkAnswer } from "@/services";

/** The task a link opened; fails the test on a handover. */
function task(answer: TaskLinkAnswer): PublicItemPayload {
  if ("handover" in answer) throw new Error(`Handed over to ${answer.handover}`);
  return answer;
}

/**
 * The receipt's link to its task (v0.169.0): given only while the form says so,
 * the same whenever it is worked out, opening the task wherever it has got to,
 * archived included. Since v0.191.0 it opens the task's share, which the
 * booking made (on, for anyone) and the task's Share settings then decide.
 */

const owner = SEED_USER_IDS.danh;

const request = (overrides: Partial<BookingRequest> = {}): BookingRequest => ({
  requesterName: "Priya Nair",
  requesterEmail: "priya.tasklink@rmit.edu.au",
  department: "Comm.",
  title: "Open Day posters",
  brief: "",
  assetTypes: [],
  assets: [],
  serviceTypeId: "svc-design",
  subServices: ["Print"],
  teamId: null,
  dueDate: "2026-12-01",
  priority: "High",
  referenceUrl: null,
  answers: {
    "design-what": { kind: "text", text: "Six A1 posters." },
    "design-specs": { kind: "text", text: "A1 portrait." },
    "design-copy": { kind: "choice", values: ["Yes, final and approved"] },
  },
  ...overrides,
});

describe("the receipt's task link", { timeout: 30_000 }, () => {
  let services: ReturnType<typeof createServices>;
  const key = async () => (await services.repos.workspaces.getById(SEED_WORKSPACE_ID))!.bookingKey!;
  const publish = async (edit: (t: BookingFormTemplate) => void = () => {}) => {
    const template = fixtureBookingFormTemplate();
    edit(template);
    await services.booking.publishForm(SEED_WORKSPACE_ID, template, "Task link test", { publishedBy: owner });
  };
  const book = async (overrides: Partial<BookingRequest> = {}) => services.booking.submit({ workspaceSlug: "rmit", key: await key(), request: request(overrides) });
  const tokenOf = (link: string) => link.split("/booking/t/")[1]!;

  beforeEach(async () => {
    services = createServices(createLocalRepositories({ databaseName: `tasklink-${Date.now()}-${Math.random()}` }));
    await services.workspace.ensureSystemEntities(SEED_WORKSPACE_ID, owner);
  });

  it("is not on the receipt unless the form gives it", async () => {
    await publish();
    expect((await book()).taskLink ?? null).toBeNull();
  });

  it("is on the receipt when the form gives it, and is the same every time it is worked out", async () => {
    await publish((t) => (t.review.shareTaskLink = true));
    const receipt = await book();
    expect(receipt.taskLink).toMatch(/^\/rmit\/booking\/t\/[0-9a-f-]{36}\.[0-9a-f]{40}$/);
    expect(parseTaskLinkToken(tokenOf(receipt.taskLink!))?.itemId).toBe(receipt.itemId);
    expect(await services.taskLinks.linkFor(receipt.itemId, "rmit")).toBe(receipt.taskLink);
    expect(await services.booking.taskLinkFor(SEED_WORKSPACE_ID, receipt.itemId)).toBe(receipt.taskLink);
    // Another task, another link.
    expect((await book({ title: "Another" })).taskLink).not.toBe(receipt.taskLink);
  });

  it("opens the task, read-only, wherever it is: on a team's board, and archived", async () => {
    await publish((t) => (t.review.shareTaskLink = true));
    const receipt = await book();
    const token = tokenOf(receipt.taskLink!);
    const opened = task(await services.taskLinks.open(token));
    expect(opened.itemId).toBe(receipt.itemId);
    expect(opened.items.map((i) => i.name)).toContain("Open Day posters");
    // Allocated to a team's board: the same link still opens it.
    const target = (await services.repos.boards.listByWorkspace(SEED_WORKSPACE_ID)).find((b) => !b.system && !b.archivedAt)!;
    await services.booking.allocate(receipt.itemId, target.id, owner);
    expect(task(await services.taskLinks.open(token)).board.id).toBe(target.id);
    expect(await services.taskLinks.linkFor(receipt.itemId, "rmit")).toBe(receipt.taskLink);
    // Archived: still opens, still the same link.
    await services.repos.items.update(receipt.itemId, { archivedAt: new Date().toISOString() });
    const archived = task(await services.taskLinks.open(token));
    expect(archived.itemId).toBe(receipt.itemId);
    // The task itself is in what is handed over, not only its id.
    expect(archived.items.find((i) => i.id === receipt.itemId)?.archivedAt).toBeTruthy();
  });

  it("refuses a link that was not made for that task", async () => {
    await publish((t) => (t.review.shareTaskLink = true));
    const first = await book();
    const second = await book({ title: "Second" });
    const [, signature] = tokenOf(first.taskLink!).split(".");
    // First task's signature on the second task's id.
    await expect(services.taskLinks.open(`${second.itemId}.${signature}`)).rejects.toThrow(/does not open/);
    await expect(services.taskLinks.open(`${first.itemId}.${"0".repeat(40)}`)).rejects.toThrow(/does not open/);
    await expect(services.taskLinks.open("not-a-link")).rejects.toThrow(/does not open/);
  });

  it("shares the task when booked: on, for anyone, made by the booking", async () => {
    await publish((t) => (t.review.shareTaskLink = true));
    const receipt = await book();
    const share = (await services.itemShares.get(receipt.itemId))!;
    expect(share).toMatchObject({ enabled: true, access: "PUBLIC", expiresAt: null, passwordHash: null, fromBooking: true, receiptLink: true });
    // A form that gives no link shares nothing.
    await publish();
    const plain = await book({ title: "No link" });
    expect(await services.itemShares.get(plain.itemId)).toBeNull();
  });

  it("follows the task's Share settings, not the form's switch", async () => {
    await publish((t) => (t.review.shareTaskLink = true));
    const receipt = await book();
    const token = tokenOf(receipt.taskLink!);
    // The form stops giving links: tasks already booked keep theirs.
    await publish((t) => (t.review.shareTaskLink = false));
    expect(task(await services.taskLinks.open(token)).itemId).toBe(receipt.itemId);
    expect(await services.booking.taskLinkFor(SEED_WORKSPACE_ID, receipt.itemId)).toBe(receipt.taskLink);

    // Switched off in the dialog: closed, and on again: open.
    await services.itemShares.save(receipt.itemId, owner, { enabled: false });
    await expect(services.taskLinks.open(token)).rejects.toThrow(/switched off/);
    await services.itemShares.save(receipt.itemId, owner, { enabled: true });
    expect(task(await services.taskLinks.open(token)).itemId).toBe(receipt.itemId);

    // An end date that has passed.
    await services.itemShares.save(receipt.itemId, owner, { expiresAt: "2020-01-01" });
    await expect(services.taskLinks.open(token)).rejects.toThrow(/expired/);
    await services.itemShares.save(receipt.itemId, owner, { expiresAt: null });

    // Workspace only, or a password: handed to the share's own page, which asks.
    const share = (await services.itemShares.get(receipt.itemId))!;
    await services.itemShares.save(receipt.itemId, owner, { access: "PRIVATE" });
    expect(await services.taskLinks.open(token)).toEqual({ handover: `/share/item/${share.token}` });
    await services.itemShares.save(receipt.itemId, owner, { access: "PUBLIC", password: "letmein" });
    expect(await services.taskLinks.open(token)).toEqual({ handover: `/share/item/${share.token}` });
    await expect(services.taskLinks.openings(token)).rejects.toThrow();
    await services.itemShares.save(receipt.itemId, owner, { password: null });
    expect(task(await services.taskLinks.open(token)).itemId).toBe(receipt.itemId);
  });

  it("Stop sharing switches it off and keeps the receipt link for later; New link retires it", async () => {
    await publish((t) => (t.review.shareTaskLink = true));
    const receipt = await book();
    const token = tokenOf(receipt.taskLink!);
    const stopped = await services.itemShares.remove(receipt.itemId);
    expect(stopped).toMatchObject({ enabled: false, receiptLink: true });
    await expect(services.taskLinks.open(token)).rejects.toThrow(/switched off/);
    await services.itemShares.save(receipt.itemId, owner, { enabled: true });
    expect(task(await services.taskLinks.open(token)).itemId).toBe(receipt.itemId);

    const before = (await services.itemShares.get(receipt.itemId))!.token;
    const fresh = await services.itemShares.regenerate(receipt.itemId, owner);
    expect(fresh.token).not.toBe(before);
    expect(fresh.receiptLink).toBe(false);
    await expect(services.taskLinks.open(token)).rejects.toThrow(/replaced/);
    // Nowhere offers the receipt address any more; the share's own link still works.
    expect(await services.booking.taskLinkFor(SEED_WORKSPACE_ID, receipt.itemId)).toBeNull();
    expect((await services.itemShares.load(fresh.token, null)).itemId).toBe(receipt.itemId);
    // A share without a receipt address is forgotten on Stop, as before.
    expect(await services.itemShares.remove(receipt.itemId)).toBeNull();
    expect(await services.itemShares.get(receipt.itemId)).toBeNull();
    await expect(services.taskLinks.open(token)).rejects.toThrow(/switched off/);
  });

  it("a task shared before its booking link keeps its settings", async () => {
    await publish((t) => (t.review.shareTaskLink = true));
    const receipt = await book();
    await services.itemShares.save(receipt.itemId, owner, { access: "PRIVATE" });
    const again = await services.itemShares.shareForBooking(receipt.itemId, owner);
    expect(again).toMatchObject({ access: "PRIVATE", receiptLink: true });
  });

  it("switching off the links already given only touches tasks the receipt still opens", async () => {
    await publish((t) => (t.review.shareTaskLink = true));
    const a = await book({ title: "Task A" });
    const b = await book({ title: "Task B" });
    const c = await book({ title: "Task C" });
    await services.itemShares.regenerate(c.itemId, owner);
    expect(await services.itemShares.switchOffReceiptLinks([a.itemId, b.itemId, c.itemId])).toBe(2);
    await expect(services.taskLinks.open(tokenOf(a.taskLink!))).rejects.toThrow(/switched off/);
    expect((await services.itemShares.get(c.itemId))?.enabled).toBe(true);
  });

  it("a task deleted for good has nothing to open", async () => {
    await publish((t) => (t.review.shareTaskLink = true));
    const receipt = await book();
    await services.repos.items.deleteMany([receipt.itemId]);
    await expect(services.taskLinks.open(tokenOf(receipt.taskLink!))).rejects.toThrow(/does not open/);
  });

  it("the receipt after a send-back gives the same link", async () => {
    await publish((t) => (t.review.shareTaskLink = true));
    const receipt = await book();
    const sent = await services.bookingSendBacks.send(receipt.itemId, "Which campus?", owner);
    const again = await services.bookingSendBacks.resubmit(sent.token, request({ dueDate: "2026-12-12" }), "");
    expect(again.taskLink).toBe(receipt.taskLink);
  });
});
