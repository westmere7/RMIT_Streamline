"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Archive, Bell, CalendarDays, CalendarRange, Check, ChevronDown, ChevronRight, ChevronsUpDown, ClipboardPen, ExternalLink, Eye, FileSpreadsheet, FileText, Gauge, Globe, Home, Inbox, LayoutDashboard, Link2, MessageSquare, Package, Palette, Palmtree, PencilRuler, Shapes, SquareKanban, ListTodo, Plus, Search, Settings2, Star, Trash2, UserPlus, Users, Zap } from "lucide-react";
import Link from "next/link";
import { flushSync } from "react-dom";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DynamicIcon } from "@/components/shared/dynamic-icon";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SimpleTooltip } from "@/components/ui/tooltip";
import { ContextActions, RowMenu, type MenuAction } from "@/components/layout/row-menu";
import { UserMenu } from "@/components/layout/user-menu";
import type { Board, DocSummary, Team, Tracker } from "@/domain";
import { useAuth } from "@/features/auth/auth-context";
import { AutomationOrbit } from "@/features/automations/activity-indicator";
import { useAutomationActivity } from "@/features/automations/hooks";
import { CreateBoardDialog } from "@/features/boards/components/create-board-dialog";
import { BoardSettingsDialog, type BoardSettingsSection } from "@/features/boards/components/dialogs/board-settings-dialog";
import { DeleteTeamDialog } from "@/features/teams/components/delete-team-dialog";
import { DeleteBoardDialog } from "@/features/boards/components/dialogs/delete-board-dialog";
import { ShareBoardDialog } from "@/features/boards/components/dialogs/share-board-dialog";
import { useBoardActions } from "@/features/boards/hooks/use-board-actions";
import { BoardItemCount, TeamItemCount } from "@/features/boards/board-item-count";
import { useServices } from "@/features/data/data-context";
import { InviteMemberDialog } from "@/features/members/components/invite-member-dialog";
import type { UnreadCounts } from "@/domain";
import { useUnreadCounts } from "@/features/notifications/hooks";
import { CreateTeamDialog } from "@/features/teams/components/create-team-dialog";
import { CreateTrackerDialog } from "@/features/trackers/create-tracker-dialog";
import { DeleteTrackerDialog } from "@/features/trackers/delete-tracker-dialog";
import { CreateDocDialog } from "@/features/docs/create-doc-dialog";
import { useDocMutations, useDocs } from "@/features/docs/hooks";
import { useTrackers } from "@/features/trackers/hooks";
import { BrandLogo, BrandMark } from "@/features/auth/components/auth-shell";
import { useBoardMenuActions } from "@/features/boards/board-menu";
import { useStarredIds } from "@/features/my-work/hooks";
import { useWorkspace } from "@/features/workspace/workspace-context";
import { useMyWorkspaces, WorkspaceMenuItems } from "@/features/workspace/workspaces";
import { colorClasses } from "@/lib/colors";
import { canCreateBoard, canCreateTeam, canDeleteTeam, canEditDocs, canEditTeamAccess, canEditTrackers, canManageMembers, canManageTeam, canManageWorkspace, canUseInternalPortal, canViewBoard } from "@/lib/permissions/permissions";
import { queryKeys } from "@/lib/query/keys";
import { ColorPicker } from "@/components/shared/color-picker";
import { IconPicker } from "@/components/shared/icon-picker";
import type { TeamSettingsSection } from "@/features/teams/components/team-settings-dialog";
import { routes } from "@/lib/routes";
import { cn, pluralize } from "@/lib/utils";
import { useAutoCollapseSidebar } from "@/hooks/use-mobile";
import { SIDEBAR_MIN_WIDTH, useUiStore, type SidebarTeamKind } from "@/stores/ui-store";

/** Actions rows can trigger that need dialogs owned by the sidebar itself. */
/** The Favourites list in the sidebar. Off for now: Home shows the favourite boards. */
const SHOW_FAVOURITES = false;

interface SidebarActions {
  openBoardSettings: (board: Board, section: BoardSettingsSection) => void;
  openBoardShare: (board: Board) => void;
  requestDeleteBoard: (board: Board) => void;
  newBoard: () => void;
  newTeam: () => void;
  invite: () => void;
  newBoardInTeam: (teamId: string) => void;
  newTrackerInTeam: (teamId: string | null) => void;
  requestDeleteTracker: (tracker: Tracker) => void;
  newDocInTeam: (teamId: string | null) => void;
  requestDeleteDoc: (doc: DocSummary) => void;
  editTeam: (team: Team, section?: TeamSettingsSection) => void;
  archiveTeam: (team: Team) => void;
  deleteTeam: (team: Team) => void;
}

const SidebarActionsContext = React.createContext<SidebarActions | null>(null);

export function useSidebarActions(): SidebarActions {
  const ctx = React.useContext(SidebarActionsContext);
  if (!ctx) throw new Error("useSidebarActions must be used inside SidebarActionsHost");
  return ctx;
}

/**
 * Moves the selection now, not when React gets round to it.
 *
 * `<Link>` starts the navigation inside a transition, and a plain state update
 * in the same click is swept along with it — the selection would then land
 * with the page it was supposed to precede. Flushing paints the row before the
 * handler returns, which is the whole point of claiming it.
 */
function useNavClaim(): (href: string) => void {
  const setNavPending = useUiStore((s) => s.setNavPending);
  return React.useCallback((href: string) => flushSync(() => setNavPending(href)), [setNavPending]);
}


type NavKey = "home" | "my-work" | "inbox" | "dashboard" | "calendar" | "automations" | "portal";

/**
 * Right-click on a main menu item: places on its page to go straight to, then
 * the page in a new tab or as a link.
 */
function useNavQuickLinks(onNavigate?: () => void): (key: NavKey) => MenuAction[] {
  const ws = useWorkspace();
  const router = useRouter();
  const claim = useNavClaim();
  const slug = ws.slug;
  const go = (href: string) => {
    claim(href.split("?")[0]!);
    router.push(href);
    onNavigate?.();
  };
  const link = (key: NavKey, label: string, Icon: React.ComponentType, href: string, id: string): MenuAction => ({ type: "item", label, icon: <Icon />, onSelect: () => go(href), testId: `nav-menu-${key}-${id}` });
  const copy = (url: string, done = "Link copied") =>
    navigator.clipboard.writeText(`${window.location.origin}${url}`).then(
      () => toast.success(done),
      () => toast.error("Could not copy the link"),
    );
  const page = (key: NavKey, href: string): MenuAction[] => [
    { type: "separator" },
    { type: "item", label: "Open in new tab", icon: <ExternalLink />, onSelect: () => window.open(`${window.location.origin}${href}`, "_blank", "noopener"), testId: `nav-menu-${key}-new-tab` },
    { type: "item", label: "Copy link", icon: <Link2 />, onSelect: () => void copy(href), testId: `nav-menu-${key}-copy-link` },
  ];
  const boards = ws.boards.filter((b) => b.archivedAt === null && canViewBoard(ws.permissions, b)).sort((a, b) => a.name.localeCompare(b.name));
  const allWork = canUseInternalPortal(ws.permissions, ws.boards.find((b) => b.system === "TASK_ALLOCATION"));
  return (key) => {
    switch (key) {
      case "home":
        return [link(key, "Settings", Settings2, routes.settings(slug), "settings"), link(key, "Members", Users, routes.members(slug), "members"), ...page(key, routes.workspace(slug))];
      case "my-work": {
        const base = routes.myWork(slug);
        return [link(key, "Tasks", ListTodo, `${base}?tab=tasks`, "tasks"), link(key, "Assets", Package, `${base}?tab=assets`, "assets"), link(key, "Starred", Star, `${base}?tab=starred`, "starred"), ...page(key, base)];
      }
      case "inbox": {
        const base = routes.inbox(slug);
        return [link(key, "All", Inbox, `${base}?tab=all`, "all"), link(key, "Notifications", Bell, `${base}?tab=notifications`, "notifications"), link(key, "Updates", MessageSquare, `${base}?tab=updates`, "updates"), ...page(key, base)];
      }
      case "dashboard":
        return [link(key, "Workload settings", Gauge, routes.settings(slug, "workload"), "workload"), link(key, "Work types", Shapes, routes.settings(slug, "work-types"), "work-types"), ...page(key, routes.dashboard(slug))];
      case "calendar": {
        const base = routes.calendar(slug);
        return [link(key, "Year", CalendarRange, `${base}?view=year`, "year"), link(key, "Week", CalendarDays, `${base}?view=week`, "week"), link(key, "Holidays", Palmtree, routes.settings(slug, "holidays"), "holidays"), ...page(key, base)];
      }
      case "automations": {
        const base = routes.automations(slug);
        return [
          link(key, "All boards", Zap, `${base}?board=all`, "all"),
          ...(boards.length
            ? [{ type: "sub", label: "One board", icon: <SquareKanban />, contentClassName: "scrollbar-thin max-h-80 w-56 overflow-y-auto", items: boards.map((b) => link(key, b.name, SquareKanban, `${base}?board=${b.id}`, `board-${b.slug}`)) } satisfies MenuAction]
            : []),
          ...page(key, base),
        ];
      }
      case "portal":
        return [
          link(key, "Portal", Globe, allWork ? routes.portalAllWork(slug) : routes.workspacePortal(slug), "portal"),
          link(key, "Booking form", ClipboardPen, routes.workspaceBooking(slug), "booking"),
          ...(canManageWorkspace(ws.permissions) ? [link(key, "Edit the booking form", PencilRuler, routes.bookFormEditor(slug), "editor")] : []),
          { type: "separator" },
          { type: "item", label: "Copy portal link", icon: <Link2 />, onSelect: () => void copy(routes.workspacePortal(slug), "Portal link copied"), testId: "nav-menu-portal-copy-portal" },
          { type: "item", label: "Copy booking link", icon: <Link2 />, onSelect: () => void copy(routes.workspaceBooking(slug), "Booking link copied"), testId: "nav-menu-portal-copy-booking" },
          ...page(key, routes.book(slug)),
        ];
    }
  };
}

