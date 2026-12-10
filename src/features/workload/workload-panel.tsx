"use client";

import { ArrowLeft } from "lucide-react";
import * as React from "react";
import { DynamicIcon } from "@/components/shared/dynamic-icon";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { PersonName } from "@/features/members/person-chip";
import type { Team, WorkloadGauge } from "@/domain";
import { workloadBuckets } from "@/domain";
import { ExportDashboardButton } from "@/features/dashboard/export-button";
import type { ExportMeta, ExportWorkload } from "@/features/dashboard/export-pdf";
import type { DashboardViewProps } from "@/features/dashboard/views/types";
import type { DashboardFacts } from "@/features/dashboard/analytics";
import { Panel } from "@/features/dashboard/panels";
import { useWorkspaceOptional } from "@/features/workspace/workspace-context";
import { colorClasses } from "@/lib/colors";
import { formatShortDate } from "@/lib/dates/dates";
import { cn } from "@/lib/utils";
import { gaugeFor, historyFor, useHistoryKind, useWorkloadInputs } from "./hooks";
import { workloadTeams } from "./workload-data";
import { fillPercent, HoursLeft, hoursLeftText, levelBgClass, levelLabel, levelTextClass, WorkloadGaugeCard } from "./workload-gauge-view";
import { HistoryKindToggle } from "./workload-history-line";
import { WorkloadCompare } from "./workload-compare";

type Mode = "teams" | "members";
const MODE_KEY = "streamline.dashboard.workloadMode";

/** Whose workload the pop-up shows. */
type Subject = { kind: "team"; id: string } | { kind: "person"; id: string };

/**
 * Current workload on the dashboard: every team, or every member, side by side
 * on one chart, fullest first. A row opens a pop-up with its gauge, what makes
 * it up, its history, and its members (or a person's teams), each of which
 * opens in turn. Signed-in readers only: the public link has no members,
 * calendar or settings to read.
 */
export function CurrentWorkloadPanel({ facts, teamIds }: { facts: DashboardFacts; teamIds: string[] | null }) {
  const ws = useWorkspaceOptional();
  if (!ws) return null;
  return <CurrentWorkload facts={facts} teamIds={teamIds} />;
}

function CurrentWorkload({ facts, teamIds }: { facts: DashboardFacts; teamIds: string[] | null }) {
  const ws = useWorkspaceOptional()!;
  const inputs = useWorkloadInputs(facts);
  const [mode, setMode] = React.useState<Mode>(() => {
    try {
      return window.localStorage.getItem(MODE_KEY) === "members" ? "members" : "teams";
    } catch {
      return "teams";
    }
  });
  const choose = (next: Mode) => {
    setMode(next);
    try {
      window.localStorage.setItem(MODE_KEY, next);
    } catch {
      /* a remembered choice only */
    }
  };
  // The pop-up, and the way back through what was opened from it.
  const [trail, setTrail] = React.useState<Subject[]>([]);
  const open = trail.at(-1) ?? null;

  const rows = React.useMemo(() => {
    if (!inputs) return [];
    const out: Array<{ id: string; name: string; gauge: WorkloadGauge; icon: React.ReactNode }> = [];
    if (mode === "teams") {
      for (const team of workloadTeams(ws.teams)) {
        if (teamIds && !teamIds.includes(team.id)) continue;
        out.push({ id: team.id, name: team.name, gauge: gaugeFor(inputs, { kind: "team", teamId: team.id }), icon: <TeamMark team={team} small /> });
      }
    } else {
      for (const person of inputs.people) {
        if (teamIds && !person.teamIds.some((id) => teamIds.includes(id))) continue;
        out.push({ id: person.id, name: person.name, gauge: gaugeFor(inputs, { kind: "person", userId: person.id }), icon: <UserAvatar user={ws.userById(person.id)} size="sm" /> });
      }
    }
    return out.sort((a, b) => (b.gauge.fill ?? -1) - (a.gauge.fill ?? -1) || a.name.localeCompare(b.name));
  }, [inputs, mode, ws, teamIds]);

  return (
    <Panel
      title="Current workload"
      help="currentWorkload"
      subtitle={inputs ? `Next ${inputs.settings.windowDays} working days, to ${formatShortDate(rows[0]?.gauge.window.to ?? inputs.today)} · click a row for its gauge` : "Reading the calendar…"}
      action={
        <div className="flex rounded-lg bg-muted p-0.5 text-xs" role="group" aria-label="Compare">
          {(["teams", "members"] as const).map((m) => (
            <button key={m} type="button" onClick={() => choose(m)} aria-pressed={mode === m} className={cn("rounded-md px-2.5 py-1", mode === m ? "bg-card font-medium shadow-xs" : "text-muted-foreground hover:text-foreground")} data-testid={`workload-mode-${m}`}>
              {m === "teams" ? "Teams" : "Members"}
            </button>
          ))}
        </div>
      }
      testId="dashboard-current-workload"
    >
      {!inputs ? (
        <div className="space-y-2 py-2" data-testid="workload-cards-loading" aria-busy="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-6 animate-pulse rounded-md bg-muted/60" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-xs text-muted-foreground">{mode === "teams" ? "No teams to show." : "No members to show."}</p>
      ) : (
        <WorkloadCompare rows={rows} noun={mode === "teams" ? { one: "team", many: "teams" } : { one: "person", many: "people" }} embedded onOpen={(row) => setTrail([{ kind: mode === "teams" ? "team" : "person", id: row.id }])} />
      )}
      {inputs && open && (
        <WorkloadSubjectDialog
          subject={open}
          back={trail.length > 1 ? trail.at(-2)! : null}
          inputs={inputs}
          onGo={(next) => setTrail((t) => [...t, next])}
          onBack={() => setTrail((t) => t.slice(0, -1))}
          onClose={() => setTrail([])}
        />
      )}
    </Panel>
  );
}

