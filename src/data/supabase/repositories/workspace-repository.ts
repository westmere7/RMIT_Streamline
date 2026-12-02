import type { Workspace, WorkspaceMember } from "@/domain";
import type { AccessAnswer, AccessKind, WorkspaceRepository } from "@/data/repositories";
import { callApi } from "../api-call";
import { assertOk, db, unwrap, unwrapList, unwrapMaybe } from "../client";
import { pruneUndefined, toWorkspace, toWorkspaceMember, WORKSPACE_COLUMNS, type WorkspaceMemberRow, type WorkspaceRow } from "../rows";

const WORKSPACE = WORKSPACE_COLUMNS;
const MEMBER = "id, workspace_id, user_id, role, status, joined_at, weekly_hours";

/**
 * The join and booking keys, which a session cannot select from `workspaces`
 * (0149): workspace_keys() hands them to admins of those workspaces and to the
 * service role, and leaves them out for everyone else.
 */
async function withKeys(rows: WorkspaceRow[]): Promise<WorkspaceRow[]> {
  if (!rows.length) return rows;
  const result = await db().rpc("workspace_keys", { p_workspace_ids: rows.map((r) => r.id) });
  const keys = new Map(unwrapList<{ workspace_id: string; join_key: string | null; booking_key: string | null }>(result, "workspaces.keys").map((k) => [k.workspace_id, k]));
  return rows.map((row) => {
    const found = keys.get(row.id);
    return found ? { ...row, join_key: found.join_key, booking_key: found.booking_key } : row;
  });
}

export class SupabaseWorkspaceRepository implements WorkspaceRepository {
  async list(): Promise<Workspace[]> {
    const result = await db().from("workspaces").select(WORKSPACE).order("name", { ascending: true });
    return (await withKeys(unwrapList<WorkspaceRow>(result, "workspaces.list"))).map(toWorkspace);
  }

  async getById(id: string): Promise<Workspace | null> {
    // The id is known, so the row and its keys go together: one round trip, not two.
    const [result, keys] = await Promise.all([db().from("workspaces").select(WORKSPACE).eq("id", id).maybeSingle(), db().rpc("workspace_keys", { p_workspace_ids: [id] })]);
    const row = unwrapMaybe<WorkspaceRow>(result, "workspaces.getById");
    if (!row) return null;
    const found = unwrapList<{ workspace_id: string; join_key: string | null; booking_key: string | null }>(keys, "workspaces.keys").find((k) => k.workspace_id === id);
    return toWorkspace(found ? { ...row, join_key: found.join_key, booking_key: found.booking_key } : row);
  }

  async accessTo(kind: AccessKind, workspaceId: string, ref: string): Promise<AccessAnswer> {
    const result = await db().rpc("access_to", { p_kind: kind, p_workspace_id: workspaceId, p_ref: ref });
    if (result.error) return "missing";
    return result.data === "ok" || result.data === "denied" ? result.data : "missing";
  }

  async listWaiting(): Promise<Array<{ workspaceId: string; name: string; slug: string }>> {
    const result = await db().rpc("my_waiting_workspaces");
    if (result.error) return [];
    return ((result.data ?? []) as Array<{ workspace_id: string; workspace_name: string; workspace_slug: string }>).map((row) => ({ workspaceId: row.workspace_id, name: row.workspace_name, slug: row.workspace_slug }));
  }

  async getJoinApproval(workspaceId: string): Promise<boolean> {
    const result = await db().from("workspaces").select("join_needs_approval").eq("id", workspaceId).maybeSingle();
    if (result.error || !result.data) return true;
    return (result.data as { join_needs_approval: boolean | null }).join_needs_approval !== false;
  }

  async setJoinApproval(workspaceId: string, on: boolean): Promise<void> {
    assertOk(await db().from("workspaces").update({ join_needs_approval: on }).eq("id", workspaceId), "workspaces.setJoinApproval");
  }

  async getBySlug(slug: string, options: { keys?: boolean } = {}): Promise<Workspace | null> {
    const result = await db().from("workspaces").select(WORKSPACE).eq("slug", slug).maybeSingle();
    const row = unwrapMaybe<WorkspaceRow>(result, "workspaces.getBySlug");
    if (!row) return null;
    return toWorkspace(options.keys === false ? row : (await withKeys([row]))[0]!);
  }

  async update(id: string, patch: Partial<Omit<Workspace, "id" | "createdAt">>): Promise<Workspace> {
    const payload = pruneUndefined({ name: patch.name, slug: patch.slug, logo_url: patch.logoUrl, booking_key: patch.bookingKey, booking_form: patch.bookingForm, booking_form_draft: patch.bookingFormDraft, booking_form_name: patch.bookingFormName, booking_form_published_at: patch.bookingFormPublishedAt, booking_form_published_by: patch.bookingFormPublishedBy, booking_form_bookings: patch.bookingFormBookings, creative_team_name: patch.creativeTeamName, asset_rates: patch.assetRates, work_types: patch.workTypes, size_scale: patch.sizeScale, workload_levels: patch.workloadLevels, description: patch.description, ticket_prefix: patch.ticketPrefix, bug_board_id: patch.bugBoardId, join_key: patch.joinKey, show_portal_menu: patch.showPortalMenu ?? undefined });
    const result = await db().from("workspaces").update(payload).eq("id", id).select(WORKSPACE).single();
    return toWorkspace((await withKeys([unwrap<WorkspaceRow>(result, "workspaces.update")]))[0]!);
  }

