"use client";

import * as React from "react";
import { DynamicIcon } from "@/components/shared/dynamic-icon";
import { UserAvatar } from "@/components/shared/user-avatar";
import { PersonName } from "@/features/members/person-chip";
import type { Team, WorkloadGauge, WorkloadHistoryPoint } from "@/domain";
import type { DashboardFacts } from "@/features/dashboard/analytics";
import { Panel } from "@/features/dashboard/panels";
import { useWorkspaceOptional } from "@/features/workspace/workspace-context";
import { colorClasses } from "@/lib/colors";
import { formatShortDate } from "@/lib/dates/dates";
import { cn } from "@/lib/utils";
import { gaugeFor, historyFor, useHistoryKind, useWorkloadInputs } from "./hooks";
import { workloadTeams } from "./workload-data";
import { HoursLeft, WorkloadGaugeCard, WorkloadGaugeSkeleton } from "./workload-gauge-view";
import { HistoryKindToggle } from "./workload-history-line";
import { WorkloadCompare } from "./workload-compare";

type Mode = "teams" | "members";
const MODE_KEY = "streamline.dashboard.workloadMode";
/** Gauges, the side-by-side chart, or both: kept in this browser. */
type View = "gauges" | "chart" | "both";
const VIEW_KEY = "streamline.dashboard.workloadView";
const VIEW_LABELS: Record<View, string> = { gauges: "Gauges", chart: "Chart", both: "Both" };

/**
 * Current workload on the dashboard: a gauge for every team, or for every
 * member, fullest first. A card opens the tasks and hours behind it. Signed-in
 * readers only: the public link has no members, calendar or settings to read.
 */
export function CurrentWorkloadPanel({ facts, teamIds }: { facts: DashboardFacts; teamIds: string[] | null }) {
  const ws = useWorkspaceOptional();
  if (!ws) return null;
  return <CurrentWorkload facts={facts} teamIds={teamIds} />;
}

