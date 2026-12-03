import { createHash } from "node:crypto";
import type { WorkspaceDashboardResponse } from "@/domain";
import { createSupabaseRepositories } from "@/data/supabase";
import { routeRepositoriesThrough } from "@/data/supabase/client";
import { buildPermissionContext, type PermissionContext } from "@/lib/permissions/permissions";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { CURRENT_VERSION } from "@/lib/version";
import { loadViewerDashboard, type SnapshotFocus } from "@/services/dashboard-service";
import { HttpError } from "./http";
import { readWorkspaceRevision } from "./workspace-revision";

/**
 * The workspace dashboard for the Supabase provider.
 *
 * A member's session cannot select the boards they cannot open, so a dashboard
 * read with it counts less for them than for an admin. The figures are the
 * workspace's, so the route reads every board with the service role and hands
 * back the snapshot trimmed for this reader (viewerDashboardSnapshot): the same
 * totals, and nothing to read on a board they could not open.
 *
 * `?rev=<tag>` (empty on a first read): the page sends the tag of the snapshot
 * it holds. When nothing the read depends on has changed since, the answer is
 * `{ unchanged, revision }` and nothing else is read; otherwise the snapshot
 * comes back carrying its new tag. A page that sends no `rev` (one opened
 * before this existed) gets the bare snapshot, as it always did.
 */
export async function loadWorkspaceDashboard(request: Request, slug: string): Promise<WorkspaceDashboardResponse> {
  const header = request.headers.get("authorization") ?? "";
  const jwt = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!jwt) throw new HttpError(401, "Sign in to see the dashboard.");
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin.auth.getUser(jwt);
  if (error || !data.user) throw new HttpError(401, "Your session has expired. Sign in again.");

  const found = await admin.from("workspaces").select("id").eq("slug", slug).maybeSingle();
  if (found.error) throw new HttpError(500, `workspaces.bySlug: ${found.error.message}`);
  const workspace = found.data as { id: string } | null;
  if (!workspace) throw new HttpError(404, "That workspace does not exist.");

  // ?person=<id> or ?team=<id>: only that person's or that team's tasks, for the
  // workload gauge on a profile or a team page.
  const params = new URL(request.url).searchParams;
  const person = params.get("person");
  const team = params.get("team");
  const known = params.get("rev");
  const uuid = /^[0-9a-f-]{36}$/i;
  if (person !== null && !uuid.test(person)) throw new HttpError(400, "That person id is not valid.");
  if (team !== null && !uuid.test(team)) throw new HttpError(400, "That team id is not valid.");
  if (known !== null && known.length > 200) throw new HttpError(400, "That revision is not valid.");
  const focus: SnapshotFocus = person ? { person } : team ? { team } : null;

  routeRepositoriesThrough(admin);
  const repos = createSupabaseRepositories();
  // The revision is read before the data it stands for, so a change that
  // commits while the snapshot is read shows as a newer revision next time.
  const [revision, members, teamMembers, boardMembers, teams] = await Promise.all([
    known !== null ? readWorkspaceRevision(workspace.id) : Promise.resolve(null),
    repos.workspaces.listMembers(workspace.id),
    repos.teams.listMembersByWorkspace(workspace.id),
    repos.boards.listMembersByWorkspace(workspace.id),
    repos.teams.listByWorkspace(workspace.id),
  ]);
  const viewer = buildPermissionContext({ userId: data.user.id, workspaceMembers: members, teamMembers, boardMembers, teams });
  if (viewer.workspaceRole === null) throw new HttpError(403, "Only members of this workspace can see its dashboard.");

  const tag = revision === null ? null : dashboardTag(revision, viewer, focus, teamMembers, boardMembers);
  if (tag !== null && known === tag) return { unchanged: true, revision: tag };
  const snapshot = await loadViewerDashboard(repos, workspace.id, viewer, focus);
  return known === null ? snapshot : { ...snapshot, revision: tag };
}

/**
 * What a read depends on, in one short string: the workspace's revision
 * (migration 0109: every table the snapshot reads bumps it), and what the
 * revision does not see: who is in which team (a team's read, and what the
 * reader may open), the reader's own role and board seats, the focus, and the
 * build (a new one may read differently).
 */
export function dashboardTag(
  revision: string,
  viewer: Pick<PermissionContext, "userId" | "workspaceRole">,
  focus: SnapshotFocus,
  teamMembers: ReadonlyArray<{ teamId: string; userId: string; role?: string | null }>,
  boardMembers: ReadonlyArray<{ boardId: string; userId: string; role?: string | null }>,
): string {
  const lines = [
    CURRENT_VERSION.buildId,
    viewer.userId,
    viewer.workspaceRole ?? "",
    focus ? ("person" in focus ? `p:${focus.person}` : `t:${focus.team}`) : "all",
    ...teamMembers.map((m) => `tm:${m.teamId}:${m.userId}:${m.role ?? ""}`).sort(),
    ...boardMembers.filter((m) => m.userId === viewer.userId).map((m) => `bm:${m.boardId}:${m.role ?? ""}`).sort(),
  ];
  return `${revision}~${createHash("sha256").update(lines.join("\n")).digest("hex").slice(0, 16)}`;
}
