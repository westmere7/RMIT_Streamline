"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import type { EntityId, WorkingCalendar, WorkloadGauge, WorkloadHistoryPoint, WorkloadHistoryTask, WorkloadPeriodKind, WorkloadPerson, WorkloadScope, WorkloadSettings, WorkloadTask } from "@/domain";
import { normaliseWorkloadSettings, workloadGauge, workloadHistory, workloadPeriods } from "@/domain";
import { useServices } from "@/features/data/data-context";
import { buildFacts, type DashboardFacts } from "@/features/dashboard/analytics";
import { useToday } from "@/features/dashboard/hooks";
import { readWithKeptCopy } from "@/features/dashboard/snapshot-cache";
import { useAssetRates, useSizeScale } from "@/features/boards/size-fit";
import { useHolidays, useLeave } from "@/features/calendar/hooks";
import { useWorkspace } from "@/features/workspace/workspace-context";
import { queryKeys } from "@/lib/query/keys";
import { workloadHistoryTasksFrom, workloadPeopleFrom, workloadTasksFrom } from "./workload-data";

/** How long a person's own read is trusted: as long as the dashboard's own refresh, so the two never drift apart. */
const PERSON_STALE_MS = 60_000;
/** How often a gauge on a page of its own reads again: the dashboard's own rhythm. */
const LIVE_REFRESH_MS = 60_000;

/** Settings → Workload, defaults filled in. */
export function useWorkloadSettings(): WorkloadSettings {
  const ws = useWorkspace();
  return React.useMemo(() => normaliseWorkloadSettings(ws.workspace.workloadLevels), [ws.workspace.workloadLevels]);
}

/** Holidays and the leave still planned, as the gauge reads them. */
export function useWorkingCalendar(): { calendar: WorkingCalendar; ready: boolean } {
  const ws = useWorkspace();
  const holidays = useHolidays(ws.workspace.id);
  const leave = useLeave(ws.workspace.id);
  const calendar = React.useMemo<WorkingCalendar>(() => ({ holidays: holidays.data ?? [], leave: (leave.data ?? []).filter((l) => l.status === "PLANNED") }), [holidays.data, leave.data]);
  return { calendar, ready: !holidays.isLoading && !leave.isLoading };
}

/** Everyone whose hours count, with their week and teams. */
export function useWorkloadPeople(): WorkloadPerson[] {
  const ws = useWorkspace();
  return React.useMemo(() => workloadPeopleFrom(ws.members, ws.teamMembers, ws.teams, ws.userById), [ws.members, ws.teamMembers, ws.teams, ws.userById]);
}

export interface WorkloadInputs {
  tasks: WorkloadTask[];
  /** Every dated task with hours, done or not, for the history. */
  historyTasks: WorkloadHistoryTask[];
  people: WorkloadPerson[];
  calendar: WorkingCalendar;
  today: string;
  settings: WorkloadSettings;
}

/** Everything a gauge is worked out from, given the dashboard's facts. */
export function useWorkloadInputs(facts: DashboardFacts | null): WorkloadInputs | null {
  const rates = useAssetRates();
  const scale = useSizeScale();
  const people = useWorkloadPeople();
  const settings = useWorkloadSettings();
  const today = useToday();
  const { calendar, ready } = useWorkingCalendar();
  const tasks = React.useMemo(() => (facts ? workloadTasksFrom(facts, rates, scale) : null), [facts, rates, scale]);
  const historyTasks = React.useMemo(() => (facts ? workloadHistoryTasksFrom(facts, rates, scale) : null), [facts, rates, scale]);
  return React.useMemo(() => (tasks && historyTasks && ready ? { tasks, historyTasks, people, calendar, today, settings } : null), [tasks, historyTasks, ready, people, calendar, today, settings]);
}

export function gaugeFor(inputs: WorkloadInputs, scope: WorkloadScope): WorkloadGauge {
  return workloadGauge({ ...inputs, scope });
}

/** How many periods the history line shows. */
export const HISTORY_PERIODS: Record<WorkloadPeriodKind, number> = { week: 12, month: 12 };

export function historyFor(inputs: WorkloadInputs, scope: WorkloadScope, kind: WorkloadPeriodKind): WorkloadHistoryPoint[] {
  return workloadHistory({ tasks: inputs.historyTasks, people: inputs.people, calendar: inputs.calendar, scope, periods: workloadPeriods(inputs.today, kind, HISTORY_PERIODS[kind]) });
}

