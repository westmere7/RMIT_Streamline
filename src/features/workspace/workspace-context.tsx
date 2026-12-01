"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef } from "react";
import type { Board, BoardFavourite, BoardMember, Team, TeamMember, User, Workspace, WorkspaceMember } from "@/domain";
import { BUG_BOARD_OWNER_EMAIL } from "@/domain";
import { useCurrentUser } from "@/features/auth/auth-context";
import { useServices } from "@/features/data/data-context";
import { buildPermissionContext, canSeeSystemEntities, canSeeTeam, canViewBoard, isWorkspaceAdmin, type PermissionContext } from "@/lib/permissions/permissions";
import { queryKeys } from "@/lib/query/keys";
import { usePresence } from "@/lib/realtime/presence";
import { routes } from "@/lib/routes";
import { useUiStore } from "@/stores/ui-store";
import { useWorkspaceRealtime } from "./use-workspace-realtime";

export interface WorkspaceContextValue {
  workspace: Workspace;
  slug: string;
  currentUser: User;
  /**
   * The colleague whose view of the workspace is on screen, when an admin has
   * asked for one. What is visible follows their access; anything saved is
   * still saved as `currentUser`, who is the one actually signed in.
   */
  viewingAs: User | null;
  members: WorkspaceMember[];
  /** Everyone with a membership row, including pending and deactivated people, so history always resolves a name. */
  users: User[];
  /** People who can be assigned, mentioned or messaged: onboarded (ACTIVE) and not deactivated. */
  activeUsers: User[];
  teams: Team[];
  teamMembers: TeamMember[];
  boards: Board[];
  boardMembers: BoardMember[];
  favourites: BoardFavourite[];
  permissions: PermissionContext;
  /** What the signed-in person may do, whoever they are reading the workspace as. */
  ownPermissions: PermissionContext;
  userById: (id: string | null | undefined) => User | undefined;
  teamById: (id: string | null | undefined) => Team | undefined;
  boardById: (id: string | null | undefined) => Board | undefined;
  boardsForTeam: (teamId: string) => Board[];
  isFavourite: (boardId: string) => boolean;
  /** Teams the current user belongs to. */
  myTeams: Team[];
  boardPath: (board: Pick<Board, "slug">, options?: Parameters<typeof routes.board>[2]) => string;
  refresh: () => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export interface WorkspaceProviderProps {
  workspace: Workspace;
  children: React.ReactNode;
  /** Shown while the workspace's context is first read. Nothing by default. */
  fallback?: React.ReactNode;
}

const VIEW_AS_WORKSPACE_KEY = "streamline.view-as-workspace";

export function WorkspaceProvider({ workspace, children, fallback = null }: WorkspaceProviderProps) {
  const services = useServices();
  const currentUser = useCurrentUser();
  const queryClient = useQueryClient();

  // The shell's own live wiring: members, teams, boards, names, badges. Called
  // here so it covers every page inside the workspace rather than one of them.
  useWorkspaceRealtime(workspace.id, currentUser.id);
  // Who else is online: the dot on everyone's avatar. The person signed in, not whoever they are viewing as,
  // present in every workspace they are active in (each its own channel), so a colleague sees them online
  // wherever the two of them share a workspace. The list is the workspace menu's, cached under the same key.
  const myWorkspacesQuery = useQuery({
    queryKey: ["user-workspaces", currentUser.id],
    queryFn: () => services.workspace.listWorkspacesForUser(currentUser.id),
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
  });
  const myWorkspaces = myWorkspacesQuery.data;
  const presenceWorkspaceIds = useMemo(() => (myWorkspacesQuery.isPending ? null : [workspace.id, ...(myWorkspaces ?? []).map((w) => w.id)]), [myWorkspacesQuery.isPending, myWorkspaces, workspace.id]);
  usePresence(currentUser.id, presenceWorkspaceIds);

  const contextQuery = useQuery({
    queryKey: queryKeys.workspaceContext(workspace.id),
    queryFn: () => services.workspace.loadContext(workspace.id),
  });
  const boardsQuery = useQuery({
    queryKey: queryKeys.boards(workspace.id),
    queryFn: () => services.boards.listBoards(workspace.id),
  });
  const boardMembersQuery = useQuery({
    queryKey: queryKeys.boardMembersAll(workspace.id),
    queryFn: () => services.repos.boards.listMembersByWorkspace(workspace.id),
  });
  const favouritesQuery = useQuery({
    queryKey: queryKeys.favourites(currentUser.id),
    queryFn: () => services.repos.boards.listFavourites(currentUser.id),
  });

  const refresh = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.workspaceContext(workspace.id) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.boards(workspace.id) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.boardMembersAll(workspace.id) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.favourites(currentUser.id) }),
    ]);
  }, [queryClient, workspace.id, currentUser.id]);

  const ctx = contextQuery.data;
  const allBoards = boardsQuery.data;
  const boardMembers = boardMembersQuery.data;
  const favourites = favouritesQuery.data;

  const viewAsUserId = useUiStore((s) => s.viewAsUserId);
  const setViewAsUserId = useUiStore((s) => s.setViewAsUserId);
  // "View as" is a look at one workspace through somebody's eyes. It remembers
  // which workspace, and opening another ends it, so the next one does not
  // open as somebody else. (Not an unmount cleanup: development mounts twice.)
  useEffect(() => {
    try {
      const started = sessionStorage.getItem(VIEW_AS_WORKSPACE_KEY);
      if (viewAsUserId && started && started !== workspace.id) setViewAsUserId(null);
      else if (viewAsUserId) sessionStorage.setItem(VIEW_AS_WORKSPACE_KEY, workspace.id);
      else sessionStorage.removeItem(VIEW_AS_WORKSPACE_KEY);
    } catch {
      // Storage refused: view-as simply lasts as it did.
    }
  }, [viewAsUserId, workspace.id, setViewAsUserId]);
  const value = useMemo<WorkspaceContextValue | null>(() => {
    if (!ctx || !allBoards || !boardMembers || !favourites) return null;
    const own = buildPermissionContext({
      userId: currentUser.id,
      workspaceMembers: ctx.members,
      teamMembers: ctx.teamMembers,
      boardMembers,
      teams: ctx.teams,
    });
    // Only an admin may look through someone else's eyes, and only at someone who
    // is a member here. The data still arrives with the admin's own access; what
    // changes is how much of it the app is willing to show.
    const viewingAs = viewAsUserId && isWorkspaceAdmin(own) ? (ctx.users.find((u) => u.id === viewAsUserId) ?? null) : null;
    const permissions = viewingAs ? buildPermissionContext({ userId: viewingAs.id, workspaceMembers: ctx.members, teamMembers: ctx.teamMembers, boardMembers, teams: ctx.teams }) : own;
    // The Admin team is for admins, Task Allocation for admins and the people
    // they add to it, and the App development board for its members alone.
    // Supabase hides the rest through RLS; the local store has no such layer,
    // so filter here. So is a team that keeps its boards to itself, from
    // everyone outside it (policies/0028).
    const boards = allBoards.filter((b) => !b.system || canViewBoard(permissions, b));
    // Someone added to one of its boards still sees it by name, holding just
    // the boards they can open (policies/0029 has_board_in_team, 0031 for the Admin team).
    const teams = ctx.teams.filter((t) => canSeeTeam(permissions, t) || boards.some((b) => b.teamId === t.id && canViewBoard(permissions, b)));
    const usersById = new Map(ctx.users.map((u) => [u.id, u]));
    const activeMemberIds = new Set(ctx.members.filter((m) => m.status === "ACTIVE").map((m) => m.userId));
    const teamsById = new Map(teams.map((t) => [t.id, t]));
    const boardsById = new Map(boards.map((b) => [b.id, b]));
    const favouriteIds = new Set(favourites.map((f) => f.boardId));
    const myTeamIds = new Set(ctx.teamMembers.filter((m) => m.userId === (viewingAs?.id ?? currentUser.id)).map((m) => m.teamId));
    return {
      workspace: ctx.workspace,
      slug: ctx.workspace.slug,
      currentUser,
      viewingAs,
      members: ctx.members,
      users: ctx.users,
      activeUsers: ctx.users.filter((u) => u.deactivatedAt === null && activeMemberIds.has(u.id)),
      teams,
      teamMembers: ctx.teamMembers,
      boards,
      boardMembers,
      favourites,
      permissions,
      ownPermissions: own,
      userById: (id) => (id ? usersById.get(id) : undefined),
      teamById: (id) => (id ? teamsById.get(id) : undefined),
      boardById: (id) => (id ? boardsById.get(id) : undefined),
      boardsForTeam: (teamId) => boards.filter((b) => b.teamId === teamId && b.archivedAt === null),
      isFavourite: (boardId) => favouriteIds.has(boardId),
      myTeams: teams.filter((t) => myTeamIds.has(t.id) && t.archivedAt === null),
      boardPath: (board, options) => routes.board(ctx.workspace.slug, board.slug, options),
      refresh,
    };
  }, [ctx, allBoards, boardMembers, favourites, currentUser, viewAsUserId, refresh]);

  // An admin opening the workspace makes sure its built-in Admin team, Task
  // Allocation board and booking link exist, and that the board carries every
  // column the current build expects (see WorkspaceService.ensureSystemEntities).
  // The check runs once per page load: creating what is missing when nothing is
  // there, and otherwise only the light top-up of columns and the team palette.
  const isAdmin = !!value && canSeeSystemEntities(value.permissions);
  const needsSystemEntities =
    isAdmin && (!value.teams.some((t) => t.system === "ADMIN") || !value.boards.some((b) => b.system === "TASK_ALLOCATION") || !value.workspace.bookingKey);
  const maintained = useRef<string | null>(null);
  useEffect(() => {
    if (!isAdmin) return;
    if (maintained.current === workspace.id && !needsSystemEntities) return;
    maintained.current = workspace.id;
    let cancelled = false;
    services.workspace
      .ensureSystemEntities(workspace.id, currentUser.id)
      .then(() => {
        if (!cancelled && needsSystemEntities) void refresh();
      })
      .catch((error) => console.warn("[workspace] could not create the built-in team and board", error));
    return () => {
      cancelled = true;
    };
  }, [isAdmin, needsSystemEntities, services, workspace.id, currentUser.id, refresh]);

  // Whoever looks after the app gets the App development board on opening the
  // workspace, before any bug is reported (BugReportService.ensureForKeeper).
  // Asked only by someone who could be that person: the keeper's address, or
  // the workspace owner, who keeps it where nobody has that address.
  const mayKeepBugs = currentUser.email.trim().toLowerCase() === BUG_BOARD_OWNER_EMAIL || value?.permissions.workspaceRole === "OWNER";
  const needsBugBoard = !!value && !value.viewingAs && mayKeepBugs && !value.boards.some((b) => b.system === "APP_DEVELOPMENT");
  const bugBoardChecked = useRef<string | null>(null);
  useEffect(() => {
    if (!needsBugBoard || bugBoardChecked.current === workspace.id) return;
    bugBoardChecked.current = workspace.id;
    let cancelled = false;
    services.bugReports
      .ensureForKeeper(workspace.id, currentUser.id)
      .then((board) => {
        if (!cancelled && board) void refresh();
      })
      .catch((error) => console.warn("[workspace] could not create the App development board", error));
    return () => {
      cancelled = true;
    };
  }, [needsBugBoard, services, workspace.id, currentUser.id, refresh]);

  if (contextQuery.isError || boardsQuery.isError) {
    throw contextQuery.error ?? boardsQuery.error;
  }
  if (!value) return fallback;
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

/**
 * Supplies a workspace that has already been assembled rather than loading one.
 * The shared-board page builds its own from the payload behind the link: one
 * board, the people on it, and no rights to anything.
 */
export function WorkspaceContextProvider({ value, children }: { value: WorkspaceContextValue; children: React.ReactNode }) {
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return ctx;
}

/**
 * The workspace if there is one, null if there is not.
 *
 * For a component that is at home inside the workspace but must still render
 * outside it — a picker in a unit test, or anywhere a provider has not been
 * mounted. It offers whatever needs the workspace (a link to a profile, say)
 * only when the workspace is actually there, rather than throwing.
 */
export function useWorkspaceOptional(): WorkspaceContextValue | null {
  return useContext(WorkspaceContext);
}