function CurrentWorkload({ facts, teamIds }: { facts: DashboardFacts; teamIds: string[] | null }) {
  const ws = useWorkspaceOptional()!;
  const inputs = useWorkloadInputs(facts);
  const [historyKind, setHistoryKind] = useHistoryKind();
  const [mode, setMode] = React.useState<Mode>(() => {
    try {
      return window.localStorage.getItem(MODE_KEY) === "members" ? "members" : "teams";
    } catch {
      return "teams";
    }
  });
  const [view, setView] = React.useState<View>(() => {
    try {
      const stored = window.localStorage.getItem(VIEW_KEY);
      return stored === "gauges" || stored === "chart" ? stored : "both";
    } catch {
      return "both";
    }
  });
  const chooseView = (next: View) => {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_KEY, next);
    } catch {
      /* a remembered choice only */
    }
  };
  const choose = (next: Mode) => {
    setMode(next);
    try {
      window.localStorage.setItem(MODE_KEY, next);
    } catch {
      /* a remembered choice only */
    }
  };

  const cards = React.useMemo(() => {
    if (!inputs) return [];
    const out: Array<{ id: string; name: string; subtitle: React.ReactNode; gauge: WorkloadGauge; history: WorkloadHistoryPoint[]; avatar?: string; team?: Team }> = [];
    const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
    if (mode === "teams") {
      for (const team of workloadTeams(ws.teams)) {
        if (teamIds && !teamIds.includes(team.id)) continue;
        const gauge = gaugeFor(inputs, { kind: "team", teamId: team.id });
        out.push({ id: team.id, name: team.name, subtitle: <>{plural(gauge.people.length, "member")} · <HoursLeft gauge={gauge} /> available</>, gauge, history: historyFor(inputs, { kind: "team", teamId: team.id }, historyKind), team });
      }
    } else {
      for (const person of inputs.people) {
        if (teamIds && !person.teamIds.some((id) => teamIds.includes(id))) continue;
        const gauge = gaugeFor(inputs, { kind: "person", userId: person.id });
        out.push({ id: person.id, name: person.name, subtitle: <><HoursLeft gauge={gauge} /> available</>, gauge, history: historyFor(inputs, { kind: "person", userId: person.id }, historyKind), avatar: person.id });
      }
    }
    return out.sort((a, b) => (b.gauge.fill ?? -1) - (a.gauge.fill ?? -1) || a.name.localeCompare(b.name));
  }, [inputs, mode, ws.teams, teamIds, historyKind]);

  return (
    <Panel
      title="Current workload"
      subtitle={inputs ? `Next ${inputs.settings.windowDays} working days, to ${formatShortDate(cards[0]?.gauge.window.to ?? inputs.today)} · fullest first` : "Reading the calendar…"}
      action={
        <div className="flex flex-wrap items-center justify-end gap-2">
        <div className="flex rounded-lg bg-muted p-0.5 text-xs" role="group" aria-label="Show as">
          {(Object.keys(VIEW_LABELS) as View[]).map((v) => (
            <button key={v} type="button" onClick={() => chooseView(v)} aria-pressed={view === v} className={cn("rounded-md px-2.5 py-1", view === v ? "bg-card font-medium shadow-xs" : "text-muted-foreground hover:text-foreground")} data-testid={`workload-view-${v}`}>
              {VIEW_LABELS[v]}
            </button>
          ))}
        </div>
        {view !== "chart" && <HistoryKindToggle kind={historyKind} onChange={setHistoryKind} />}
        <div className="flex rounded-lg bg-muted p-0.5 text-xs" role="group" aria-label="Show gauges for">
          {(["teams", "members"] as const).map((m) => (
            <button key={m} type="button" onClick={() => choose(m)} aria-pressed={mode === m} className={cn("rounded-md px-2.5 py-1", mode === m ? "bg-card font-medium shadow-xs" : "text-muted-foreground hover:text-foreground")} data-testid={`workload-mode-${m}`}>
              {m === "teams" ? "Teams" : "Members"}
            </button>
          ))}
        </div>
        </div>
      }
      testId="dashboard-current-workload"
    >
      {!inputs ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="workload-cards-loading">
          {[0, 1, 2].map((i) => (
            <WorkloadGaugeSkeleton key={i} className="border-border bg-muted/40 shadow-sm dark:bg-white/[0.035]" />
          ))}
        </div>
      ) : cards.length === 0 ? (
        <p className="py-6 text-center text-xs text-muted-foreground">{mode === "teams" ? "No teams to show." : "No members to show."}</p>
      ) : (
        <div className="space-y-4">
        {view !== "gauges" && (
          <WorkloadCompare
            rows={cards.map((card) => ({ id: card.id, name: card.name, gauge: card.gauge, icon: card.avatar ? <UserAvatar user={ws.userById(card.avatar)} size="xs" /> : card.team ? <TeamMark team={card.team} small /> : undefined }))}
            noun={mode === "teams" ? { one: "team", many: "teams" } : { one: "person", many: "people" }}
          />
        )}
        {view !== "chart" && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {cards.map((card) => (
            <WorkloadGaugeCard key={card.id} gauge={card.gauge} title={card.name} titleNode={card.avatar ? <PersonName userId={card.avatar}>{card.name}</PersonName> : undefined} subtitle={card.subtitle} icon={card.avatar ? <UserAvatar user={ws.userById(card.avatar)} size="sm" /> : card.team ? <TeamMark team={card.team} /> : undefined} history={{ points: card.history, kind: historyKind }} className="relative border-border bg-muted/40 shadow-sm transition-[transform,box-shadow,border-color] duration-200 ease-out hover:z-10 hover:scale-[1.012] hover:border-foreground/20 hover:shadow-lg motion-reduce:transition-none motion-reduce:hover:scale-100 dark:bg-white/[0.035]" testId="workload-card" />
          ))}
        </div>
        )}
        </div>
      )}
    </Panel>
  );
}

/** The team's own icon in its colour, as the sidebar shows it. */
function TeamMark({ team, small = false }: { team: Team; small?: boolean }) {
  return (
    <span className={cn("grid shrink-0 place-items-center", small ? "size-5 rounded-md" : "size-7 rounded-lg", colorClasses(team.color).soft)}>
      <DynamicIcon name={team.icon} className={small ? "size-3" : "size-4"} />
    </span>
  );
}
