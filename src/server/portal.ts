import { serverRequesterDirectory } from "./requesters";
import { serverTaskLinkSigner } from "./task-link-signer";
import { z } from "zod";
import { DEFAULT_PORTAL_RANGE, formatPortalRange, parsePortalRange, type PortalScope } from "@/domain";
import { createSupabaseRepositories } from "@/data/supabase";
import { routeRepositoriesThrough } from "@/data/supabase/client";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { createServices, type Services } from "@/services";
import { PortalAccessError, PortalSubmissionError, type PortalViewer, type ResolvedPortal } from "@/services/stakeholder-portal-service";
import { bookingRequestSchema } from "@/services/booking";
import { asBookingHttpError } from "./booking";
import { HttpError } from "./http";
import { readWorkspaceRevision } from "./workspace-revision";

/**
 * The stakeholder portal for the Supabase provider.
 *
 * A stakeholder has no account, so RLS has nobody to reason about and the reads
 * run with the service role — the same arrangement the share links use. What
 * makes that safe is that the service role is never handed a request's own
 * words: every call resolves the portal from the token first, and the resolved
 * department is what scopes everything after it.
 *
 * The client override is process-wide, so nothing request-specific may be put
 * into it. It carries one thing — the admin client, a singleton with no user
 * state — and the caller's identity travels as an argument instead.
 */

/** The grant a visitor presents. The password is in the body, never the URL. */
export const portalGrantSchema = z.object({
  password: z.string().max(200).nullable().optional(),
  /** The version the tab was admitted under; a stale one is refused. */
  credentialVersion: z.number().int().positive().optional(),
});

/**
 * How much of the portal to put on screen.
 *
 * Neither field is authorisation — the token settled that — so both are simply
 * validated and passed on. An unknown stakeholder id narrows to nothing rather
 * than widening anything, which is the safe direction for a value that came
 * from a request body.
 */
export const portalScopeSchema = z.object({
  stakeholderId: z.string().uuid().nullable().optional(),
  /** A team, the same way: an unknown one narrows to nothing. */
  teamId: z.string().uuid().nullable().optional(),
  /** "3m", "2026", "all". Parsed rather than trusted; anything else falls back. */
  range: z.string().max(8).optional(),
});

/** The scope a request asked for, as the service takes it. */
export function portalScopeOf(body: { stakeholderId?: string | null; teamId?: string | null; range?: string }): PortalScope {
  return { stakeholderId: body.stakeholderId ?? null, teamId: body.teamId ?? null, range: parsePortalRange(body.range) ?? DEFAULT_PORTAL_RANGE };
}

export const portalTasksSchema = portalGrantSchema.extend({
  cursor: z.string().max(200).nullable().optional(),
  limit: z.number().int().min(1).max(200).optional(),
  search: z.string().max(200).optional(),
}).merge(portalScopeSchema);

export const portalBoardSchema = portalGrantSchema.merge(portalScopeSchema).extend({
  /** The revision of the board the page already holds (portalBoardRevision), if any. */
  revision: z.string().max(300).nullable().optional(),
});

/**
 * What a portal board answer depends on, as one string the page hands back
 * with its next refresh: when it matches, nothing on the board can have
 * changed and the route answers "unchanged" instead of reading it again.
 *
 * - the workspace's revision, which every table the portal reads bumps
 *   (0109, 0116);
 * - the hour, so "today" and everything overdue is worked out afresh at least
 *   hourly however quiet the workspace is;
 * - who is looking, and whether they are a member, which the context shows;
 * - what they asked for (stakeholder, team and range) and the credential version.
 *
 * Null when the revision cannot be read: the board is then read in full, as
 * it always was.
 */
export async function portalBoardRevision(resolved: ResolvedPortal, viewer: PortalViewer | null, scope: PortalScope): Promise<string | null> {
  const revision = await readWorkspaceRevision(resolved.workspaceId);
  if (revision === null) return null;
  return [
    revision,
    new Date().toISOString().slice(0, 13),
    viewer ? `${viewer.userId}:${viewer.isWorkspaceMember ? 1 : 0}` : "-",
    scope.stakeholderId ?? "*",
    scope.teamId ?? "*",
    formatPortalRange(scope.range),
    `v${resolved.portal.credentialVersion}`,
  ].join("|");
}

