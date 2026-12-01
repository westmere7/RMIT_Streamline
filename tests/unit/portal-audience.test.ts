import { describe, expect, it } from "vitest";
import { createLocalRepositories } from "@/data/local";
import { SEED_WORKSPACE_ID } from "@/data/seed/seed-data";
import type { Workspace, WorkspaceMember } from "@/domain";
import { portalAudienceOf } from "@/features/portal/portal-audience";
import { portalScopeHref } from "@/features/portal/member-portal";
import { createServices } from "@/services";

/**
 * One portal for guests and signed-in people (v0.190): who gets which view,
 * and the password the workspace's own people skip.
 */
const workspace = { id: "ws-1", slug: "content-team", name: "Contents" } as Workspace;
const seat = (overrides: Partial<WorkspaceMember> = {}) => ({ workspaceId: "ws-1", role: "MEMBER" as const, status: "ACTIVE" as const, ...overrides });

describe("who is looking at the portal", () => {
  it("waits while the session or the seats are still being read", () => {
    expect(portalAudienceOf({ authStatus: "loading", asGuest: false, workspace: undefined, seats: undefined })).toBe("pending");
    expect(portalAudienceOf({ authStatus: "signed-in", asGuest: false, workspace: undefined, seats: [seat()] })).toBe("pending");
    expect(portalAudienceOf({ authStatus: "signed-in", asGuest: false, workspace, seats: undefined })).toBe("pending");
  });

  it("gives an active owner, admin or member the signed-in view", () => {
    for (const role of ["OWNER", "ADMIN", "MEMBER"] as const) {
      expect(portalAudienceOf({ authStatus: "signed-in", asGuest: false, workspace, seats: [seat({ role })] })).toBe("member");
    }
  });

  it("gives everyone else the guest view", () => {
    const signedIn = { authStatus: "signed-in" as const, asGuest: false, workspace };
    expect(portalAudienceOf({ authStatus: "signed-out", asGuest: false, workspace: undefined, seats: undefined })).toBe("guest");
    expect(portalAudienceOf({ ...signedIn, seats: [seat({ role: "GUEST" })] })).toBe("guest");
    expect(portalAudienceOf({ ...signedIn, seats: [seat({ status: "PENDING" as WorkspaceMember["status"] })] })).toBe("guest");
    expect(portalAudienceOf({ ...signedIn, seats: [seat({ status: "DEACTIVATED" as WorkspaceMember["status"] })] })).toBe("guest");
    // A seat in another workspace is no seat here.
    expect(portalAudienceOf({ ...signedIn, seats: [seat({ workspaceId: "ws-2", role: "ADMIN" })] })).toBe("guest");
    expect(portalAudienceOf({ ...signedIn, seats: [] })).toBe("guest");
    // A workspace that is not open to them, or a read that failed.
    expect(portalAudienceOf({ authStatus: "signed-in", asGuest: false, workspace: null, seats: [seat()] })).toBe("guest");
    expect(portalAudienceOf({ ...signedIn, seats: undefined, failed: true })).toBe("guest");
  });

  it("lets a member ask for the guest view, without waiting for anything", () => {
    expect(portalAudienceOf({ authStatus: "loading", asGuest: true, workspace: undefined, seats: undefined })).toBe("guest");
    expect(portalAudienceOf({ authStatus: "signed-in", asGuest: true, workspace, seats: [seat({ role: "ADMIN" })] })).toBe("guest");
  });
});

describe("switching between Requests and All work", () => {
  it("keeps who, which team, how far back and the view; drops the open task", () => {
    const current = new URLSearchParams("for=d1&team=t1&range=2026&view=kanban&group=status&task=abc&scope=all&as=guest");
    expect(portalScopeHref("content-team", "requests", current)).toBe("/content-team/portal?for=d1&team=t1&range=2026&view=kanban&group=status");
    expect(portalScopeHref("content-team", "all", current)).toBe("/content-team/portal?for=d1&team=t1&range=2026&view=kanban&group=status&scope=all");
    expect(portalScopeHref("content-team", "requests", new URLSearchParams())).toBe("/content-team/portal");
  });
});

describe("the portal password and the workspace's own people", () => {
  const setUp = async () => {
    const services = createServices(createLocalRepositories({ databaseName: `portal-audience-${Date.now()}-${Math.random()}` }));
    const portal = await services.portals.setEnabled(SEED_WORKSPACE_ID, true);
    const locked = await services.portals.setPassword(SEED_WORKSPACE_ID, "open sesame");
    return { services, token: portal.token, version: locked.credentialVersion };
  };

  it("still asks a guest, and a member of another workspace", async () => {
    const { services, token } = await setUp();
    await expect(services.portals.resolve({ token, password: null })).rejects.toMatchObject({ reason: "password" });
    await expect(services.portals.resolve({ token, password: null }, "board", async () => false)).rejects.toMatchObject({ reason: "password" });
  });

  it("lets staff of this workspace through, on the server's word for it", async () => {
    const { services, token } = await setUp();
    const asked: string[] = [];
    const resolved = await services.portals.resolve({ token, password: null }, "board", async (workspaceId) => {
      asked.push(workspaceId);
      return workspaceId === SEED_WORKSPACE_ID;
    });
    expect(resolved.workspaceId).toBe(SEED_WORKSPACE_ID);
    // Asked about the portal's own workspace, and only when the password was not given.
    expect(asked).toEqual([SEED_WORKSPACE_ID]);
    await services.portals.resolve({ token, password: "open sesame" }, "board", async () => {
      throw new Error("not asked when the password is right");
    });
  });

  it("takes the server's answer over a browser's claim, when there is one", async () => {
    const { services, token } = await setUp();
    const claim = { userId: "u", displayName: "Someone", isWorkspaceMember: true, isStaff: true };
    await expect(services.portals.resolve({ token, password: null, viewer: claim }, "board", async () => false)).rejects.toMatchObject({ reason: "password" });
    // The local provider has no server: its own viewer stands for the session.
    await expect(services.portals.resolve({ token, password: null, viewer: claim })).resolves.toBeTruthy();
    await expect(services.portals.resolve({ token, password: null, viewer: { ...claim, isStaff: false } })).rejects.toMatchObject({ reason: "password" });
  });

  it("does not waive anything else: a closed portal or an old link stays shut", async () => {
    const { services, token, version } = await setUp();
    const staff = async () => true;
    await expect(services.portals.resolve({ token, password: null, credentialVersion: version - 1 }, "board", staff)).rejects.toMatchObject({ reason: "revoked" });
    await services.portals.setEnabled(SEED_WORKSPACE_ID, false);
    await expect(services.portals.resolve({ token, password: null }, "board", staff)).rejects.toMatchObject({ reason: "off" });
  });
});
