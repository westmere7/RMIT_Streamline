"use client";

import { useQuery } from "@tanstack/react-query";
import type { Workspace, WorkspaceMember } from "@/domain";
import { useAuth } from "@/features/auth/auth-context";
import { useServices } from "@/features/data/data-context";
import { queryKeys } from "@/lib/query/keys";

/**
 * Who is looking at a workspace's portal.
 *
 * "member" is an active owner, admin or member of this workspace: they get the
 * signed-in view (Requests, and All work for admins and allocators). Everyone
 * else gets the guest view, unchanged: nobody signed in, somebody from another
 * workspace, a Guest seat, a seat that is not active, or a member who asked to
 * see it as a guest. "pending" while that is still being found out, so a member
 * never sees the guest view flash first.
 *
 * Only a choice of screen. What each screen may read is decided on the server
 * and by the database rules, whoever this says is looking.
 */
export type PortalAudience = "pending" | "guest" | "member";

export function portalAudienceOf(input: {
  authStatus: "loading" | "signed-in" | "signed-out";
  /** `?as=guest`: a member looking at what guests get. */
  asGuest: boolean;
  /** Undefined while read; null when there is no such workspace or it is not open to them. */
  workspace: Workspace | null | undefined;
  /** Their seats in every workspace; undefined while read. */
  seats: readonly Pick<WorkspaceMember, "workspaceId" | "role" | "status">[] | undefined;
  /** Either read failed: the guest view, which needs neither. */
  failed?: boolean;
}): PortalAudience {
  if (input.asGuest) return "guest";
  if (input.authStatus === "loading") return "pending";
  if (input.authStatus === "signed-out") return "guest";
  if (input.failed) return "guest";
  if (input.workspace === undefined || input.seats === undefined) return "pending";
  if (input.workspace === null) return "guest";
  const seat = input.seats.find((row) => row.workspaceId === input.workspace!.id);
  return seat && seat.status === "ACTIVE" && seat.role !== "GUEST" ? "member" : "guest";
}

/** The audience of `/<workspaceSlug>/portal`, and the workspace when it is a member's. */
export function usePortalAudience(workspaceSlug: string, asGuest: boolean): { audience: PortalAudience; workspace: Workspace | null } {
  const { status, user } = useAuth();
  const services = useServices();
  const signedIn = status === "signed-in" && !!user && !asGuest;
  const workspace = useQuery({
    queryKey: queryKeys.workspace(workspaceSlug),
    queryFn: () => services.workspace.getWorkspaceBySlug(workspaceSlug, { keys: false }),
    enabled: signedIn,
    staleTime: 0,
    retry: false,
  });
  // The same key the workspace shell reads them under, so going on into the app asks nothing twice.
  const seats = useQuery({
    queryKey: ["workspace-members", "self", user?.id],
    queryFn: () => services.repos.workspaces.listMembershipsForUser(user!.id),
    enabled: signedIn,
    staleTime: 0,
    retry: false,
  });
  const audience = portalAudienceOf({
    authStatus: status === "signed-in" && !user ? "loading" : status,
    asGuest,
    workspace: workspace.data,
    seats: seats.data,
    failed: workspace.isError || seats.isError,
  });
  return { audience, workspace: audience === "member" ? (workspace.data ?? null) : null };
}