/** Week or month for the history line, remembered on this device. */
export function useHistoryKind(): [WorkloadPeriodKind, (next: WorkloadPeriodKind) => void] {
  const [kind, setKind] = React.useState<WorkloadPeriodKind>(() => {
    try {
      return window.localStorage.getItem(HISTORY_KEY) === "month" ? "month" : "week";
    } catch {
      return "week";
    }
  });
  const choose = React.useCallback((next: WorkloadPeriodKind) => {
    setKind(next);
    try {
      window.localStorage.setItem(HISTORY_KEY, next);
    } catch {
      /* a remembered choice only */
    }
  }, []);
  return [kind, choose];
}
const HISTORY_KEY = "streamline.workload.history";

/**
 * One person's gauge, from a read of their tasks only (not the whole
 * workspace), so a profile or a hover card can afford it. `enabled` holds the
 * read back until the card is actually open.
 */
/** How current a gauge's own read is, for its Live badge: reading again, or the last refresh failed with the old figures still shown. */
export interface WorkloadFreshness {
  refreshing: boolean;
  stale: boolean;
}

/** A read kept live: again every minute while the page is in view, and on coming back to it, as the dashboard is. */
const LIVE_QUERY = { staleTime: 0, refetchInterval: LIVE_REFRESH_MS, refetchIntervalInBackground: false, refetchOnWindowFocus: true } as const;

export function usePersonWorkload(userId: EntityId, { enabled = true, live = false }: { enabled?: boolean; /** On a page of its own (the profile): kept current. The hover card reads once. */ live?: boolean } = {}): { gauge: WorkloadGauge | null; inputs: WorkloadInputs | null; loading: boolean; failed: boolean; freshness: WorkloadFreshness } {
  const ws = useWorkspace();
  const services = useServices();
  const queryClient = useQueryClient();
  const viewer = ws.permissions;
  const snapshot = useQuery({
    // Under the dashboard's key, so whatever refreshes the dashboard refreshes this too.
    queryKey: [...queryKeys.dashboard(ws.workspace.id), "person", userId, viewer.userId],
    queryFn: ({ queryKey }) => readWithKeptCopy(queryClient, queryKey, `${viewer.userId}|${ws.workspace.id}|person:${userId}`, (previous) => services.dashboard.loadForViewer({ workspaceId: ws.workspace.id, workspaceSlug: ws.workspace.slug, viewer, focus: { person: userId }, previous })),
    ...(live ? LIVE_QUERY : { staleTime: PERSON_STALE_MS, refetchOnWindowFocus: false }),
    enabled,
  });
  const facts = React.useMemo(() => (snapshot.data ? buildFacts(snapshot.data) : null), [snapshot.data]);
  const inputs = useWorkloadInputs(facts);
  const gauge = React.useMemo(() => (inputs ? gaugeFor(inputs, { kind: "person", userId }) : null), [inputs, userId]);
  return { gauge, inputs, loading: enabled && !gauge && !snapshot.isError, failed: snapshot.isError && !snapshot.data, freshness: { refreshing: snapshot.isFetching && !!snapshot.data, stale: snapshot.isError && !!snapshot.data } };
}

/**
 * One team's gauge, from a read of that team's boards only (with the copies
 * linked to their tasks), so the team page can afford it; the same figures as
 * the team's card on the dashboard.
 */
export function useTeamWorkload(teamId: EntityId): { gauge: WorkloadGauge | null; inputs: WorkloadInputs | null; loading: boolean; failed: boolean; freshness: WorkloadFreshness } {
  const ws = useWorkspace();
  const services = useServices();
  const queryClient = useQueryClient();
  const viewer = ws.permissions;
  const snapshot = useQuery({
    queryKey: [...queryKeys.dashboard(ws.workspace.id), "team", teamId, viewer.userId],
    queryFn: ({ queryKey }) => readWithKeptCopy(queryClient, queryKey, `${viewer.userId}|${ws.workspace.id}|team:${teamId}`, (previous) => services.dashboard.loadForViewer({ workspaceId: ws.workspace.id, workspaceSlug: ws.workspace.slug, viewer, focus: { team: teamId }, previous })),
    ...LIVE_QUERY,
  });
  const facts = React.useMemo(() => (snapshot.data ? buildFacts(snapshot.data) : null), [snapshot.data]);
  const inputs = useWorkloadInputs(facts);
  const gauge = React.useMemo(() => (inputs ? gaugeFor(inputs, { kind: "team", teamId }) : null), [inputs, teamId]);
  return { gauge, inputs, loading: !gauge && !snapshot.isError, failed: snapshot.isError && !snapshot.data, freshness: { refreshing: snapshot.isFetching && !!snapshot.data, stale: snapshot.isError && !!snapshot.data } };
}