export const portalBookSchema = portalGrantSchema.extend({
  submissionKey: z.string().min(8).max(100),
  request: bookingRequestSchema,
  /**
   * Which stakeholder the request is for. Checked against the workspace before
   * use. Absent for a department the visitor picked that has no work yet: the
   * portal has no id for it, and it is found on the list by the request's name.
   */
  departmentId: z.string().uuid().nullish(),
});

/** The services, pointed at the service role. Built per call; the client is a singleton. */
export function portalServices(): Services {
  routeRepositoriesThrough(getSupabaseAdminClient());
  const services = createServices(createSupabaseRepositories());
  // A requester the workspace does not have yet is added as a pending member, which needs the service role.
  services.booking.useRequesters(serverRequesterDirectory());
  // A receipt's task link, signed with the server's secret.
  services.taskLinks.useSigner(serverTaskLinkSigner());
  return services;
}

export const portalRequesterSchema = portalGrantSchema.extend({ email: z.string().trim().max(254) });

/**
 * Who is knocking, when anyone says so.
 *
 * The bearer token is verified against Supabase Auth — a claim in the body is
 * not evidence of anything — and membership is read for the portal's own
 * workspace, not for any workspace. Somebody signed in to a different workspace
 * is a visitor here, which is the whole point of checking the id rather than
 * the fact of a session.
 */
export function portalViewer(request: Request, workspaceId: string): Promise<PortalViewer | null> {
  // Asked once per request: the password check and the route itself both want it.
  let byWorkspace = viewers.get(request);
  if (!byWorkspace) viewers.set(request, (byWorkspace = new Map()));
  let found = byWorkspace.get(workspaceId);
  if (!found) byWorkspace.set(workspaceId, (found = readPortalViewer(request, workspaceId)));
  return found;
}

const viewers = new WeakMap<Request, Map<string, Promise<PortalViewer | null>>>();

async function readPortalViewer(request: Request, workspaceId: string): Promise<PortalViewer | null> {
  const header = request.headers.get("authorization") ?? "";
  const jwt = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!jwt) return null;

  const admin = getSupabaseAdminClient();
  const { data, error } = await admin.auth.getUser(jwt);
  if (error || !data.user) return null;

  const membership = await admin
    .from("workspace_members")
    .select("status, role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", data.user.id)
    .eq("status", "ACTIVE")
    .maybeSingle();
  const profile = await admin.from("profiles").select("display_name").eq("id", data.user.id).maybeSingle();

  return {
    userId: data.user.id,
    displayName: (profile.data as { display_name?: string } | null)?.display_name ?? "",
    isWorkspaceMember: !!membership.data,
    isStaff: !!membership.data && (membership.data as { role?: string }).role !== "GUEST",
  };
}

/**
 * Admits a caller, or throws the right status.
 *
 * Every portal endpoint starts here, so the token, the switch, the credential
 * version and the password are checked in one place and an endpoint cannot be
 * written that skips one.
 */
export async function admitPortal(
  services: Services,
  token: string,
  grant: { password?: string | null; credentialVersion?: number },
  scope: "board" | "booking" = "board",
  /** The request, so the workspace's own people (a verified session) skip the password. */
  request?: Request,
): Promise<ResolvedPortal> {
  const waived = async (workspaceId: string) => (request ? (await portalViewer(request, workspaceId))?.isStaff === true : false);
  try {
    return await services.portals.resolve({ token, password: grant.password ?? null, credentialVersion: grant.credentialVersion }, scope, waived);
  } catch (error) {
    if (error instanceof PortalAccessError) throw new HttpError(portalErrorStatus(error), error.message);
    throw error;
  }
}

/**
 * A refusal's status. A wrong password and a missing one are 401 so the page can
 * ask again; everything else is 404, and deliberately indistinguishable — a
 * token naming another department's portal must look exactly like one naming
 * nothing at all.
 */
export function portalErrorStatus(error: PortalAccessError): number {
  return error.reason === "password" ? 401 : 404;
}

/**
 * Turns an error thrown deeper in a call into its HTTP shape.
 *
 * A submission conflict is a 409: the server refused on purpose, and the
 * message says what to do about it. Left to bubble it became a 500 with a
 * generic body, which reads as a fault in the server rather than an answer.
 * A booking the form's rules refuse is a 400, as on the booking link.
 */
export function asPortalHttpError(error: unknown): never {
  if (error instanceof PortalAccessError) throw new HttpError(portalErrorStatus(error), error.message);
  if (error instanceof PortalSubmissionError) throw new HttpError(409, error.message);
  asBookingHttpError(error);
}