export function Sidebar(props: { variant?: "drawer"; onNavigate?: () => void } = {}) {
  return (
    <SidebarActionsHost>
      <SidebarBody {...props} />
    </SidebarActionsHost>
  );
}

function SidebarBody({ variant, onNavigate }: { variant?: "drawer"; onNavigate?: () => void } = {}) {
  const ws = useWorkspace();
  const drawer = variant === "drawer";
  const { user } = useAuth();
  const realPathname = usePathname();
  // The sidebar points where the last click was aiming; the router arriving
  // anywhere at all retires the claim, including a back button going somewhere
  // else entirely.
  const navPending = useUiStore((s) => s.navPending);
  const setNavPending = useUiStore((s) => s.setNavPending);
  React.useEffect(() => setNavPending(null), [realPathname, setNavPending]);
  const pathname = navPending ?? realPathname;
  const searchParams = useSearchParams();
  // A drawer is always the full sidebar, whatever the desktop preference says.
  // Their own choice, or the window being too narrow to hold it open. The
  // second is never written back: resizing a window is not a preference, and a
  // phone must not decide what the desktop remembers.
  const preferCollapsed = useUiStore((s) => s.sidebarCollapsed);
  const autoCollapsed = useAutoCollapseSidebar();
  const collapsed = (preferCollapsed || autoCollapsed) && !drawer;
  const setCommandPaletteOpen = useUiStore((s) => s.setCommandPaletteOpen);
  const unread = useUnreadCounts(user?.id ?? "");
  const sidebar = useSidebarActions();
  const quickLinks = useNavQuickLinks(onNavigate);
  const trackers = useTrackers();
  const docs = useDocs();

  const sidebarWidth = useUiStore((s) => s.sidebarWidth);
  const [resizing, setResizing] = React.useState(false);

  const trackersForTeamOf = (teamId: string) => (trackers.data ?? []).filter((t) => t.teamId === teamId);
  const docsForTeam = (teamId: string) => (docs.data ?? []).filter((d) => d.teamId === teamId).sort((a, b) => a.title.localeCompare(b.title));
  const accessibleBoards = ws.boards.filter((b) => canViewBoard(ws.permissions, b));
  const visibleBoards = accessibleBoards.filter((b) => b.archivedAt === null);
  const favouriteBoards = visibleBoards.filter((b) => ws.isFavourite(b.id));
  // Starred tasks are not listed here, where they would pile up: one link to
  // My Work's Starred tab, counting this workspace's.
  const starred = useStarredIds(ws.currentUser.id);
  const starredHere = starred.data ? [...starred.data.values()].filter((boardId) => visibleBoards.some((b) => b.id === boardId)).length : 0;
  const allTeams = ws.teams.filter((t) => t.archivedAt === null);
  // The Admin team is the app's own, not one of the teams the work is divided
  // between, so it is not listed with them: it has a place of its own under the
  // primary items, shown to whoever can see what is in it.
  const adminTeam = allTeams.find((t) => t.system === "ADMIN") ?? null;
  const teams = allTeams.filter((t) => t !== adminTeam);
  const adminBoards = adminTeam ? ws.boardsForTeam(adminTeam.id).filter((b) => canViewBoard(ws.permissions, b)) : [];
  const adminTrackers = adminTeam ? trackersForTeamOf(adminTeam.id) : [];
  const adminDocs = adminTeam ? docsForTeam(adminTeam.id) : [];
  const hasTeam = (b: Board) => !!b.teamId && allTeams.some((t) => t.id === b.teamId);
  const boardsWithoutTeam = visibleBoards.filter((b) => !hasTeam(b));
  const archivedWithoutTeam = accessibleBoards.filter((b) => b.archivedAt !== null && !hasTeam(b));
  const activeBoardSlug = pathname.includes("/boards/") ? pathname.split("/boards/")[1]?.split("/")[0] : null;
  // One entry is selected for the board on screen, the one it was opened from.
  // From Favourites, the team tree neither opens to it nor highlights it; from
  // anywhere else — its team, a link, search — it is found in its team and the
  // Favourites entry is left unselected.
  const favouriteOpen = useUiStore((s) => s.favouriteOpen);
  const setFavouriteOpen = useUiStore((s) => s.setFavouriteOpen);
  const treeBoardSlug = favouriteOpen !== null && favouriteOpen === activeBoardSlug ? null : activeBoardSlug;
  React.useEffect(() => {
    if (favouriteOpen !== null && favouriteOpen !== activeBoardSlug) setFavouriteOpen(null);
  }, [favouriteOpen, activeBoardSlug, setFavouriteOpen]);
  const activeTrackerId = pathname.includes("/spreadsheets/") ? pathname.split("/spreadsheets/")[1]?.split("/")[0] : null;
  const activeDocId = pathname.includes("/docs/") ? pathname.split("/docs/")[1]?.split("/")[0] : null;
  const trackersForTeam = trackersForTeamOf;
  const activeTeamId = pathname.includes("/teams/") ? pathname.split("/teams/")[1]?.split("/")[0] : null;
  const isActivePath = (path: string) => pathname === path;
  // Automations at work somewhere the person is not looking. The board they
  // are on shows its own in its header; this is for every other board, and for
  // every page that is not a board at all.
  const automationActivity = useAutomationActivity();
  const automationsBusyElsewhere = [...automationActivity].some((boardId) => ws.boardById(boardId)?.slug !== activeBoardSlug);

  const portalActive = isActivePath(routes.book(ws.slug));

  const canAddNew = canCreateTeam(ws.permissions) || canCreateBoard(ws.permissions) || canEditTrackers(ws.permissions) || canEditDocs(ws.permissions);
  return (
    <>
    {/* The sidebar rounds its corners and clips to them, so the edge you grab
        cannot live inside it: it sits in this wrapper instead, over the gap
        between the sidebar and the page. */}
    <div
      style={collapsed || drawer ? undefined : { width: sidebarWidth }}
      className={cn("relative flex h-full shrink-0", !resizing && !drawer && "transition-[width] duration-150", collapsed && "w-14", drawer && "w-full")}
    >
    <aside
      data-collapsed={collapsed}
      className="flex h-full w-full flex-col overflow-hidden rounded-2xl bg-sidebar text-sidebar-foreground shadow-sm"
      data-testid={drawer ? "sidebar-drawer" : "sidebar"}
      // Picking something in the drawer should put it away; Escape too.
      onClick={drawer ? (event) => { if ((event.target as HTMLElement).closest("a[href]")) onNavigate?.(); } : undefined}
      onKeyDown={drawer ? (event) => { if (event.key === "Escape") onNavigate?.(); } : undefined}
    >
      {/* The logo goes home, as a logo does; About is in Settings. Which
          workspace this is sits under it, and switches to the others. */}
      <div className={cn("flex h-14 shrink-0 items-center px-3", collapsed && "justify-center px-0")}>
        <div className={cn("flex w-full items-center gap-2", collapsed && "w-auto justify-center")}>
          <SimpleTooltip label="Home" side="right">
            <Link
              href={routes.workspace(ws.slug)}
              aria-label="Home"
              className={cn("flex min-w-0 items-center rounded-md focus-visible:outline-2 focus-visible:outline-ring", !collapsed && "ml-2")}
              data-testid="sidebar-home-logo"
            >
              {collapsed ? <BrandMark className="size-8 rounded-xl shadow-xs" /> : <BrandLogo className="h-6" />}
            </Link>
          </SimpleTooltip>
          {!collapsed && (
            <SimpleTooltip label="Search (Ctrl/⌘ F)" side="bottom">
              <button
                type="button"
                onClick={() => setCommandPaletteOpen(true)}
                aria-label="Search"
                aria-keyshortcuts="Control+F Meta+F"
                className="ml-auto rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
                data-testid="sidebar-search"
              >
                <Search className="size-4" />
              </button>
            </SimpleTooltip>
          )}
        </div>
      </div>
      {!collapsed && (
        <div className="shrink-0 px-2 pb-2">
          <SidebarWorkspaceSwitcher />
        </div>
      )}

      <nav className="scrollbar-thin flex-1 overflow-y-auto px-2 pt-1 pb-3" aria-label="Workspace navigation">
        <ul className="space-y-1">
          {/* Folded up, search is the first icon under the mark; open, it sits in the header. */}
          {collapsed && (
            <li>
              <SimpleTooltip label="Search (Ctrl/⌘ F)" side="right">
                <button
                  type="button"
                  onClick={() => setCommandPaletteOpen(true)}
                  aria-label="Search"
                  aria-keyshortcuts="Control+F Meta+F"
                  className={cn("group", primaryNavClasses(false), "justify-center px-0")}
                  data-testid="sidebar-search"
                >
                  <PrimaryIcon icon={Search} active={false} />
                </button>
              </SimpleTooltip>
            </li>
          )}
          <NavItem href={routes.workspace(ws.slug)} icon={Home} label="Home" active={isActivePath(routes.workspace(ws.slug))} collapsed={collapsed} actions={quickLinks("home")} />
          <NavItem href={routes.myWork(ws.slug)} icon={ListTodo} label="My Work" active={isActivePath(routes.myWork(ws.slug))} collapsed={collapsed} actions={quickLinks("my-work")} />
          <NavItem
            href={routes.inbox(ws.slug)}
            icon={Inbox}
            label="Inbox"
            active={isActivePath(routes.inbox(ws.slug))}
            collapsed={collapsed}
            badges={unread}
            actions={quickLinks("inbox")}
          />
          <NavItem href={routes.dashboard(ws.slug)} icon={LayoutDashboard} label="Dashboard" active={isActivePath(routes.dashboard(ws.slug))} collapsed={collapsed} actions={quickLinks("dashboard")} />
          <NavItem href={routes.calendar(ws.slug)} icon={CalendarDays} label="Calendar" active={isActivePath(routes.calendar(ws.slug))} collapsed={collapsed} actions={quickLinks("calendar")} />
          <NavItem
            href={routes.automations(ws.slug)}
            icon={Zap}
            label="Automations"
            active={isActivePath(routes.automations(ws.slug))}
            collapsed={collapsed}
            busy={automationsBusyElsewhere}
            actions={quickLinks("automations")}
          />
          {ws.workspace.showPortalMenu !== false && (
          <li>
            <RowMenu label="Options for Portal and Booking" actions={quickLinks("portal")} hideButton={collapsed}>
            <SimpleTooltip label="Portal and Booking" side="right" disabled={!collapsed}>
              <ContextActions actions={[]}>
              <Link
                href={routes.book(ws.slug)}
                aria-label="Portal and Booking"
                onClick={onNavigate}
                className={cn("group", primaryNavClasses(portalActive), collapsed && "justify-center px-0")}
                data-testid="sidebar-book-task"
              >
                <PrimaryIcon icon={ClipboardPen} active={portalActive} />
                {!collapsed && <span className="flex-1 text-left">Portal and Booking</span>}
              </Link>
              </ContextActions>
            </SimpleTooltip>
            </RowMenu>
          </li>
          )}
        </ul>
        {/* A hairline under the main menu: the workspace's own pages above, its teams and boards below. */}
        <div aria-hidden className={cn("my-2 h-px bg-sidebar-border/80", collapsed ? "mx-2" : "mx-2.5")} data-testid="sidebar-main-rule" />

        {/* Adding a team, board, spreadsheet or doc, first under the main menu. */}
        {!collapsed && canAddNew && (
          <div className="mb-1">
            <AddNewMenu sidebar={sidebar}>
              <button type="button" className={subtleButtonClasses} data-testid="sidebar-add-new">
                <Plus className="size-3.5" /> Add new
                <ChevronRight className="ml-auto size-3.5" />
              </button>
            </AddNewMenu>
          </div>
        )}

        {adminTeam && (adminBoards.length > 0 || adminTrackers.length > 0 || adminDocs.length > 0) && (
          <AdminNode
            team={adminTeam}
            boards={adminBoards}
            trackers={adminTrackers}
            docs={adminDocs}
            collapsed={collapsed}
            activeBoardSlug={treeBoardSlug}
            activeTrackerId={activeTrackerId}
            activeDocId={activeDocId}
            activeTeam={activeTeamId === adminTeam.id}
          />
        )}

        {/* Favourites are on Home for now: kept here, not shown (SHOW_FAVOURITES). */}
        {SHOW_FAVOURITES && (
        <Section title="Favourites" icon={Star} collapsed={collapsed} storeKey="favourites">
          {favouriteBoards.length === 0 && starredHere === 0 ? (
            !collapsed && <p className="px-2 py-1 text-2xs text-muted-foreground">Star a board to pin it here.</p>
          ) : (
            favouriteBoards.map((board) => (
              <BoardLink key={board.id} board={board} href={ws.boardPath(board)} active={favouriteOpen === board.slug && activeBoardSlug === board.slug} collapsed={collapsed} fromFavourites />
            ))
          )}
          {starredHere > 0 && (
            <li>
              <SimpleTooltip label={`Starred tasks · ${starredHere}`} side="right" disabled={!collapsed}>
                <Link href={`${routes.myWork(ws.slug)}?tab=starred`} className={cn(navItemClasses(false), "h-8 font-normal", collapsed ? "justify-center px-0" : "pr-2")} data-testid="sidebar-starred-tasks">
                  <Star className="size-3.5 shrink-0 fill-amber-400 text-amber-400" />
                  {!collapsed && (
                    <>
                      <span className="min-w-0 flex-1 truncate">Starred tasks</span>
                      <span className="text-2xs text-muted-foreground tabular">{starredHere}</span>
                    </>
                  )}
                </Link>
              </SimpleTooltip>
            </li>
          )}
        </Section>
        )}

        <div className="mt-3">
          <ul className={collapsed ? "space-y-1" : "space-y-1.5"}>
            {teams.map((team) => (
              <TeamNode
                key={team.id}
                team={team}
                boards={ws.boardsForTeam(team.id).filter((b) => canViewBoard(ws.permissions, b))}
                trackers={trackersForTeam(team.id)}
                docs={docsForTeam(team.id)}
                archivedBoards={accessibleBoards.filter((b) => b.archivedAt !== null && b.teamId === team.id)}
                collapsed={collapsed}
                activeBoardSlug={treeBoardSlug}
                activeTrackerId={activeTrackerId}
                activeDocId={activeDocId}
                activeTeam={activeTeamId === team.id}
                searchView={searchParams.get("view")}
              />
            ))}
          </ul>
          {(boardsWithoutTeam.length > 0 || archivedWithoutTeam.length > 0) && (
            <div className="mt-2">
              {!collapsed && <p className="label-quiet px-2.5 pt-2 pb-1">Other boards</p>}
              <ul className="space-y-0.5">
                {boardsWithoutTeam.map((board) => (
                  <BoardLink key={board.id} board={board} href={ws.boardPath(board)} active={treeBoardSlug === board.slug} collapsed={collapsed} />
                ))}
                {!collapsed && <ArchivedFolder boards={archivedWithoutTeam} activeBoardSlug={treeBoardSlug} />}
              </ul>
            </div>
          )}
        </div>
      </nav>

      <div className="shrink-0 border-t border-sidebar-border/70 p-2">
        <ul className="space-y-1">
          {canManageMembers(ws.permissions) && (
            <li>
              <SimpleTooltip label="Invite members" side="right" disabled={!collapsed}>
                <button type="button" onClick={() => sidebar.invite()} aria-label="Invite members" className={cn(navItemClasses(false), collapsed && "justify-center px-0")}>
                  <UserPlus className="size-4 shrink-0" />
                  {!collapsed && <span>Invite Members</span>}
                </button>
              </SimpleTooltip>
            </li>
          )}
        </ul>
        <div className="mt-1">
          <UserMenu collapsed={collapsed} />
        </div>
      </div>

    </aside>
      {!drawer && <SidebarResizeHandle collapsed={collapsed} onResizing={setResizing} />}
    </div>
    </>
  );
}

