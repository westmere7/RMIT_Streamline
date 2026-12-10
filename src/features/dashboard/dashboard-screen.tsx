"use client";

import * as React from "react";
import type { DashboardSnapshot } from "@/domain";
import { hasAnyRate, normaliseAssetRates, normaliseWorkTypes } from "@/domain";
import { buildFacts } from "@/features/dashboard/analytics";
import { DashboardReveal } from "@/features/dashboard/charts/motion";
import type { DashboardLinks } from "@/features/dashboard/components/dash-link";
import { MeasureToggle, ScopeToolbar } from "@/features/dashboard/dashboard-controls";
import { useToday } from "@/features/dashboard/hooks";
import { coverage, effortByTask, monthlyComparison, operations, resolvePeriod, taskValuer, volumeReport, BUSINESS_TIMEZONE, MEASURE_LABELS, MEASURE_UNITS, type ReportingPeriod } from "@/features/dashboard/metrics";
import { ExportDashboardButton } from "@/features/dashboard/export-button";
import type { ExportMeta } from "@/features/dashboard/export-pdf";
import { useDashboardPrefs } from "@/features/dashboard/prefs";
import { DashboardBody } from "@/features/dashboard/views/overview";
import { WorkloadSection } from "@/features/dashboard/views/workload-section";
import { CurrentWorkloadPanel, WorkloadExportButton } from "@/features/workload/workload-panel";
import { DrillProvider, type DrillRequest } from "@/features/dashboard/drill/drill";
import { DashboardTaskListDialog } from "@/features/dashboard/drill/task-list-dialog";
import type { DashboardViewProps } from "@/features/dashboard/views/types";
import { cn } from "@/lib/utils";

export interface DashboardScreenProps {
  snapshot: DashboardSnapshot;
  /** Who is reading, so preferences belong to them rather than to the browser. */
  viewerId: string;
  onOpenTask?: (taskId: string, boardId: string, where?: "tab" | "here") => void;
  onOpenBoard?: (boardId: string) => void;
  /** Where a person's or a team's name leads. Left out on the public link. */
  links?: DashboardLinks;
  /** Rendered at the right of the header: Share, full screen, theme. */
  toolbarExtras?: React.ReactNode;
  /** When the snapshot was read, and whether a newer read is in flight. */
  freshness?: React.ReactNode;
  className?: string;
}

/**
 * The workspace dashboard.
 *
 * Three views over one snapshot: Overview for the morning and the number
 * reported upwards, Demand & Delivery for the operations review, Resourcing for
 * the allocation meeting. Everything is derived here, once, and handed down —
 * so a headline on one tab and a table on another are the same computation
 * rather than two that ought to agree.
 *
 * The same component serves the signed-in page and the public link, and draws
 * the same panels for both — a report that leaves half of itself out behind a
 * link is read as the whole and is wrong. What differs is what is passed in: a
 * public visitor gets no task callbacks, so nothing on the page leads anywhere
 * they cannot go.
 */
type DashboardTab = "overview" | "workload";
const DASHBOARD_TABS: Array<{ key: DashboardTab; label: string }> = [
  { key: "overview", label: "Overview" },
  { key: "workload", label: "Workload" },
];
const TAB_KEY = "streamline.dashboard.tab";