  /**
   * Inserted without asking for the row back: the Owners are seated by a
   * trigger at the end of the statement, and until then the new row is one the
   * caller may not yet read. Read by slug once it is in.
   */
  async create(input: { name: string; slug: string }): Promise<Workspace> {
    assertOk(await db().from("workspaces").insert({ name: input.name, slug: input.slug }), "workspaces.create");
    const created = await this.getBySlug(input.slug);
    if (!created) throw new Error("workspaces.create: the new workspace could not be read back");
    return created;
  }

  /** Through the server, which takes a snapshot of everything first and then deletes with the service role. */
  async delete(id: string, confirmName: string): Promise<void> {
    await callApi(`/api/workspaces/${encodeURIComponent(id)}`, { method: "DELETE", body: JSON.stringify({ confirmName }) }, { auth: "required" });
  }

  /** Through the server: the account is removed with the service role, after a snapshot, in one transaction. */
  async removePerson(input: { workspaceId: string; userId: string; handTo: string; confirmName: string }): Promise<void> {
    await callApi(`/api/people/${encodeURIComponent(input.userId)}/remove`, { method: "POST", body: JSON.stringify({ workspaceId: input.workspaceId, confirmName: input.confirmName }) }, { auth: "required" });
  }

  /** Through the server, which reaches board places on boards the remover cannot open. */
  async removeSeat(input: { workspaceId: string; userId: string; handTo: string }): Promise<void> {
    await callApi(`/api/people/${encodeURIComponent(input.userId)}/remove-seat`, { method: "POST", body: JSON.stringify({ workspaceId: input.workspaceId }) }, { auth: "required" });
  }

  async listOwners(): Promise<string[]> {
    const result = await db().from("app_owners").select("user_id");
    return unwrapList<{ user_id: string }>(result, "app_owners.list").map((row) => row.user_id);
  }

  async listDirectory(): Promise<string[]> {
    const result = await db().rpc("directory_people");
    if (result.error) throw new Error(`workspaces.listDirectory: ${result.error.message}`);
    return ((result.data ?? []) as Array<{ user_id: string }>).map((row) => row.user_id);
  }

  async addOwner(userId: string, grantedBy: string): Promise<void> {
    assertOk(await db().from("app_owners").insert({ user_id: userId, granted_by: grantedBy }), "app_owners.add");
  }

  async removeOwner(userId: string): Promise<void> {
    assertOk(await db().from("app_owners").delete().eq("user_id", userId), "app_owners.remove");
  }

  /**
   * One statement, one row lock: `next_ticket_numbers` bumps the counter and
   * hands back what it took. The counter is not patchable through `update` on
   * purpose — writing it from a value read a moment ago is exactly the race
   * this exists to close.
   */
  async allocateTicketNumbers(workspaceId: string, count = 1): Promise<number> {
    const result = await db().rpc("next_ticket_numbers", { p_workspace: workspaceId, p_count: count });
    if (result.error) throw new Error(`workspaces.allocateTicketNumbers: ${result.error.message}`);
    const first = Number(result.data);
    if (!Number.isFinite(first) || first < 1) throw new Error("workspaces.allocateTicketNumbers: the database returned no number");
    return first;
  }

  /** The bug series' counter, bumped the same way by `next_bug_ticket_numbers`. */
  async allocateBugTicketNumbers(workspaceId: string, count = 1): Promise<number> {
    const result = await db().rpc("next_bug_ticket_numbers", { p_workspace: workspaceId, p_count: count });
    if (result.error) throw new Error(`workspaces.allocateBugTicketNumbers: ${result.error.message}`);
    const first = Number(result.data);
    if (!Number.isFinite(first) || first < 1) throw new Error("workspaces.allocateBugTicketNumbers: the database returned no number");
    return first;
  }

  /** One statement in the database, so two bookings landing together each count. */
  async countFormBooking(workspaceId: string): Promise<void> {
    const result = await db().rpc("count_form_booking", { p_workspace: workspaceId });
    if (result.error) throw new Error(`workspaces.countFormBooking: ${result.error.message}`);
  }

  async listMembers(workspaceId: string): Promise<WorkspaceMember[]> {
    const result = await db().from("workspace_members").select(MEMBER).eq("workspace_id", workspaceId);
    return unwrapList<WorkspaceMemberRow>(result, "workspace_members.listMembers").map(toWorkspaceMember);
  }

  async listMembershipsForUser(userId: string): Promise<WorkspaceMember[]> {
    const result = await db().from("workspace_members").select(MEMBER).eq("user_id", userId);
    return unwrapList<WorkspaceMemberRow>(result, "workspace_members.listMembershipsForUser").map(toWorkspaceMember);
  }

  async addMember(input: Omit<WorkspaceMember, "id">): Promise<WorkspaceMember> {
    const payload = {
      workspace_id: input.workspaceId,
      user_id: input.userId,
      role: input.role,
      status: input.status,
      joined_at: input.joinedAt,
    };
    const result = await db().from("workspace_members").insert(payload).select(MEMBER).single();
    return toWorkspaceMember(unwrap<WorkspaceMemberRow>(result, "workspace_members.addMember"));
  }

  async updateMember(id: string, patch: Partial<Omit<WorkspaceMember, "id">>): Promise<WorkspaceMember> {
    const payload = pruneUndefined({
      workspace_id: patch.workspaceId,
      user_id: patch.userId,
      role: patch.role,
      status: patch.status,
      joined_at: patch.joinedAt,
      weekly_hours: patch.weeklyHours,
    });
    const result = await db().from("workspace_members").update(payload).eq("id", id).select(MEMBER).single();
    return toWorkspaceMember(unwrap<WorkspaceMemberRow>(result, "workspace_members.updateMember"));
  }

  async removeMember(id: string): Promise<void> {
    assertOk(await db().from("workspace_members").delete().eq("id", id), "workspace_members.removeMember");
  }
}