/**
 * The dialogs the sidebar's rows open (new board, tracker, doc and team, a
 * board's settings, share and delete, a team's settings, archive and delete,
 * invite), with the actions that open them. The desktop sidebar sits inside
 * one; so does a phone's Browse page, which offers the same menus.
 */
export function SidebarActionsHost({ children }: { children: React.ReactNode }) {
  const ws = useWorkspace();
  const pathname = usePathname();
  const router = useRouter();
  const services = useServices();
  const queryClient = useQueryClient();
  const activeDocId = pathname.includes("/docs/") ? pathname.split("/docs/")[1]?.split("/")[0] : null;
  const [createBoardOpen, setCreateBoardOpen] = React.useState(false);
  const [createBoardTeamId, setCreateBoardTeamId] = React.useState<string | null>(null);
  const [createTeamOpen, setCreateTeamOpen] = React.useState(false);
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [boardSettings, setBoardSettings] = React.useState<{ board: Board; section: BoardSettingsSection } | null>(null);
  const [createTrackerTeamId, setCreateTrackerTeamId] = React.useState<string | null>(null);
  const [createTrackerOpen, setCreateTrackerOpen] = React.useState(false);
  const [deletingTracker, setDeletingTracker] = React.useState<Tracker | null>(null);
  const trackers = useTrackers();
  const [createDocTeamId, setCreateDocTeamId] = React.useState<string | null>(null);
  const [createDocOpen, setCreateDocOpen] = React.useState(false);
  const [deletingDoc, setDeletingDoc] = React.useState<DocSummary | null>(null);
  const docMutations = useDocMutations();
  const [deletingBoard, setDeletingBoard] = React.useState<Board | null>(null);
  const [sharingBoard, setSharingBoard] = React.useState<Board | null>(null);
  const [editingTeam, setEditingTeam] = React.useState<{ team: Team; section?: TeamSettingsSection } | null>(null);
  const [archivingTeam, setArchivingTeam] = React.useState<Team | null>(null);
  const [deletingTeam, setDeletingTeam] = React.useState<Team | null>(null);

  const archiveTeam = useMutation({
    mutationFn: (team: Team) => services.workspace.archiveTeam(team.id, true),
    onSuccess: async (team) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.workspaceContext(ws.workspace.id) });
      toast.success(`${team.name} archived`, { description: "Restore it from Settings → Teams." });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not archive team"),
  });

  const deleteTeam = useMutation({
    mutationFn: ({ team, withBoards }: { team: Team; withBoards: boolean }) => services.workspace.deleteTeam(team.id, { deleteBoards: withBoards }),
    onSuccess: async (result, { team }) => {
      // Whatever page the team's work was on has just gone: step back to Home
      // rather than leave the person looking at a board that no longer exists.
      const wasHere = pathname.includes(`/teams/${team.id}`) || ws.boardsForTeam(team.id).some((b) => pathname.endsWith(`/boards/${b.slug}`));
      await ws.refresh();
      await queryClient.invalidateQueries({ queryKey: queryKeys.trackers(ws.workspace.id) });
      setDeletingTeam(null);
      if (wasHere) router.push(routes.workspace(ws.slug));
      toast.success(`${team.name} deleted`, {
        description: result.deletedBoards > 0 ? `${pluralize(result.deletedBoards, "board")} went with it.` : "Its boards are still here, without a team.",
      });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not delete team"),
  });

  const sidebarActions = React.useMemo<SidebarActions>(
    () => ({
      newBoard: () => setCreateBoardOpen(true),
      newTeam: () => setCreateTeamOpen(true),
      invite: () => setInviteOpen(true),
      openBoardSettings: (board, section) => setBoardSettings({ board, section }),
      openBoardShare: (board) => setSharingBoard(board),
      requestDeleteBoard: (board) => setDeletingBoard(board),
      newBoardInTeam: (teamId) => {
        setCreateBoardTeamId(teamId);
        setCreateBoardOpen(true);
      },
      newTrackerInTeam: (teamId) => {
        setCreateTrackerTeamId(teamId);
        setCreateTrackerOpen(true);
      },
      requestDeleteTracker: (tracker) => setDeletingTracker(tracker),
      newDocInTeam: (teamId) => {
        setCreateDocTeamId(teamId);
        setCreateDocOpen(true);
      },
      requestDeleteDoc: (doc) => setDeletingDoc(doc),
      editTeam: (team, section) => setEditingTeam({ team, section }),
      archiveTeam: (team) => setArchivingTeam(team),
      deleteTeam: (team) => setDeletingTeam(team),
    }),
    [],
  );

  // Keep the settings dialog's board fresh after renames/moves.
  const settingsBoard = boardSettings ? (ws.boardById(boardSettings.board.id) ?? null) : null;

  return (
    <SidebarActionsContext.Provider value={sidebarActions}>
      {children}
      <CreateBoardDialog
        open={createBoardOpen}
        onOpenChange={(open) => {
          setCreateBoardOpen(open);
          if (!open) setCreateBoardTeamId(null);
        }}
        defaultTeamId={createBoardTeamId}
      />
      <CreateTrackerDialog open={createTrackerOpen} onOpenChange={setCreateTrackerOpen} defaultTeamId={createTrackerTeamId} />
      <DeleteTrackerDialog tracker={deletingTracker} onOpenChange={(open) => !open && setDeletingTracker(null)} />
      <CreateDocDialog key={createDocOpen ? `open:${createDocTeamId ?? ""}` : "closed"} open={createDocOpen} onOpenChange={setCreateDocOpen} defaultTeamId={createDocTeamId} />
      <ConfirmDialog
        open={deletingDoc !== null}
        onOpenChange={(open) => !open && setDeletingDoc(null)}
        title={`Delete “${deletingDoc?.title}”?`}
        description="This deletes the doc for everyone. It cannot be brought back."
        confirmLabel="Delete doc"
        destructive
        onConfirm={async () => {
          if (!deletingDoc) return;
          await docMutations.remove.mutateAsync(deletingDoc);
          if (activeDocId === deletingDoc.id) router.push(routes.docs(ws.slug));
        }}
      />
      <CreateTeamDialog open={createTeamOpen} onOpenChange={setCreateTeamOpen} />
      <CreateTeamDialog open={editingTeam !== null} onOpenChange={(open) => !open && setEditingTeam(null)} team={editingTeam?.team ?? null} section={editingTeam?.section} />
      <InviteMemberDialog open={inviteOpen} onOpenChange={setInviteOpen} />
      {settingsBoard && boardSettings && (
        <BoardSettingsDialog
          board={settingsBoard}
          section={boardSettings.section}
          onSectionChange={(section) => setBoardSettings(section ? { board: settingsBoard, section } : null)}
          onRequestDelete={() => {
            setBoardSettings(null);
            setDeletingBoard(settingsBoard);
          }}
        />
      )}
      {deletingBoard && <SidebarDeleteBoard board={deletingBoard} onClose={() => setDeletingBoard(null)} />}
      {sharingBoard && <ShareBoardDialog board={sharingBoard} open onOpenChange={(open) => !open && setSharingBoard(null)} />}
      <ConfirmDialog
        open={archivingTeam !== null}
        onOpenChange={(open) => !open && setArchivingTeam(null)}
        title={`Archive ${archivingTeam?.name ?? "team"}?`}
        description="The team is hidden from the sidebar. Its boards stay available and can be reassigned. You can restore it from Settings → Teams."
        confirmLabel="Archive team"
        onConfirm={async () => {
          if (archivingTeam) await archiveTeam.mutateAsync(archivingTeam);
        }}
      />
      <DeleteTeamDialog
        team={deletingTeam}
        boardCount={deletingTeam ? ws.boards.filter((b) => b.teamId === deletingTeam.id && !b.system).length : 0}
        trackerCount={deletingTeam ? (trackers.data ?? []).filter((t) => t.teamId === deletingTeam.id).length : 0}
        busy={deleteTeam.isPending}
        onOpenChange={(open) => !open && setDeletingTeam(null)}
        onConfirm={(withBoards) => deletingTeam && deleteTeam.mutate({ team: deletingTeam, withBoards })}
      />
    </SidebarActionsContext.Provider>
  );
}

