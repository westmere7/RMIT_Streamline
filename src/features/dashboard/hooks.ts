"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import { toast } from "sonner";
import { useCurrentUser } from "@/features/auth/auth-context";
import { useServices } from "@/features/data/data-context";
import type { PermissionContext } from "@/lib/permissions/permissions";
import { queryKeys } from "@/lib/query/keys";
import { useRealtime, type RealtimeBinding } from "@/lib/realtime/use-realtime";
import type { DashboardShareSettings } from "@/services";
import { useWorkspaceRowChecks } from "@/lib/realtime/in-workspace";
import { readWithKeptCopy } from "./snapshot-cache";

/**
 * A safety net under realtime: even a silent channel refreshes the figures this
 * often.
 *
 * A minute, not the fifteen seconds it was. The snapshot is the whole workspace
 * — every board's items, values and asset lines, four and a half megabytes of
 * it on this data — and realtime already invalidates within a second of any
 * change, so the timer is not what keeps the page current. It is only there for
 * the events realtime cannot deliver: a dropped channel, a row an RLS policy
 * filtered out, a change made straight against the database. Reading the whole
 * workspace four times a minute against that was costing tens of gigabytes of
 * egress a day per open tab.
 */
const SNAPSHOT_REFRESH_MS = 60_000;
/** How long a page that only borrows a panel off the snapshot keeps it. */
const BORROWED_STALE_MS = 60_000;
/**
 * One write often produces several row events; refetch once for the burst.
 *
 * Two seconds rather than two hundred milliseconds. Dragging a row, pasting a
 * column or running an import emits events for as long as it takes, and at the
 * shorter window each lull inside that produced its own full re-read of the
 * workspace. Two seconds turns a minute of editing into a handful of reads
 * instead of a few hundred, at the cost of the figures trailing the work by a
 * second or so — which nobody watching a total can see.
 */
const COALESCE_MS = 2_000;
/**
 * The least time between two reads of the snapshot, however much is happening.
 *
 * Coalescing bounds one burst; this bounds a long run of them. Without it a
 * board being worked on steadily — an event every few seconds, each one past
 * the coalesce window — puts the whole workspace on the wire again every time.
 */
const MIN_REFETCH_MS = 20_000;

/**
 * Everything the dashboard is drawn from: every board in the workspace, the
 * same figures for every reader, with nothing to read on the boards this
 * reader cannot open (DashboardService.loadForViewer).
 *
 * `live` is what the dashboard itself wants: nothing trusted for any length of
 * time, because the figures are a live read of the boards and every
 * invalidation realtime sends is meant to be acted on. A page that borrows one
 * panel off this snapshot — a profile's stakeholder split — passes `false`, so
 * one panel does not put a whole workspace read on a fifteen-second loop.
 */
export function useDashboardSnapshot(workspace: { id: string; slug: string }, viewer: PermissionContext, { live = true }: { live?: boolean } = {}) {
  const services = useServices();
  const queryClient = useQueryClient();
  return useQuery({
    // By reader: "View as" reads another person's trimming. The workspace key
    // stays in front, so every invalidation of the dashboard still reaches it.
    queryKey: [...queryKeys.dashboard(workspace.id), viewer.userId],
    // Sends the copy it holds: unchanged, the server says so and nothing is read.
    queryFn: ({ queryKey }) => readWithKeptCopy(queryClient, queryKey, `${viewer.userId}|${workspace.id}|all`, (previous) => services.dashboard.loadForViewer({ workspaceId: workspace.id, workspaceSlug: workspace.slug, viewer, previous })),
    staleTime: live ? 0 : BORROWED_STALE_MS,
    refetchInterval: live ? SNAPSHOT_REFRESH_MS : false,
    // Not in the background. A tab nobody is looking at has no figures to keep
    // current, and this read is far too big to make on the off chance. Focus
    // brings it back up to date, and realtime covers it while it is being read.
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: live,
  });
}

