"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Binoculars, Eye, Lock } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { SimpleTooltip } from "@/components/ui/tooltip";
import type { Workspace } from "@/domain";
import { BookViaFormDialog } from "@/features/booking/book-via-form-dialog";
import { useServices } from "@/features/data/data-context";
import { ItemPanelSkeleton } from "@/features/items/item-detail-panel";
import { TaskPanelHost } from "@/features/items/task-panel-host";
import { InternalPortalPage } from "@/features/portal/internal-portal-page";
import { PortalBoardSkeleton } from "@/features/portal/portal-board-skeleton";
import { PortalPage } from "@/features/portal/portal-page";
import { PortalShell } from "@/features/portal/portal-shell";
import { MemberProviders } from "@/features/workspace/member-providers";
import { useWorkspace } from "@/features/workspace/workspace-context";
import { canManageWorkspace, canUseInternalPortal, canViewBoard } from "@/lib/permissions/permissions";
import { useWorkspaceRowChecks } from "@/lib/realtime/in-workspace";
import { useRealtime, type RealtimeBinding } from "@/lib/realtime/use-realtime";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";
import type { ItemOpenMode } from "@/stores/board-ui-store";

/** The two views a member has: what guests see, and (admins and allocators) every task. */
export type PortalScope = "requests" | "all";

/** The address of one view, keeping who, which team and how far back; never the open task. */
export function portalScopeHref(slug: string, scope: PortalScope, current: URLSearchParams): string {
  const next = new URLSearchParams();
  for (const key of ["for", "team", "range", "view", "group"]) {
    const value = current.get(key);
    if (value) next.set(key, value);
  }
  if (scope === "all") next.set("scope", "all");
  const query = next.toString();
  return `${routes.workspacePortal(slug)}${query ? `?${query}` : ""}`;
}

/**
 * The portal for an active member of its workspace: Requests (the guests'
 * board, with the app's own panel and booking) and, for admins and allocators,
 * All work. Wrapped in the workspace, as the app is, but without its shell.
 */
export function MemberPortal({ workspace, token }: { workspace: Workspace; token: string }) {
  return (
    <MemberProviders workspace={workspace} fallback={<MemberPortalLoading />}>
      <MemberPortalBody token={token} />
    </MemberProviders>
  );
}

function MemberPortalLoading() {
  return (
    <PortalShell fill>
      <PortalBoardSkeleton />
    </PortalShell>
  );
}

function MemberPortalBody({ token }: { token: string }) {
  const ws = useWorkspace();
  const searchParams = useSearchParams();
  const allWork = canUseInternalPortal(
    ws.permissions,
    ws.boards.find((board) => board.system === "TASK_ALLOCATION"),
  );
  const scope: PortalScope = searchParams.get("scope") === "all" && allWork ? "all" : "requests";
  const bar = <MemberPortalBar scope={scope} allWork={allWork} />;

  if (scope === "all") {
    // The app's theme, not the link's: this is staff's own view of the work.
    return (
      <div className="flex h-dvh flex-col bg-background" data-testid="portal-all-work">
        {bar}
        <div className="min-h-0 flex-1">
          <InternalPortalPage />
        </div>
      </div>
    );
  }
  return <MemberRequests token={token} bar={bar} allWork={allWork} />;
}

/** What each view holds, on hover. */
const SCOPE_TIPS: Record<PortalScope, string> = {
  requests: "Booked tasks only, as guests see them",
  all: "Every task on the boards you can see, booked or not",
};

/** The strip above a member's portal: back to the workspace, the two views, and the guests' view. */
function MemberPortalBar({ scope, allWork }: { scope: PortalScope; allWork: boolean }) {
  const ws = useWorkspace();
  const searchParams = useSearchParams();
  const slug = ws.workspace.slug;
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-border/70 bg-surface/60 px-2 py-1.5 sm:px-4" data-testid="portal-member-bar">
      <Button variant="ghost" size="sm" className="text-muted-foreground" asChild>
        <Link href={routes.workspace(slug)} data-testid="portal-member-back">
          <ArrowLeft /> <span className="max-w-[12rem] truncate">{ws.workspace.name}</span>
        </Link>
      </Button>
      {allWork && (
        <nav className="flex items-center rounded-lg bg-surface-strong/70 p-0.5" aria-label="Portal view" data-testid="portal-scope-switch">
          {(["requests", "all"] as const).map((option) => (
            <SimpleTooltip key={option} label={SCOPE_TIPS[option]} side="bottom" instant>
              <Link
                href={portalScopeHref(slug, option, searchParams)}
                aria-current={scope === option ? "page" : undefined}
                aria-description={SCOPE_TIPS[option]}
                className={cn(
                  "rounded-md px-3 py-1 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground",
                  scope === option && "bg-background text-foreground shadow-sm",
                )}
                data-testid={`portal-scope-${option}`}
              >
                {option === "requests" ? "Requests" : "All work"}
              </Link>
            </SimpleTooltip>
          ))}
        </nav>
      )}
      <Button variant="ghost" size="sm" className="ml-auto text-muted-foreground" asChild>
        <a href={`${routes.workspacePortal(slug)}?as=guest`} target="_blank" rel="noreferrer" data-testid="portal-view-as-guest">
          <Eye /> <span className="max-sm:sr-only">View as guest</span>
        </a>
      </Button>
    </div>
  );
}