/**
 * A team's menu: open it, copy its link, add a board, tracker or doc to it, its
 * settings, members, colour and icon and who can see and edit it, archive and
 * delete. The sidebar adds what to show under the team; a phone's Browse page
 * uses it as it is.
 */
export function useTeamMenuActions(team: Team, extra: MenuAction[] = []): MenuAction[] {
  const ws = useWorkspace();
  const router = useRouter();
  const sidebar = useSidebarActions();
  const manage = canManageTeam(ws.permissions, team.id);
  const quick = useTeamQuickActions(team);
  return [
    { type: "item", label: "Open team", icon: <Users />, onSelect: () => router.push(routes.team(ws.slug, team.id)) },
    ...quick.open,
    ...(canCreateBoard(ws.permissions) || canEditTrackers(ws.permissions) || canEditDocs(ws.permissions)
      ? [
          {
            type: "sub",
            label: "Add new",
            icon: <Plus />,
            items: [
              ...(canCreateBoard(ws.permissions) ? [{ type: "item", label: "Board", icon: <SquareKanban />, onSelect: () => sidebar.newBoardInTeam(team.id) } satisfies MenuAction] : []),
              ...(canEditTrackers(ws.permissions) ? [{ type: "item", label: "Spreadsheet", icon: <FileSpreadsheet />, onSelect: () => sidebar.newTrackerInTeam(team.id) } satisfies MenuAction] : []),
              ...(canEditDocs(ws.permissions) ? [{ type: "item", label: "Doc", icon: <FileText />, onSelect: () => sidebar.newDocInTeam(team.id) } satisfies MenuAction] : []),
            ],
          } satisfies MenuAction,
        ]
      : []),
    { type: "separator" },
    { type: "item", label: "Team settings", icon: <Settings2 />, disabled: !manage, onSelect: () => sidebar.editTeam(team) },
    ...quick.manage,
    ...extra,
    ...(manage && !team.system
      ? [
          { type: "separator" } satisfies MenuAction,
          { type: "item", label: "Archive team", icon: <Archive />, destructive: true, onSelect: () => sidebar.archiveTeam(team) } satisfies MenuAction,
          ...(canDeleteTeam(ws.permissions)
            ? [{ type: "item", label: "Delete team…", icon: <Trash2 />, destructive: true, onSelect: () => sidebar.deleteTeam(team) } satisfies MenuAction]
            : []),
        ]
      : []),
  ];
}