type Inputs = NonNullable<ReturnType<typeof useWorkloadInputs>>;

/**
 * A team's or a person's workload over the chart: the gauge card (arc, what
 * makes it up, history), then its members with their own levels, or the
 * person's teams. Each of those opens in its place; Back returns.
 */
function WorkloadSubjectDialog({ subject, back, inputs, onGo, onBack, onClose }: { subject: Subject; back: Subject | null; inputs: Inputs; onGo: (next: Subject) => void; onBack: () => void; onClose: () => void }) {
  const ws = useWorkspaceOptional()!;
  const [historyKind, setHistoryKind] = useHistoryKind();
  const team = subject.kind === "team" ? ws.teams.find((t) => t.id === subject.id) : undefined;
  const person = subject.kind === "person" ? inputs.people.find((p) => p.id === subject.id) : undefined;
  const scope = subject.kind === "team" ? ({ kind: "team", teamId: subject.id } as const) : ({ kind: "person", userId: subject.id } as const);
  const gauge = gaugeFor(inputs, scope);
  const history = historyFor(inputs, scope, historyKind);
  const name = team?.name ?? person?.name ?? "Someone";
  const nameOf = (s: Subject) => (s.kind === "team" ? ws.teams.find((t) => t.id === s.id)?.name : inputs.people.find((p) => p.id === s.id)?.name) ?? "Back";
  const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
  // A team's members, or a person's teams, each with its own fill.
  const related =
    subject.kind === "team"
      ? gauge.people.map((line) => ({ subject: { kind: "person", id: line.person.id } as Subject, name: line.person.name, icon: <UserAvatar user={ws.userById(line.person.id)} size="xs" />, gauge: gaugeFor(inputs, { kind: "person", userId: line.person.id }) }))
      : workloadTeams(ws.teams)
          .filter((t) => person?.teamIds.includes(t.id))
          .map((t) => ({ subject: { kind: "team", id: t.id } as Subject, name: t.name, icon: <TeamMark team={t} small />, gauge: gaugeFor(inputs, { kind: "team", teamId: t.id }) }));
  related.sort((a, b) => (b.gauge.fill ?? -1) - (a.gauge.fill ?? -1) || a.name.localeCompare(b.name));

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="xl" className="max-h-[calc(100dvh-3rem)] gap-0 overflow-y-auto p-0" aria-describedby={undefined} data-testid="workload-subject-dialog">
        <DialogTitle className="sr-only">{`${name}'s workload`}</DialogTitle>
        {back && (
          <button type="button" onClick={onBack} className="mx-6 mt-4 inline-flex w-fit items-center gap-1.5 rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground" data-testid="workload-subject-back">
            <ArrowLeft className="size-3.5" /> {nameOf(back)}
          </button>
        )}
        <WorkloadGaugeCard
          gauge={gauge}
          title={name}
          titleNode={person ? <PersonName userId={person.id}>{name}</PersonName> : undefined}
          subtitle={
            <>
              {team ? `${plural(gauge.people.length, "member")} · ` : ""}
              <HoursLeft gauge={gauge} /> available · next {gauge.window.days} working days
            </>
          }
          icon={person ? <UserAvatar user={ws.userById(person.id)} size="sm" /> : team ? <TeamMark team={team} /> : undefined}
          history={{ points: history, kind: historyKind, control: <HistoryKindToggle kind={historyKind} onChange={setHistoryKind} /> }}
          wide
          className="border-0 bg-transparent p-6 shadow-none sm:p-7"
          testId="workload-card"
        />
        {related.length > 0 && (
          <section className="border-t border-border/60 px-6 pt-4 pb-6 sm:px-7" data-testid="workload-subject-related">
            <p className="mb-2 text-2xs font-semibold tracking-wide text-muted-foreground uppercase">{subject.kind === "team" ? "Members" : "Teams"}</p>
            <ul className="grid gap-x-8 gap-y-0.5 sm:grid-cols-2">
              {related.map((r) => (
                <li key={`${r.subject.kind}:${r.subject.id}`}>
                  <button type="button" onClick={() => onGo(r.subject)} className="grid w-full grid-cols-[minmax(0,1fr)_5rem_auto] items-center gap-3 rounded-md px-1.5 py-1.5 text-left text-xs hover:bg-accent/60" data-testid="workload-subject-related-row">
                    <span className="flex min-w-0 items-center gap-2">
                      {r.icon}
                      <span className="truncate font-medium">{r.name}</span>
                    </span>
                    <span className="h-1.5 overflow-hidden rounded-full bg-foreground/10" aria-hidden>
                      <span className={cn("block h-full rounded-full", levelBgClass(r.gauge.level))} style={{ width: `${Math.min(1, (r.gauge.fill ?? 0) / 1.5) * 100}%` }} />
                    </span>
                    <span className="flex items-center gap-2 whitespace-nowrap tabular-nums">
                      <span className="font-semibold">{fillPercent(r.gauge)}</span>
                      <span className={cn("w-20 text-[11px]", levelTextClass(r.gauge.level))}>{levelLabel(r.gauge.level)}</span>
                      <span className="hidden text-[11px] text-muted-foreground sm:inline">{hoursLeftText(r.gauge)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Export PDF for a signed-in reader: the report, with every team's workload as
 * the Workload tab's chart draws it. The public link uses the plain button.
 */
export function WorkloadExportButton({ view, meta }: { view: DashboardViewProps; meta: ExportMeta }) {
  const ws = useWorkspaceOptional()!;
  const inputs = useWorkloadInputs(view.facts);
  const workload = React.useMemo<ExportWorkload | null>(() => {
    if (!inputs) return null;
    const rows = workloadTeams(ws.teams).map((team) => {
      const gauge = gaugeFor(inputs, { kind: "team", teamId: team.id });
      const hours = (bucket: string) => workloadBuckets(gauge).find((b) => b.bucket === bucket)?.hours ?? 0;
      return { name: team.name, fill: gauge.fill, level: levelLabel(gauge.level), load: gauge.loadHours, capacity: gauge.capacityHours, parts: { underWay: hours("underWay"), scheduled: hours("scheduled"), overdue: hours("overdue") } };
    });
    const to = rows.length ? gaugeFor(inputs, { kind: "team", teamId: workloadTeams(ws.teams)[0]!.id }).window.to : inputs.today;
    return { windowDays: inputs.settings.windowDays, to: formatShortDate(to), rows };
  }, [inputs, ws.teams]);
  return <ExportDashboardButton view={view} meta={meta} workload={workload} />;
}

/** The team's own icon in its colour, as the sidebar shows it. */
function TeamMark({ team, small = false }: { team: Team; small?: boolean }) {
  return (
    <span className={cn("grid shrink-0 place-items-center", small ? "size-6 rounded-md" : "size-7 rounded-lg", colorClasses(team.color).soft)}>
      <DynamicIcon name={team.icon} className={small ? "size-3.5" : "size-4"} />
    </span>
  );
}
