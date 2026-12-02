import type { DashboardSnapshot } from "@/domain";
import { createSupabaseRepositories } from "@/data/supabase";
import { routeRepositoriesThrough } from "@/data/supabase/client";
import { buildPermissionContext } from "@/lib/permissions/permissions";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { loadViewerDashboard } from "@/services/dashboard-service";
import { HttpError } from "./http";

/**
 * The workspace dashboard for the Supabase provider.
 *
 * A member's session cannot select the boards they cannot open, so a dashboard
 * read with it counts less for them than for an admin. The figures are the
 * workspace's, so the route reads every board with the service role and hands
 * back the snapshot trimmed for this reader (viewerDashboardSnapshot): the same
 * totals, and nothing to read on a board they could not open.
 */
export async function loadWorkspaceDashboard(request: Request, slug: string): Promise<DashboardSnapshot> {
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

  routeRepositoriesThrough(admin);
  const repos = createSupabaseRepositories();
  const [members, teamMembers, boardMembers, teams] = await Promise.all([
    repos.workspaces.listMembers(workspace.id),
    repos.teams.listMembersByWorkspace(workspace.id),
    repos.boards.listMembersByWorkspace(workspace.id),
    repos.teams.listByWorkspace(workspace.id),
  ]);
  const viewer = buildPermissionContext({ userId: data.user.id, workspaceMembers: members, teamMembers, boardMembers, teams });
  if (viewer.workspaceRole === null) throw new HttpError(403, "Only members of this workspace can see its dashboard.");
  // ?person=<id> or ?team=<id>: only that person's or that team's tasks, for the
  // workload gauge on a profile or a team page.
  const params = new URL(request.url).searchParams;
  const person = params.get("person");
  const team = params.get("team");
  const uuid = /^[0-9a-f-]{36}$/i;
  if (person !== null && !uuid.test(person)) throw new HttpError(400, "That person id is not valid.");
  if (team !== null && !uuid.test(team)) throw new HttpError(400, "That team id is not valid.");
  return loadViewerDashboard(repos, workspace.id, viewer, person ? { person } : team ? { team } : null);
}