/** Owns the delete flow for a board chosen from a sidebar row. */
function SidebarDeleteBoard({ board, onClose }: { board: Board; onClose: () => void }) {
  const actions = useBoardActions(board);
  return <DeleteBoardDialog board={board} open onOpenChange={(open) => !open && onClose()} onConfirm={() => actions.deleteBoard.mutateAsync().then(() => undefined)} />;
}

/** The board's menu, the same one its own header shows. */
export function useBoardRowActions(board: Board): MenuAction[] {
  const sidebar = useSidebarActions();
  return useBoardMenuActions(board, {
    openSettings: (section) => sidebar.openBoardSettings(board, section),
    // There is no board name to click here, so renaming happens where the field is.
    rename: () => sidebar.openBoardSettings(board, "general"),
    share: () => sidebar.openBoardShare(board),
    requestDelete: () => sidebar.requestDeleteBoard(board),
  });
}

const subtleButtonClasses =
  "flex h-8 w-full items-center gap-2 rounded-xl px-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring";

/**
 * The five pages at the top of the sidebar. They are destinations rather than
 * documents, so they sit apart from the team and board rows below: a taller row,
 * a heavier label, and the icon on a small tinted tile that lights up on the
 * current page. Boards and trackers keep navItemClasses with a bare icon.
 */
/** Which workspace this is, under the logo; opens the others this person can open. */
function SidebarWorkspaceSwitcher() {
  const ws = useWorkspace();
  // Read with the sidebar, not when the menu opens, so every workspace is in it the first time.
  useMyWorkspaces();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex h-9 w-full items-center gap-2 rounded-xl border border-border/70 bg-card px-2.5 text-left text-[13px] font-medium shadow-xs transition-colors hover:bg-sidebar-accent/60 focus-visible:outline-2 focus-visible:outline-ring"
        aria-label={`Workspace: ${ws.workspace.name}`}
        data-testid="sidebar-workspace"
      >
        <span className="min-w-0 flex-1 truncate">{ws.workspace.name}</span>
        <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-(--radix-dropdown-menu-trigger-width) min-w-56">
        <WorkspaceMenuItems />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function primaryNavClasses(active: boolean): string {
  return cn(
    "flex h-10 w-full items-center gap-3 rounded-xl px-2 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-ring",
    active ? "bg-sidebar-accent font-semibold text-foreground" : "font-medium text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
  );
}

/** The tile behind a primary item's icon. `busy` runs a bright segment round its outline. */
function PrimaryIcon({
  icon: Icon,
  active,
  busy = false,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  active: boolean;
  busy?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "relative flex size-7 shrink-0 items-center justify-center rounded-lg transition-colors",
        active ? "bg-accent-soft text-accent-soft-foreground shadow-xs" : "bg-sidebar-accent/70 text-muted-foreground group-hover:text-foreground",
      )}
    >
      <Icon className="size-4" />
      {busy && <AutomationOrbit testId="nav-automations-running" />}
      {children}
    </span>
  );
}

function navItemClasses(active: boolean): string {
  return cn(
    "flex h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-ring",
    active ? "bg-sidebar-accent font-semibold text-foreground" : "font-medium text-sidebar-foreground hover:bg-sidebar-accent/70 hover:text-foreground",
  );
}

function NavItem({
  href,
  icon: Icon,
  label,
  active,
  collapsed,
  badges,
  busy = false,
  actions = [],
}: {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  active: boolean;
  collapsed: boolean;
  /** Loud ones in red, quiet ones in grey; both appear when both are waiting. */
  badges?: UnreadCounts;
  /** Something is happening behind this item right now, and the tile should say so. */
  busy?: boolean;
  /** Its right-click menu: quick links into the page. */
  actions?: MenuAction[];
}) {
  const claim = useNavClaim();
  const loud = badges?.notifications ?? 0;
  const quiet = badges?.updates ?? 0;
  const anything = loud + quiet > 0;
  const spoken = badgeLabel(label, loud, quiet, busy);
  const link = (
      <SimpleTooltip label={spoken} side="right" disabled={!collapsed}>
        <ContextActions actions={collapsed ? actions : []}>
        <Link
          href={href}
          onClick={() => claim(href)}
          aria-current={active ? "page" : undefined}
          aria-busy={busy || undefined}
          // Collapsed, the icon is all that is visible, so the name has to be spoken.
          aria-label={anything || busy || collapsed ? spoken : undefined}
          className={cn("group", primaryNavClasses(active), collapsed && "justify-center px-0")}
        >
          <PrimaryIcon icon={Icon} active={active} busy={busy}>
            {collapsed && anything ? (
              // Off the right edge, level with the middle of the icon: above
              // it they sat under the item over them and read as that one's.
              // Stacked, because side by side they run past the rail and the
              // second one lands under the next icon along.
              <span className="absolute top-1/2 -right-1 flex -translate-y-1/2 flex-col items-center gap-1">
                {/* Small, and far enough apart that their rings clear each
                    other: at 8px with a 2px ring they were two blobs touching. */}
                {loud > 0 && <span className="size-1.5 rounded-full bg-primary ring-1 ring-sidebar" data-testid="badge-dot-notifications" />}
                {quiet > 0 && <span className="size-1.5 rounded-full bg-muted-foreground/70 ring-1 ring-sidebar" data-testid="badge-dot-updates" />}
              </span>
            ) : null}
          </PrimaryIcon>
          {!collapsed && <span className="flex-1 truncate">{label}</span>}
          {!collapsed && anything ? (
            // Out of the way of the "…" while the row is pointed at.
            <span className={cn("flex shrink-0 items-center gap-1", actions.length > 0 && "group-hover/menu:invisible group-focus-within/menu:invisible")}>
              {loud > 0 && (
                <span className="rounded-full bg-primary px-2 py-0.5 text-2xs font-semibold text-white tabular" data-testid="badge-notifications">
                  {loud}
                </span>
              )}
              {quiet > 0 && (
                <span
                  className="rounded-full bg-surface-strong px-2 py-0.5 text-2xs font-semibold text-muted-foreground tabular"
                  data-testid="badge-updates"
                >
                  {quiet}
                </span>
              )}
            </span>
          ) : null}
        </Link>
        </ContextActions>
      </SimpleTooltip>
  );
  // Open, a "…" on hover opens the same menu as a right-click; folded up, there is room for neither but the right-click.
  return (
    <li>
      {collapsed ? link : (
        <RowMenu label={`Options for ${label}`} actions={actions}>
          {link}
        </RowMenu>
      )}
    </li>
  );
}

/** "Inbox, 3 notifications and 2 updates", "Automations, running" — the badges read out loud. */
function badgeLabel(label: string, loud: number, quiet: number, busy = false): string {
  const parts: string[] = [];
  if (loud > 0) parts.push(`${loud} notification${loud === 1 ? "" : "s"}`);
  if (quiet > 0) parts.push(`${quiet} update${quiet === 1 ? "" : "s"}`);
  if (busy) parts.push("running");
  return parts.length ? `${label}, ${parts.join(" and ")}` : label;
}

function Section({
  title,
  icon: Icon,
  collapsed,
  children,
  storeKey,
}: {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  collapsed: boolean;
  children: React.ReactNode;
  storeKey: "favourites";
}) {
  const expanded = useUiStore((s) => (storeKey === "favourites" ? s.favouritesExpanded : true));
  const toggle = useUiStore((s) => s.toggleFavourites);
  if (collapsed) {
    return (
      <div className="mt-3 border-t border-sidebar-border pt-2">
        <ul className="space-y-0.5">{children}</ul>
      </div>
    );
  }
  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={expanded}
        className="label-quiet flex h-8 w-full items-center gap-2 rounded-xl px-2.5 transition-colors hover:bg-sidebar-accent/70 hover:text-foreground"
      >
        <Icon className="size-3.5" />
        <span className="flex-1 text-left">{title}</span>
        {expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
      </button>
      {expanded && <ul className="mt-0.5 space-y-0.5">{children}</ul>}
    </div>
  );
}