export function DashboardScreen({ snapshot, viewerId, onOpenTask, onOpenBoard, links, toolbarExtras, freshness, className }: DashboardScreenProps) {
  const today = useToday();
  const facts = React.useMemo(() => buildFacts(snapshot), [snapshot]);
  const teamIds = React.useMemo(() => facts.teams.map((t) => t.id), [facts.teams]);
  const { prefs, set, reset, hydrated } = useDashboardPrefs(viewerId, snapshot.workspace.id, teamIds);

  const currentYear = Number(today.slice(0, 4));
  const years = React.useMemo(() => {
    const all = new Set([currentYear, ...facts.years]);
    return [...all].sort((a, b) => b - a);
  }, [facts.years, currentYear]);
  const selectedYear = prefs.year ?? currentYear;

  const period = React.useMemo<ReportingPeriod>(
    () => ({
      mode: prefs.periodMode,
      year: selectedYear,
      quarter: prefs.quarter,
      month: prefs.month,
      from: prefs.from,
      to: prefs.to,
      comparisonYear: prefs.comparisonYear ?? selectedYear - 1,
    }),
    [prefs.periodMode, selectedYear, prefs.quarter, prefs.month, prefs.from, prefs.to, prefs.comparisonYear],
  );
  const resolved = React.useMemo(() => resolvePeriod(period, today), [period, today]);

  // Recorded in Settings and read straight off the workspace: the rates are
  // what turn deliverables into hours, and nothing is stored per task.
  const rates = React.useMemo(() => normaliseAssetRates(snapshot.workspace.assetRates), [snapshot.workspace.assetRates]);
  const workTypes = React.useMemo(() => normaliseWorkTypes(snapshot.workspace.workTypes), [snapshot.workspace.workTypes]);
  const report = React.useMemo(() => volumeReport(facts, resolved, prefs.basis, prefs.teamIds, rates), [facts, resolved, prefs.basis, prefs.teamIds, rates]);
  // Hours per task, once for the snapshot; every measure-aware panel reads it
  // through `valueOf` rather than walking the asset lines again.
  const effort = React.useMemo(() => effortByTask(facts, rates), [facts, rates]);
  // Effort is only offered where a rate exists to weigh by.
  const measure = hasAnyRate(rates) || prefs.measure !== "effort" ? prefs.measure : "tasks";
  const valueOf = React.useMemo(() => taskValuer(measure, effort), [measure, effort]);
  const monthly = React.useMemo(() => monthlyComparison(facts, resolved, prefs.basis, measure, prefs.teamIds, rates), [facts, resolved, prefs.basis, measure, prefs.teamIds, rates]);
  // Both measures, because each headline card draws its own trend and the unit
  // toggle must not change what the other card is showing.
  const monthlyTasks = React.useMemo(() => monthlyComparison(facts, resolved, prefs.basis, "tasks", prefs.teamIds), [facts, resolved, prefs.basis, prefs.teamIds]);
  const monthlyAssets = React.useMemo(() => monthlyComparison(facts, resolved, prefs.basis, "assets", prefs.teamIds), [facts, resolved, prefs.basis, prefs.teamIds]);
  const monthlyEffort = React.useMemo(() => monthlyComparison(facts, resolved, prefs.basis, "effort", prefs.teamIds, rates), [facts, resolved, prefs.basis, prefs.teamIds, rates]);
  // As of now, and deliberately not a function of the reporting period.
  const ops = React.useMemo(() => operations(facts, today, prefs.teamIds), [facts, today, prefs.teamIds]);
  const scopedTasks = report.current.tasks;
  const gaps = React.useMemo(() => coverage(scopedTasks), [scopedTasks]);

  // What the PDF says it is about: the same period, measure and filters the screen shows.
  const exportMeta: ExportMeta = {
    workspaceName: snapshot.workspace.name,
    workspaceSlug: snapshot.workspace.slug,
    periodLabel: resolved.label,
    comparisonLabel: resolved.comparisonLabel,
    measureLabel: MEASURE_LABELS[measure],
    basisLabel: prefs.basis === "created" ? "When the work was requested" : "When the work is due",
    teamsLabel: prefs.teamIds ? facts.teams.filter((t) => prefs.teamIds!.includes(t.id)).map((t) => t.name).join(", ") || "Chosen teams" : "All teams",
    generatedBy: facts.users.get(viewerId)?.displayName ?? null,
    timezone: BUSINESS_TIMEZONE,
  };
  // The tasks behind a figure, in a list over the page. Signed-in only: the
  // public link has no way to open a task, so it gets no list either.
  const [drill, setDrill] = React.useState<DrillRequest | null>(null);
  const openDrill = React.useCallback((request: DrillRequest) => setDrill(request), []);
  // Overview, or the current workload gauges on a tab of their own. Signed-in
  // only: the public link has no members, calendar or settings to read.
  const [tab, setTab] = React.useState<DashboardTab>(() => {
    try {
      return window.localStorage.getItem(TAB_KEY) === "workload" ? "workload" : "overview";
    } catch {
      return "overview";
    }
  });
  const chooseTab = (next: DashboardTab) => {
    setTab(next);
    try {
      window.localStorage.setItem(TAB_KEY, next);
    } catch {
      /* remembered only as a convenience */
    }
  };
  const showing: DashboardTab = links ? tab : "overview";
  const shared: DashboardViewProps = { facts, report, monthly, monthlyTasks, monthlyAssets, monthlyEffort, rates, workTypes, ops, gaps, prefs, set, today, measure, valueOf, onOpenTask, onOpenBoard, links };
  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", className)} data-testid="dashboard-screen">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-3 sm:px-6" data-testid="dashboard-header">
        <div className="min-w-0">
          <h1 className="truncate text-xl font-semibold tracking-tight sm:text-[1.5rem]">Dashboard</h1>
          <p className="truncate text-xs text-muted-foreground">
            {snapshot.workspace.name} · Output so far, who is carrying it, and what needs attention today.
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {freshness}
          {links ? <WorkloadExportButton view={shared} meta={exportMeta} /> : <ExportDashboardButton view={shared} meta={exportMeta} />}
          {toolbarExtras}
        </div>
      </header>

      {links && (
        <div className="flex gap-1 border-b border-border/60 px-4 pt-2 sm:px-6" role="tablist" aria-label="Dashboard">
          {DASHBOARD_TABS.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={showing === t.key} onClick={() => chooseTab(t.key)} className={cn("-mb-px border-b-2 px-2.5 py-1.5 text-[13px]", showing === t.key ? "border-foreground font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")} data-testid={`dashboard-tab-${t.key}`}>
              {t.label}
            </button>
          ))}
        </div>
      )}

      {/* The period, filters and measure are the overview's; the workload looks ahead from today. */}
      <div className={cn("flex flex-wrap items-center gap-2 border-b border-border/60 px-4 py-2.5 sm:px-6", showing === "workload" && "hidden")}>
        <ScopeToolbar
          prefs={prefs}
          set={set}
          reset={reset}
          period={resolved}
          teams={facts.teams}
          years={years}
          unitToggle={<MeasureToggle measure={measure} onChange={(next) => set({ measure: next })} effortAvailable={hasAnyRate(rates)} />}
        />
        <p className="ml-auto hidden text-2xs text-muted-foreground lg:block">
          Everything below in {MEASURE_UNITS[measure]} · {resolved.alignment === "elapsed" ? "matched to the same elapsed period" : "whole periods"} · {BUSINESS_TIMEZONE}
        </p>
      </div>

      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto bg-surface/40">
        <div className="mx-auto w-full max-w-[1600px] p-3 sm:p-5">
          <DashboardReveal ready={hydrated}>
            <DrillProvider value={onOpenTask ? openDrill : null}>
              {showing === "workload" ? (
                // Who is carrying what, all in one place: the chart of teams or members, then the tasks each person holds and for whom.
                // Every team, whatever the overview's filter says: this tab has no filter to show.
                <div className="space-y-4" data-testid="dashboard-workload-tab">
                  <CurrentWorkloadPanel facts={facts} teamIds={null} />
                  <WorkloadSection
                    {...shared}
                    prefs={{ ...prefs, teamIds: null }}
                    // What the per-department table counts, in its own header: the bars above it are always tasks.
                    measureControl={
                      <div data-testid="workload-measure">
                        <MeasureToggle measure={measure} onChange={(next) => set({ measure: next })} effortAvailable={hasAnyRate(rates)} />
                      </div>
                    }
                  />
                </div>
              ) : (
                <DashboardBody {...shared} />
              )}
            </DrillProvider>
          </DashboardReveal>
          {onOpenTask && <DashboardTaskListDialog request={drill} users={facts.users} onOpenChange={(open) => !open && setDrill(null)} onOpenTask={onOpenTask} />}
        </div>
      </div>
    </div>
  );
}