/**
 * Requests for a member: the board guests get, read as it is for them. A task
 * on a board this member can see opens the app's own panel, editable where
 * they can edit; anything else opens the portal's read-only panel.
 */
function MemberRequests({ token, bar, allWork }: { token: string; bar: React.ReactNode; allWork: boolean }) {
  const ws = useWorkspace();
  const services = useServices();
  const queryClient = useQueryClient();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [openMode, setOpenMode] = React.useState<ItemOpenMode>("panel");
  const [booking, setBooking] = React.useState(false);

  const openTaskId = searchParams.get("task");
  // Where the open task is, read as this member: a task they cannot see comes back as nothing.
  const where = useQuery({
    queryKey: ["portal-task-board", ws.workspace.id, openTaskId],
    queryFn: async () => (await services.repos.items.listByIds([openTaskId!]))[0]?.boardId ?? null,
    enabled: !!openTaskId,
    staleTime: 60_000,
    retry: false,
  });
  const board = where.data ? ws.boardById(where.data) : undefined;
  const theirs = !!board && board.archivedAt === null && canViewBoard(ws.permissions, board);
  const taskPanel = openTaskId && (where.isPending || theirs) ? "outside" : "own";

  const replaceTask = React.useCallback(
    (task: string | null) => {
      const next = new URLSearchParams(window.location.search);
      if (task) next.set("task", task);
      else next.delete("task");
      const query = next.toString();
      router.replace(`${window.location.pathname}${query ? `?${query}` : ""}`, { scroll: false });
    },
    [router],
  );
  const refresh = React.useCallback(() => void queryClient.invalidateQueries({ queryKey: ["portal-board", token] }), [queryClient, token]);
  const closeTask = React.useCallback(() => {
    replaceTask(null);
    // What was changed in the panel shows on the board.
    refresh();
  }, [replaceTask, refresh]);

  // A teammate's change shows without waiting for the next refresh: one read every 15 s at most.
  const checks = useWorkspaceRowChecks();
  const liveBindings = React.useMemo<RealtimeBinding[]>(() => {
    const keys = [["portal-board", token]];
    return [
      { table: "items", keys, accept: checks.onBoard },
      { table: "item_column_values", keys, accept: checks.onBoard },
      { table: "board_groups", keys, accept: checks.onBoard },
    ];
  }, [token, checks]);
  useRealtime(`portal-member:${ws.workspace.id}`, liveBindings, { coalesceMs: 2_000, minIntervalMs: 15_000, catchUp: { workspaceId: ws.workspace.id } });

  const panel = !openTaskId ? null : where.isPending ? (
    <ItemPanelSkeleton onClose={closeTask} popup={openMode === "popup"} />
  ) : theirs && board ? (
    <TaskPanelHost key={board.id} boardId={board.id} itemId={openTaskId} onOpen={replaceTask} onClose={closeTask} popup={openMode === "popup"} />
  ) : null;

  return (
    <>
      <PortalPage
        token={token}
        workspaceSlug={ws.workspace.slug}
        member={{
          bar,
          onBook: () => setBooking(true),
          taskPanel,
          panel,
          onOpenModeChange: setOpenMode,
          closed: <ClosedToGuests allWork={allWork} />,
        }}
      />
      <BookViaFormDialog
        open={booking}
        onOpenChange={(open) => {
          setBooking(open);
          if (!open) refresh();
        }}
      />
    </>
  );
}

/** Requests while the portal is switched off: guests are shut out, and All work is still there for those who have it. */
function ClosedToGuests({ allWork }: { allWork: boolean }) {
  const ws = useWorkspace();
  const searchParams = useSearchParams();
  return (
    <div className="mx-auto flex w-full max-w-md flex-col items-center px-4 py-20 text-center" data-testid="portal-closed-to-guests">
      <span className="mb-4 flex size-12 items-center justify-center rounded-full bg-surface-strong/70 text-muted-foreground">
        <Lock className="size-5" aria-hidden />
      </span>
      <h1 className="text-lg font-semibold tracking-tight">Closed to guests</h1>
      {canManageWorkspace(ws.permissions) && <p className="mt-1.5 text-[13px] text-muted-foreground">Turn it on in Portal and Booking.</p>}
      {allWork && (
        <Button variant="outline" className="mt-4" asChild>
          <Link href={portalScopeHref(ws.workspace.slug, "all", searchParams)} data-testid="portal-closed-all-work">
            <Binoculars /> All work
          </Link>
        </Button>
      )}
    </div>
  );
}