function BoardLink({
  board,
  href,
  active,
  collapsed,
  nested,
  archived,
  fromFavourites = false,
}: {
  board: Board;
  href: string;
  active: boolean;
  collapsed: boolean;
  nested?: boolean;
  archived?: boolean;
  /** The entry under Favourites, whose board is then selected there alone. */
  fromFavourites?: boolean;
}) {
  const actions = useBoardRowActions(board);
  const claim = useNavClaim();
  const setFavouriteOpen = useUiStore((s) => s.setFavouriteOpen);
  const link = (
      <SimpleTooltip label={archived ? `${board.name} (archived)` : board.name} side="right" disabled={!collapsed}>
        <Link
          href={href}
          onClick={() => {
            // Before the claim, which flushes: the first render aiming at the
            // board must already know where it was opened from, or the team
            // tree opens to it in that render.
            setFavouriteOpen(fromFavourites ? board.slug : null);
            claim(href);
          }}
          aria-current={active ? "page" : undefined}
          className={cn(
            navItemClasses(active),
            "h-8 font-normal",
            // Archived rows keep room for the "…"; the others put their count there, and the "…" takes its place on hover.
            collapsed ? "justify-center px-0" : archived ? "pr-7" : "pr-1.5",
            nested && !collapsed && "pl-2",
            archived && "text-muted-foreground italic",
          )}
        >
          {archived ? (
            <Archive className="size-3.5 shrink-0 text-muted-foreground/60" />
          ) : (
            <SquareKanban className={cn("size-3.5 shrink-0", active ? "text-foreground" : "text-muted-foreground/70")} />
          )}
          {!collapsed && <span className="truncate">{board.name}</span>}
          {!collapsed && !archived && (
            // Gives way only where the "…" shows: on hover, while its menu is open, or with the "…" itself
            // focused from the keyboard. A board just clicked keeps focus on its link, and keeps its count.
            <span className="ml-auto flex min-w-6 shrink-0 justify-end transition-opacity group-hover/menu:opacity-0 group-has-[button:focus-visible]/menu:opacity-0 group-has-[[data-state=open]]/menu:opacity-0">
              <BoardItemCount boardId={board.id} className="bg-sidebar-accent" />
            </span>
          )}
        </Link>
      </SimpleTooltip>
  );
  return (
    <li>
      {collapsed ? (
        link
      ) : (
        <RowMenu label={`Options for ${board.name}`} actions={actions}>
          {link}
        </RowMenu>
      )}
    </li>
  );
}

/** Collapsed-by-default folder listing archived boards; they open read-only with a Restore action. */
function ArchivedFolder({ boards, activeBoardSlug }: { boards: Board[]; activeBoardSlug: string | null | undefined }) {
  const ws = useWorkspace();
  const containsActive = boards.some((b) => b.slug === activeBoardSlug);
  const [open, setOpen] = React.useState(false);
  const expanded = open || containsActive;
  if (boards.length === 0) return null;
  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={expanded}
        className="flex h-8 w-full items-center gap-2 rounded-xl px-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-sidebar-accent/70 hover:text-foreground"
        data-testid="archived-folder"
      >
        {expanded ? <ChevronDown className="size-3.5 shrink-0" /> : <ChevronRight className="size-3.5 shrink-0" />}
        <Archive className="size-3.5 shrink-0" />
        <span className="flex-1 truncate text-left">Archived</span>
        <span className="text-2xs tabular">{boards.length}</span>
      </button>
      {expanded && (
        <ul className="mt-1 ml-[17px] space-y-1 border-l border-sidebar-border/70 pl-2.5">
          {boards.map((board) => (
            <BoardLink key={board.id} board={board} href={ws.boardPath(board)} active={activeBoardSlug === board.slug} collapsed={false} nested archived />
          ))}
        </ul>
      )}
    </li>
  );
}