/**
 * Keeps the dashboard fresh while people work on the boards.
 *
 * With Supabase this listens to every table the snapshot is read from and
 * invalidates it once per burst of events. RLS applies to Realtime, so a reader
 * only hears about rows they could select, which is the same set the snapshot
 * holds. In local mode the BroadcastChannel sync (src/features/data/local-realtime-sync.tsx)
 * invalidates the same key.
 */
export function useDashboardRealtime(workspaceId: string | null): void {

  const checks = useWorkspaceRowChecks();
  const bindings = React.useMemo<RealtimeBinding[]>(() => {
    if (!workspaceId) return [];
    const keys = [queryKeys.dashboard(workspaceId)];
    // `workspaces` and `workspace_lists` are here because the dashboard is not
    // drawn from rows alone. The output rates that turn deliverables into hours
    // live on the workspace, and the asset types the effort figure is keyed by
    // live in the list — so renaming a type or correcting a rate changes what
    // the page says without touching a single item. Left out, those two edits
    // waited for the safety refresh to come round.
    return [
      { table: "items", keys, accept: checks.onBoard },
      { table: "item_column_values", keys, accept: checks.onBoard },
      { table: "item_assets", keys, accept: checks.onBoard },
      { table: "board_groups", keys, accept: checks.onBoard },
      { table: "board_columns", keys, accept: checks.onBoard },
      { table: "item_links", keys, accept: checks.inWorkspace },
      { table: "boards", filter: `workspace_id=eq.${workspaceId}`, keys },
      { table: "teams", filter: `workspace_id=eq.${workspaceId}`, keys },
      { table: "workspaces", filter: `id=eq.${workspaceId}`, keys },
      { table: "workspace_lists", filter: `workspace_id=eq.${workspaceId}`, keys },
    ];
  }, [workspaceId, checks]);
  useRealtime(workspaceId ? `dashboard:${workspaceId}` : null, bindings, { coalesceMs: COALESCE_MS, minIntervalMs: MIN_REFETCH_MS, catchUp: { workspaceId } });
}

/** The workspace dashboard's link and the mutations that shape it. */
export function useDashboardShare(workspaceId: string) {
  const user = useCurrentUser();
  const services = useServices();
  const queryClient = useQueryClient();
  const key = queryKeys.dashboardShare(workspaceId);

  const share = useQuery({ queryKey: key, queryFn: () => services.dashboard.getShare(workspaceId), staleTime: 60_000 });
  const settled = { onSettled: () => queryClient.invalidateQueries({ queryKey: key }) };
  const failed = (fallback: string) => (error: unknown) => toast.error(error instanceof Error ? error.message : fallback);

  const save = useMutation({
    mutationFn: (settings: DashboardShareSettings) => services.dashboard.saveShare(workspaceId, user.id, settings),
    onSuccess: (next) => queryClient.setQueryData(key, next),
    onError: failed("Could not change the link"),
    ...settled,
  });
  const regenerate = useMutation({
    mutationFn: () => services.dashboard.regenerateShare(workspaceId, user.id),
    onSuccess: (next) => {
      queryClient.setQueryData(key, next);
      toast.success("New link ready. The old one no longer opens the dashboard.");
    },
    onError: failed("Could not create a new link"),
    ...settled,
  });
  const stop = useMutation({
    mutationFn: () => services.dashboard.removeShare(workspaceId),
    onSuccess: () => {
      queryClient.setQueryData(key, null);
      toast.success("Sharing stopped");
    },
    onError: failed("Could not stop sharing"),
    ...settled,
  });

  return { share, save, regenerate, stop };
}

/** The current date as yyyy-mm-dd, re-rendering when the day rolls over so a screen left running stays right. */
export function useToday(): string {
  const [today, setToday] = React.useState(() => localISODate(new Date()));
  React.useEffect(() => {
    const id = window.setInterval(() => {
      const next = localISODate(new Date());
      setToday((prev) => (prev === next ? prev : next));
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);
  return today;
}

function localISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