function TeamNode({
  team,
  boards,
  trackers,
  docs,
  archivedBoards,
  collapsed,
  activeBoardSlug,
  activeTrackerId,
  activeDocId,
  activeTeam,
  searchView,
}: {
  team: Team;
  boards: Board[];
  trackers: Tracker[];
  docs: DocSummary[];
  archivedBoards: Board[];
  collapsed: boolean;
  activeBoardSlug: string | null | undefined;
  activeTrackerId: string | null | undefined;
  activeDocId: string | null | undefined;
  activeTeam: boolean;
  searchView: string | null;
}) {
  const ws = useWorkspace();
  const expandedIds = useUiStore((s) => s.expandedTeamIds);
  const toggleTeam = useUiStore((s) => s.toggleTeam);
  const showCounts = useUiStore((s) => s.showTeamCounts);
  const containsActive = boards.some((b) => b.slug === activeBoardSlug) || archivedBoards.some((b) => b.slug === activeBoardSlug) || trackers.some((t) => t.id === activeTrackerId) || docs.some((d) => d.id === activeDocId);
  const expanded = expandedIds.includes(team.id);
  const setTeamExpanded = useUiStore((s) => s.setTeamExpanded);
  // Opening something from outside the sidebar — a link, search, the home page —
  // unfolds its team once so it can be seen in place. Folding it up again after
  // that sticks: the row keeps the highlight, so nothing is lost.
  const openedKey = containsActive ? `${activeBoardSlug ?? ""}:${activeTrackerId ?? ""}:${activeDocId ?? ""}` : "";
  React.useEffect(() => {
    if (!openedKey) return;
    // Held until the stored preferences have landed. The store hydrates from a
    // parent effect, and a child's effects run first, so writing here on the
    // first mount would persist this session's defaults — including the default
    // sidebar width — over the width the reader had saved. Rehydrating is cheap
    // and idempotent; opening straight onto a board is exactly when this fires.
    void useUiStore.persist.rehydrate()?.then(() => setTeamExpanded(team.id, true));
  }, [openedKey, team.id, setTeamExpanded]);
  const highlighted = activeTeam || (containsActive && !expanded);
  const colors = colorClasses(team.color);
  const shown = useTeamSidebarItems(team.id, trackers, docs, activeTrackerId, activeDocId);

  const teamActions = useTeamMenuActions(team, [shown.menu]);

  if (collapsed) {
    return (
      <li>
        <SimpleTooltip label={team.name} side="right">
          <Link href={routes.team(ws.slug, team.id)} aria-label={team.name} aria-current={activeTeam ? "page" : undefined} className={cn(navItemClasses(highlighted), "justify-center px-0")}>
            <DynamicIcon name={team.icon} className={cn("size-4", colors.text)} />
          </Link>
        </SimpleTooltip>
      </li>
    );
  }

  return (
    <li data-testid="sidebar-team">
      <RowMenu label={`Options for ${team.name}`} actions={teamActions}>
      {/* The tile sits under the menu's icons; the chevron follows the name, clear of the "…" on the right. */}
      <div className={cn("flex h-9 items-center rounded-xl pr-1 pl-2.5 transition-colors", highlighted ? "bg-sidebar-accent" : "hover:bg-sidebar-accent/70")}>
        <Link href={routes.team(ws.slug, team.id)} className="flex min-w-0 items-center gap-2.5 text-[13px] font-semibold">
          {/* The icon on a faint tile of the team's colour, as the Admin team wears it: where each team starts reads at a glance. */}
          <span className="flex size-6 shrink-0 items-center justify-center rounded-[7px]" style={{ background: `color-mix(in oklab, ${colors.hex} 18%, transparent)` }}>
            <DynamicIcon name={team.icon} className={cn("size-3.5", colors.text)} />
          </span>
          <span className="truncate">{team.name}</span>
        </Link>
        <button
          type="button"
          onClick={() => toggleTeam(team.id)}
          aria-expanded={expanded}
          aria-label={`${expanded ? "Collapse" : "Expand"} ${team.name}`}
          className="ml-0.5 flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
          data-testid="sidebar-team-toggle"
        >
          {expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        </button>
        <span className="flex-1" />
        {/* Tasks across the team's boards, in the team's colour; the … takes its place on hover. */}
        {showCounts && <TeamItemCount boardIds={boards.map((b) => b.id)} color={team.color} className="transition-opacity group-hover/menu:opacity-0" />}
      </div>
      </RowMenu>
      {expanded && (
        // A thin solid line in the team's colour runs down from its tile, so the open list visibly belongs to it.
        // A real 1px border: a border snaps to the screen's pixels, a drawn 1px box can smear across two.
        <ul className="mt-1 ml-[21px] space-y-1 border-l pl-2" style={{ borderColor: `color-mix(in oklab, ${colors.hex} 55%, transparent)` }}>
          {boards.length === 0 && trackers.length === 0 && docs.length === 0 && archivedBoards.length === 0 && <li className="py-1 pl-2 text-2xs text-muted-foreground">Nothing here yet</li>}
          {boards.map((board) => (
            <BoardLink
              key={board.id}
              board={board}
              href={ws.boardPath(board, activeBoardSlug === board.slug && searchView ? { view: searchView as never } : undefined)}
              active={activeBoardSlug === board.slug}
              collapsed={false}
              nested
            />
          ))}
          {shown.trackers.map((tracker) => (
            <TrackerLink key={tracker.id} tracker={tracker} active={activeTrackerId === tracker.id} />
          ))}
          {shown.docs.map((doc) => (
            <DocLink key={doc.id} doc={doc} active={activeDocId === doc.id} />
          ))}
          <ArchivedFolder boards={archivedBoards} activeBoardSlug={activeBoardSlug} />
        </ul>
      )}
    </li>
  );
}

/**
 * The Admin team, above the teams.
 *
 * The app made it, it holds the intake (Task Allocation) and anything else only
 * admins should see, and it is not a team the work is divided between, so it
 * sits above the Teams list, under the main menu. It is drawn as a team is, so
 * the two line up, with its icon on a solid tile and an outlined "Admins" tag
 * to set it apart; it starts open, since its few boards are the ones an admin
 * checks first.
 */
function AdminNode({
  team,
  boards,
  trackers,
  docs,
  collapsed,
  activeBoardSlug,
  activeTrackerId,
  activeDocId,
  activeTeam,
}: {
  team: Team;
  boards: Board[];
  trackers: Tracker[];
  docs: DocSummary[];
  collapsed: boolean;
  activeBoardSlug: string | null | undefined;
  activeTrackerId: string | null | undefined;
  activeDocId: string | null | undefined;
  activeTeam: boolean;
}) {
  const ws = useWorkspace();
  const router = useRouter();
  const sidebar = useSidebarActions();
  const manage = canManageTeam(ws.permissions, team.id);
  const colors = colorClasses(team.color);
  // No box around it: a wash and an edge read as "selected". The team's colour
  // still tints the header's hover and active states, through --team.
  const panelStyle = { "--team": colors.hex } as React.CSSProperties;
  const shown = useTeamSidebarItems(team.id, trackers, docs, activeTrackerId, activeDocId);
  // The teams' remembered list of unfolded ids, read the other way round here: Admin starts open, and listed means folded.
  const foldedIds = useUiStore((s) => s.expandedTeamIds);
  const toggleFolded = useUiStore((s) => s.toggleTeam);
  const quick = useTeamQuickActions(team);
  const actions: MenuAction[] = [
    { type: "item", label: "Open team", icon: <Users />, onSelect: () => router.push(routes.team(ws.slug, team.id)) },
    ...quick.open,
    ...(canCreateBoard(ws.permissions) || canEditTrackers(ws.permissions) || canEditDocs(ws.permissions)
      ? [
          {
            type: "sub",
            label: "Add new",
            icon: <Plus />,
            items: [
              ...(canCreateBoard(ws.permissions) ? [{ type: "item", label: "Board", icon: <SquareKanban />, onSelect: () => sidebar.newBoardInTeam(team.id) } satisfies MenuAction] : []),
              ...(canEditTrackers(ws.permissions) ? [{ type: "item", label: "Spreadsheet", icon: <FileSpreadsheet />, onSelect: () => sidebar.newTrackerInTeam(team.id) } satisfies MenuAction] : []),
              ...(canEditDocs(ws.permissions) ? [{ type: "item", label: "Doc", icon: <FileText />, onSelect: () => sidebar.newDocInTeam(team.id) } satisfies MenuAction] : []),
            ],
          } satisfies MenuAction,
        ]
      : []),
    { type: "separator" },
    { type: "item", label: "Team settings", icon: <Settings2 />, disabled: !manage, onSelect: () => sidebar.editTeam(team) },
    ...quick.manage,
    shown.menu,
  ];

  if (collapsed) {
    return (
      <div className="space-y-0.5" style={panelStyle} data-testid="sidebar-admin">
        <SimpleTooltip label={team.name} side="right">
          <Link href={routes.team(ws.slug, team.id)} aria-label={team.name} aria-current={activeTeam ? "page" : undefined} className={cn(navItemClasses(activeTeam), "justify-center px-0")}>
            <span className={cn("flex size-6 items-center justify-center rounded-md", colors.solid)}>
              <DynamicIcon name={team.icon} className="size-3.5" />
            </span>
          </Link>
        </SimpleTooltip>
        <ul className="space-y-0.5">
          {boards.map((board) => (
            <BoardLink key={board.id} board={board} href={ws.boardPath(board)} active={activeBoardSlug === board.slug} collapsed />
          ))}
        </ul>
      </div>
    );
  }

  // Drawn as a team is (row, chevron, its list on the same indented line) so it
  // lines up with the teams below; an outlined "Admins" tag says who it is for.
  // Open unless folded: its few boards are the ones an admin checks first.
  const expanded = !foldedIds.includes(team.id);
  return (
    <section style={panelStyle} aria-label={team.name} data-testid="sidebar-admin">
      <RowMenu label={`Options for ${team.name}`} actions={actions}>
        <div className={cn("flex h-9 items-center rounded-xl pr-1 pl-2.5 transition-colors", activeTeam ? "bg-sidebar-accent" : "hover:bg-sidebar-accent/70")}>
          <Link href={routes.team(ws.slug, team.id)} aria-current={activeTeam ? "page" : undefined} className="flex min-w-0 items-center gap-2.5 text-[13px] font-semibold">
            <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-[7px]", colors.solid)}>
              <DynamicIcon name={team.icon} className="size-3.5" />
            </span>
            <span className="truncate">{team.name}</span>
          </Link>
          <button
            type="button"
            onClick={() => toggleFolded(team.id)}
            aria-expanded={expanded}
            aria-label={`${expanded ? "Collapse" : "Expand"} ${team.name}`}
            className="ml-0.5 flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
            data-testid="sidebar-admin-toggle"
          >
            {expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
          </button>
          <span className="flex-1" />
          {/* The "…" takes its place on hover. */}
          <span
            className={cn("shrink-0 rounded-full border px-1.5 text-[10px] leading-4 font-semibold transition-opacity group-hover/menu:opacity-0", colors.text)}
            style={{ borderColor: `color-mix(in oklab, ${colors.hex} 45%, transparent)` }}
            data-testid="sidebar-admin-tag"
          >
            Admins
          </span>
        </div>
      </RowMenu>
      {expanded && (
        <ul className="mt-1 ml-[21px] space-y-1 border-l pl-2" style={{ borderColor: `color-mix(in oklab, ${colors.hex} 55%, transparent)` }}>
          {boards.map((board) => (
            <BoardLink key={board.id} board={board} href={ws.boardPath(board)} active={activeBoardSlug === board.slug} collapsed={false} nested />
          ))}
          {shown.trackers.map((tracker) => (
            <TrackerLink key={tracker.id} tracker={tracker} active={activeTrackerId === tracker.id} />
          ))}
          {shown.docs.map((doc) => (
            <DocLink key={doc.id} doc={doc} active={activeDocId === doc.id} />
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * A team's shortcuts, as a board's menu has them: open it in a new tab, copy
 * its link, and for whoever manages it, straight to its members or its access,
 * and its colour and icon changed in place. The built-in Admin team has no
 * access settings of its own.
 */
function useTeamQuickActions(team: Team): { open: MenuAction[]; manage: MenuAction[] } {
  const ws = useWorkspace();
  const services = useServices();
  const queryClient = useQueryClient();
  const sidebar = useSidebarActions();
  const manage = canManageTeam(ws.permissions, team.id);
  const update = useMutation({
    mutationFn: (patch: { color?: Team["color"]; icon?: string }) => services.workspace.updateTeam(team.id, patch),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.workspaceContext(ws.workspace.id) }),
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not save the team"),
  });
  const url = () => `${window.location.origin}${routes.team(ws.slug, team.id)}`;
  const open: MenuAction[] = [
    { type: "item", label: "Open in new tab", icon: <ExternalLink />, onSelect: () => window.open(url(), "_blank", "noopener"), testId: "team-menu-new-tab" },
    {
      type: "item",
      label: "Copy link",
      icon: <Link2 />,
      onSelect: () => {
        navigator.clipboard.writeText(url()).then(
          () => toast.success("Link copied"),
          () => toast.error("Could not copy the link"),
        );
      },
      testId: "team-menu-copy-link",
    },
  ];
  const manageItems: MenuAction[] = [
    { type: "item", label: "Members", icon: <UserPlus />, disabled: !manage, onSelect: () => sidebar.editTeam(team, "members"), testId: "team-menu-members" },
    ...(team.system
      ? []
      : [{ type: "item", label: "Who can see and edit", icon: <Eye />, disabled: !canEditTeamAccess(ws.permissions), onSelect: () => sidebar.editTeam(team, "access"), testId: "team-menu-access" } satisfies MenuAction]),
    {
      type: "sub",
      label: "Colour & icon",
      icon: <Palette />,
      disabled: !manage,
      contentClassName: "w-72 space-y-3 p-3",
      content: (
        <>
          <ColorPicker value={team.color} onChange={(color) => update.mutate({ color })} />
          <IconPicker value={team.icon} onChange={(icon) => update.mutate({ icon })} />
        </>
      ),
    },
  ];
  return { open, manage: manageItems };
}

/**
 * What a team lists in the sidebar for this reader: boards always, trackers and
 * docs unless switched off in the team's menu (kept on this device, like which
 * teams are open). The one open now stays listed, so the reader can see where
 * they are. The team page always lists everything.
 */
function useTeamSidebarItems(teamId: string, trackers: Tracker[], docs: DocSummary[], activeTrackerId: string | null | undefined, activeDocId: string | null | undefined) {
  const hidden = useUiStore((s) => s.teamHiddenKinds[teamId]);
  const toggle = useUiStore((s) => s.toggleTeamKind);
  const hides = (kind: SidebarTeamKind) => hidden?.includes(kind) ?? false;
  const shownTrackers = hides("trackers") ? trackers.filter((t) => t.id === activeTrackerId) : trackers;
  const shownDocs = hides("docs") ? docs.filter((d) => d.id === activeDocId) : docs;
  const tick = (kind: SidebarTeamKind, label: string): MenuAction => ({
    type: "item",
    label,
    icon: hides(kind) ? <span aria-hidden className="size-4" /> : <Check />,
    keepOpen: true,
    onSelect: () => toggle(teamId, kind),
    testId: `team-show-${kind}`,
  });
  const menu: MenuAction = {
    type: "sub",
    label: "Show in sidebar",
    icon: <Eye />,
    items: [{ type: "item", label: "Boards", icon: <Check />, disabled: true, onSelect: () => {} }, tick("trackers", "Spreadsheets"), tick("docs", "Docs")],
  };
  return { trackers: shownTrackers, docs: shownDocs, menu };
}

/** A team's doc, shown after its boards and trackers, wearing its own emoji if it has one. */
function DocLink({ doc, active }: { doc: DocSummary; active: boolean }) {
  const ws = useWorkspace();
  const router = useRouter();
  const sidebar = useSidebarActions();
  const href = routes.doc(ws.slug, doc.id);
  const actions: MenuAction[] = [
    { type: "item", label: "Open", icon: <FileText />, onSelect: () => router.push(href) },
    ...(canEditDocs(ws.permissions) ? [{ type: "separator" } satisfies MenuAction, { type: "item", label: "Delete doc", icon: <Trash2 />, destructive: true, onSelect: () => sidebar.requestDeleteDoc(doc) } satisfies MenuAction] : []),
  ];
  return (
    <li>
      <RowMenu label={`Options for ${doc.title}`} actions={actions}>
        <Link href={href} aria-current={active ? "page" : undefined} className={cn(navItemClasses(active), "h-8 pl-2.5 pr-7 font-normal")} data-testid="sidebar-doc">
          {doc.icon ? <span className="w-3.5 shrink-0 text-center text-[13px] leading-none">{doc.icon}</span> : <FileText className={cn("size-3.5 shrink-0", active ? "text-foreground" : doc.kind === "pdf" ? "text-red-500/80" : "text-muted-foreground/70")} />}
          <span className="truncate">{doc.title}</span>
        </Link>
      </RowMenu>
    </li>
  );
}

/** A team's tracker (in-app spreadsheet), shown beside its boards. */
function TrackerLink({ tracker, active }: { tracker: Tracker; active: boolean }) {
  const ws = useWorkspace();
  const router = useRouter();
  const sidebar = useSidebarActions();
  const href = routes.tracker(ws.slug, tracker.id);
  const actions: MenuAction[] = [
    { type: "item", label: "Open", icon: <FileSpreadsheet />, onSelect: () => router.push(href) },
    ...(canEditTrackers(ws.permissions) ? [{ type: "separator" } satisfies MenuAction, { type: "item", label: "Delete spreadsheet", icon: <Trash2 />, destructive: true, onSelect: () => sidebar.requestDeleteTracker(tracker) } satisfies MenuAction] : []),
  ];
  return (
    <li>
      <RowMenu label={`Options for ${tracker.name}`} actions={actions}>
        <Link href={href} aria-current={active ? "page" : undefined} className={cn(navItemClasses(active), "h-8 pl-2.5 pr-7 font-normal")} data-testid="sidebar-tracker">
          <FileSpreadsheet className={cn("size-3.5 shrink-0", active ? "text-foreground" : "text-muted-foreground/70")} />
          <span className="truncate">{tracker.name}</span>
        </Link>
      </RowMenu>
    </li>
  );
}

/**
 * Thin grab area on the sidebar's edge. Dragging widens the sidebar (the designed
 * width is the minimum); double-click snaps it back.
 */
/** Far enough to mean "drag", not a hand wobbling on the way to a click. */
const DRAG_SLOP = 4;
/** Long enough to tell a click from the first half of a double click. */
const DOUBLE_CLICK_MS = 220;

/**
 * The sidebar's right edge. Dragging it sets the width; clicking it folds the
 * sidebar away and clicking again brings it back, which is why a collapsed
 * sidebar keeps its edge and needs no button of its own. A double click still
 * resets the width, so the single click waits long enough to tell the two apart.
 */
function SidebarResizeHandle({ collapsed, onResizing }: { collapsed: boolean; onResizing: (active: boolean) => void }) {
  const setSidebarWidth = useUiStore((s) => s.setSidebarWidth);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const pending = React.useRef<number | null>(null);
  React.useEffect(
    () => () => {
      if (pending.current !== null) window.clearTimeout(pending.current);
    },
    [],
  );

  const start = (event: React.PointerEvent) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = useUiStore.getState().sidebarWidth;
    let dragged = false;
    const onMove = (e: PointerEvent) => {
      if (!dragged && Math.abs(e.clientX - startX) < DRAG_SLOP) return;
      // A collapsed sidebar has no width to drag: the edge only brings it back.
      if (collapsed) return;
      if (!dragged) onResizing(true);
      dragged = true;
      setSidebarWidth(startWidth + (e.clientX - startX));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      onResizing(false);
      if (dragged || pending.current !== null) return;
      pending.current = window.setTimeout(() => {
        pending.current = null;
        toggleSidebar();
      }, DOUBLE_CLICK_MS);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const reset = () => {
    if (pending.current !== null) {
      window.clearTimeout(pending.current);
      pending.current = null;
    }
    if (!collapsed) setSidebarWidth(SIDEBAR_MIN_WIDTH);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={collapsed ? "Expand sidebar" : "Resize or collapse sidebar"}
      title={collapsed ? "Click to expand" : "Drag to resize · click to collapse · double-click to reset the width"}
      onPointerDown={start}
      onDoubleClick={reset}
      className="group/edge absolute inset-y-0 -right-2 z-20 flex w-3 cursor-col-resize justify-start"
      data-testid="sidebar-resize"
    >
      {/* The strip is wide enough to hit; only a hairline of it shows. */}
      <span aria-hidden className="h-full w-1 rounded-full transition-colors group-hover/edge:bg-ring/50 group-active/edge:bg-ring" />
    </div>
  );
}

/** What can be added from the sidebar: a team, a board, a spreadsheet or a doc, as this person may. Opened from the list's foot and the Teams heading. */
function AddNewMenu({ sidebar, children }: { sidebar: SidebarActions; children: React.ReactElement }) {
  const ws = useWorkspace();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="right" className="w-44">
        {canCreateTeam(ws.permissions) && (
          <DropdownMenuItem onSelect={() => sidebar.newTeam()} data-testid="sidebar-add-team">
            <Users /> Team
          </DropdownMenuItem>
        )}
        {canCreateBoard(ws.permissions) && (
          <DropdownMenuItem onSelect={() => sidebar.newBoard()} data-testid="sidebar-add-board">
            <SquareKanban /> Board
          </DropdownMenuItem>
        )}
        {canEditTrackers(ws.permissions) && (
          <DropdownMenuItem
            onSelect={() => sidebar.newTrackerInTeam(null)}
            data-testid="sidebar-add-tracker"
          >
            <FileSpreadsheet /> Spreadsheet
          </DropdownMenuItem>
        )}
        {canEditDocs(ws.permissions) && (
          <DropdownMenuItem
            onSelect={() => sidebar.newDocInTeam(null)}
            data-testid="sidebar-add-doc"
          >
            <FileText /> Doc
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
