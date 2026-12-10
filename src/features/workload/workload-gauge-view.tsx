"use client";

import { Gauge, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { AvatarStack } from "@/components/shared/user-avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { User, WorkloadBucket, WorkloadGauge, WorkloadHistoryPoint, WorkloadLevel, WorkloadPeriodKind, WorkloadTaskLine } from "@/domain";
import { formatHours, WORKLOAD_BUCKET_LABELS, WORKLOAD_LEVEL_LABELS, workloadBuckets } from "@/domain";
import { Freshness } from "@/features/dashboard/dashboard-controls";
import { AMOUNT_CELL, AMOUNT_HOVER, Segmented } from "@/features/dashboard/drill/task-list-dialog";
import { PersonName } from "@/features/members/person-chip";
import { useWorkspace } from "@/features/workspace/workspace-context";
import { formatShortDate } from "@/lib/dates/dates";
import { cn } from "@/lib/utils";
import { useRise } from "./use-rise";
import { WorkloadHistoryLine } from "./workload-history-line";

/**
 * The workload gauge, drawn: an arc of ticks from 0 to 150% of capacity with a
 * mark at 100%, the level as a word, the counts under it, one sentence, and
 * what makes it up. Every row opens the tasks or the people behind it, each
 * with its own arithmetic, so the figure can be added up by hand.
 */

type GaugeLevel = WorkloadGauge["level"];

const LEVEL_TEXT: Record<GaugeLevel, string> = {
  idle: "text-violet-400",
  light: "text-sky-500",
  steady: "text-emerald-500",
  busy: "text-yellow-500 dark:text-yellow-400",
  stretched: "text-orange-500",
  overloaded: "text-red-500",
  away: "text-slate-400",
  unknown: "text-slate-400",
};
const LEVEL_BG: Record<GaugeLevel, string> = {
  idle: "bg-violet-400",
  light: "bg-sky-500",
  steady: "bg-emerald-500",
  busy: "bg-yellow-400",
  stretched: "bg-orange-500",
  overloaded: "bg-red-500",
  away: "bg-slate-400",
  unknown: "bg-slate-400",
};

export function levelLabel(level: GaugeLevel): string {
  if (level === "away") return "Away";
  if (level === "unknown") return "No data";
  return WORKLOAD_LEVEL_LABELS[level as WorkloadLevel];
}

export function fillPercent(gauge: Pick<WorkloadGauge, "fill">, { short = false }: { short?: boolean } = {}): string {
  if (gauge.fill === null) return "–";
  // A tiny arc has room for three digits.
  if (short && gauge.fill >= 10) return ">999%";
  return `${Math.round(gauge.fill * 100)}%`;
}

/** The fill in a few words: "62% capacity", or why there is none. */
export function fillWords(gauge: Pick<WorkloadGauge, "fill" | "level">, { short = false }: { short?: boolean } = {}): string {
  if (gauge.level === "away") return "No hours available";
  if (gauge.level === "unknown") return "No estimates";
  return short ? fillPercent(gauge) : `${fillPercent(gauge)} capacity`;
}

export function levelTextClass(level: GaugeLevel): string {
  return LEVEL_TEXT[level];
}

export function levelBgClass(level: GaugeLevel): string {
  return LEVEL_BG[level];
}

/** Hours left in the window against the hours available, in whole hours: "55/148 h", or "−20/148 h" when the load is over. */
export function hoursLeftText(gauge: Pick<WorkloadGauge, "capacityHours" | "loadHours">): string {
  const left = Math.round(gauge.capacityHours - gauge.loadHours);
  return `${left < 0 ? "−" : ""}${Math.abs(left).toLocaleString()}/${Math.round(gauge.capacityHours).toLocaleString()} h`;
}

/** The same, red when the load is over the hours available. */
export function HoursLeft({ gauge, className }: { gauge: Pick<WorkloadGauge, "capacityHours" | "loadHours">; className?: string }) {
  const over = gauge.loadHours - gauge.capacityHours >= 0.5;
  return (
    <span className={cn("tabular-nums", over && "font-medium text-red-600 dark:text-red-400", className)} title={over ? `${formatHours(gauge.loadHours - gauge.capacityHours)} over the hours available` : `${formatHours(Math.max(0, gauge.capacityHours - gauge.loadHours))} left of ${formatHours(gauge.capacityHours)}`} data-testid="workload-hours-left">
      {hoursLeftText(gauge)}
    </span>
  );
}

/** The arc runs to this much of capacity; anything over sits at its end. */
const ARC_MAX = 1.5;
const SWEEP = 90; // degrees either side of straight up: a half circle

function polar(cx: number, cy: number, r: number, deg: number) {
  const rad = ((deg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

/**
 * The arc of ticks: filled up to the fill in the level's colour, the rest
 * faint, and a longer tick at 100%. `size`
 * is its width in pixels; the word sits inside it. The ticks fill in from 0
 * when it is drawn and move to a new fill when it changes.
 */
export function GaugeArc({ gauge, size = 280, fluid = false, ticks = 43, labels = false, children, testId }: { gauge: Pick<WorkloadGauge, "fill" | "level">; size?: number; /** Fill the width given, up to `size`. */ fluid?: boolean; ticks?: number; /** 0, 100% and 150% around the arc. */ labels?: boolean; children?: React.ReactNode; testId?: string }) {
  const value = gauge.fill === null || gauge.fill <= 0 ? null : Math.min(gauge.fill, ARC_MAX) / ARC_MAX;
  const shown = useRise(value ?? 0);
  const cx = 100;
  const cy = 96;
  const angle = (at: number) => -SWEEP + 2 * SWEEP * at;
  const small = ticks <= 20;
  const mark = (at: number, text: string, anchor: "start" | "middle" | "end") => {
    // The ends sit under the arc; anything between, just outside it.
    const end = at === 0 || at === 1;
    const p = polar(cx, cy, end ? 80 : 101, angle(at));
    return (
      <text x={p.x} y={end ? cy + 13 : p.y} textAnchor={anchor} className="fill-muted-foreground text-[7px]">
        {text}
      </text>
    );
  };
  return (
    <div className="relative mx-auto" style={fluid ? { width: "100%", maxWidth: size, aspectRatio: labels ? "200 / 112" : "200 / 104" } : { width: size, height: size * 0.52 }} data-testid={testId}>
      <svg viewBox={labels ? "0 0 200 112" : "0 0 200 104"} className="absolute inset-0 size-full overflow-visible" aria-hidden>
        {Array.from({ length: ticks }, (_, i) => {
          const at = i / (ticks - 1);
          // Capacity: the tick at 100% runs longer than the rest. The count is
          // one more than a multiple of three, so one tick lands on it exactly.
          const full = Math.abs(at - 1 / ARC_MAX) < 0.5 / (ticks - 1);
          const a = polar(cx, cy, full ? (small ? 60 : 64) : small ? 68 : 72, angle(at));
          const b = polar(cx, cy, full ? 94 : 88, angle(at));
          const filled = value !== null && shown > 0 && at <= shown + 1e-9;
          return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeWidth={small ? 5 : 2.6} strokeLinecap="round" className={cn("stroke-current", filled ? LEVEL_TEXT[gauge.level] : "text-muted-foreground/25")} />;
        })}
        {labels && (
          <>
            {mark(0, "0", "middle")}
            {mark(1 / ARC_MAX, "100%", "start")}
            {mark(1, "150%", "middle")}
          </>
        )}
      </svg>
      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center text-center">{children}</div>
    </div>
  );
}

/** A small arc with the fill inside, for hover cards and lists. */
export function MiniGauge({ gauge, size = 56, className }: { gauge: Pick<WorkloadGauge, "fill" | "level">; size?: number; className?: string }) {
  // Solid, not ticks: at this size ticks read as a broken line.
  const value = gauge.fill === null || gauge.fill <= 0 ? 0 : Math.min(gauge.fill, ARC_MAX) / ARC_MAX;
  const arc = "M 22 92 A 78 78 0 0 1 178 92";
  const full = { a: polar(100, 92, 60, -SWEEP + (2 * SWEEP) / ARC_MAX), b: polar(100, 92, 98, -SWEEP + (2 * SWEEP) / ARC_MAX) };
  return (
    <div className={cn("relative shrink-0", className)} style={{ width: size, height: size * 0.58 }} data-testid="workload-mini-gauge" data-level={gauge.level}>
      <svg viewBox="0 0 200 116" className="absolute inset-0 size-full overflow-visible" aria-hidden>
        <path d={arc} fill="none" strokeWidth={22} strokeLinecap="round" className="stroke-muted-foreground/20" />
        {value > 0 && <path d={arc} fill="none" strokeWidth={22} strokeLinecap="round" pathLength={100} strokeDasharray={`${value * 100} 100`} className={cn("stroke-current", LEVEL_TEXT[gauge.level])} />}
        {/* Capacity: 100%. */}
        <line x1={full.a.x} y1={full.a.y} x2={full.b.x} y2={full.b.y} strokeWidth={5} strokeLinecap="round" className="stroke-foreground/60" />
      </svg>
    </div>
  );
}

function windowWords(gauge: WorkloadGauge): string {
  return `the next ${gauge.window.days} working days`;
}

export type WorkloadFocus = { kind: "tasks"; bucket: WorkloadBucket | "all" } | { kind: "people" };

/** The rows under the gauge: the load by kind, then the hours available. */
export function WorkloadBreakdown({ gauge, onOpen }: { gauge: WorkloadGauge; onOpen: (focus: WorkloadFocus) => void }) {
  const buckets = workloadBuckets(gauge).filter((b) => b.items > 0);
  const away = gauge.people.reduce((sum, p) => sum + p.away, 0);
  const daysAway = gauge.people.reduce((sum, p) => sum + p.daysAway, 0);
  const scale = Math.max(gauge.loadHours, gauge.capacityHours + away, 1);
  // The bars grow from nothing when the card is drawn.
  const grow = useRise(1);
  return (
    <div data-testid="workload-breakdown">
      <p className="mb-1 text-2xs font-semibold tracking-wide text-muted-foreground uppercase">What makes it up</p>
      {buckets.length === 0 && <p className="py-1 text-xs text-muted-foreground">No open work in {windowWords(gauge)}.</p>}
      {/* One grid for every row, so the bars and the figures line up. */}
      <div className="grid grid-cols-[max-content_minmax(2rem,1fr)_max-content_max-content] gap-x-3">
        {buckets.map((b) => (
          <Row key={b.bucket} label={WORKLOAD_BUCKET_LABELS[b.bucket]} hours={b.counted ? formatHours(b.hours) : null} count={countOf(b.items, "item")} share={b.counted ? (b.hours / scale) * grow : 0} tone={b.bucket === "overdue" ? "bg-red-500" : LEVEL_BG[gauge.level]} onClick={() => onOpen({ kind: "tasks", bucket: b.bucket })} testId={`workload-row-${b.bucket}`} />
        ))}
        <div className="col-span-4 my-1.5 border-t border-border/60" />
        <Row label="Hours available" hours={<HoursLeft gauge={gauge} />} count={countOf(gauge.people.length, "person", "people")} share={(gauge.capacityHours / scale) * grow} tone="bg-foreground/40" onClick={() => onOpen({ kind: "people" })} testId="workload-row-capacity" />
        {away > 0 && <Row label="Leave and closures" hours={`−${formatHours(away)}`} count={`${Math.round(daysAway * 10) / 10} d`} share={(away / scale) * grow} tone="bg-foreground/20" onClick={() => onOpen({ kind: "people" })} testId="workload-row-away" />}
      </div>
    </div>
  );
}

const countOf = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A row of the breakdown. No `hours`: shown, not counted (no date, or no estimate). */
function Row({ label, hours, count, share, tone, onClick, testId }: { label: string; hours: React.ReactNode | null; count: string; share: number; tone: string; onClick: () => void; testId: string }) {
  return (
    <button type="button" onClick={onClick} title={hours === null ? "Not counted in the load: no date or no estimate" : undefined} className="group col-span-4 -mx-1.5 grid grid-cols-subgrid items-center rounded-md px-1.5 py-1 text-left text-xs hover:bg-muted/60" data-testid={testId}>
      <span className="whitespace-nowrap text-muted-foreground group-hover:text-foreground">{label}</span>
      <span className="h-1.5 overflow-hidden rounded-full bg-foreground/10">
        <span className={cn("block h-full rounded-full", tone)} style={{ width: `${Math.max(0, Math.min(1, share)) * 100}%` }} />
      </span>
      <span className={cn("text-right whitespace-nowrap tabular-nums", hours === null ? "text-muted-foreground" : "font-medium")}>{hours ?? "—"}</span>
      <span className="text-right whitespace-nowrap text-muted-foreground tabular-nums">{count}</span>
    </button>
  );
}

/**
 * The card while its figures are read: plain blocks where the gauge, the rows
 * and the history will be. `wide` matches the card's own wide layout.
 */
export function WorkloadGaugeSkeleton({ wide = false, history = true, className, testId = "workload-loading" }: { wide?: boolean; history?: boolean; className?: string; testId?: string }) {
  return (
    <section className={cn("rounded-2xl border border-border/70 bg-card p-4 shadow-xs sm:p-5", wide && "@container", className)} data-testid={testId} aria-busy="true" aria-label="Loading workload">
      <div className="flex items-center gap-2">
        <Skeleton className="size-7 rounded-lg" />
        <Skeleton className="h-4 w-36" />
      </div>
      <div className={cn("mt-4 grid gap-4", wide && "@2xl:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] @2xl:gap-8")}>
        <Skeleton className="h-44 rounded-xl" />
        <div className="space-y-4">
          <Skeleton className="h-24 rounded-xl" />
          {history && <Skeleton className="h-16 rounded-xl" />}
        </div>
      </div>
    </section>
  );
}

/** The full card: the arc, the word, the counts, the sentence and the rows. */
export function WorkloadGaugeCard({ gauge, title = "Current workload", titleNode, subtitle, icon, history, wide = false, live, className, testId = "workload-gauge" }: { gauge: WorkloadGauge; /** Its own read's freshness: a Live badge in the header. Left out where the page already shows one. */ live?: { refreshing: boolean; stale: boolean }; /** Arc on the left, breakdown and history on the right, where the card has the room. */ wide?: boolean; title?: string; /** Shown in place of `title` in the header (a person's name that opens their card); `title` still names the list. */ titleNode?: React.ReactNode; subtitle?: React.ReactNode; /** In place of the gauge icon: a face, for a person. */ icon?: React.ReactNode; /** The line under the breakdown, with its Weekly / Monthly switch when it carries one. */ history?: { points: readonly WorkloadHistoryPoint[]; kind: WorkloadPeriodKind; control?: React.ReactNode }; className?: string; testId?: string }) {
  const [focus, setFocus] = React.useState<WorkloadFocus | null>(null);
  // The percentage counts up with the arc.
  const counting = useRise(gauge.fill ?? 0);
  return (
    <section className={cn("rounded-2xl border border-border/70 bg-card p-4 shadow-xs sm:p-5", wide && "@container", className)} data-testid={testId} data-level={gauge.level}>
      <header className="flex items-center gap-2">
        {icon ?? (
          <span className="grid size-7 place-items-center rounded-lg bg-muted">
            <Gauge className="size-4 text-muted-foreground" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="text-[14px] leading-tight font-semibold">{titleNode ?? title}</h2>
          <p className="truncate text-2xs text-muted-foreground">{subtitle ?? `Next ${gauge.window.days} working days, to ${formatShortDate(gauge.window.to)}`}</p>
        </div>
        {live && <Freshness refreshing={live.refreshing} failed={live.stale} testId={`${testId}-live`} upToDate="Up to date with the boards. Reads again every minute." />}
      </header>
      <div className={cn(wide && "@2xl:grid @2xl:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] @2xl:items-center @2xl:gap-8")}>
      <div>
      <button type="button" className="mt-2 block w-full rounded-xl focus-visible:outline-2" onClick={() => setFocus({ kind: "tasks", bucket: "all" })} aria-label="Show the tasks behind this">
        <GaugeArc gauge={gauge} size={360} fluid labels testId="workload-arc">
          <span className="mb-1 text-[15px] font-semibold text-foreground/85 tabular-nums" data-testid="workload-fill">
            {fillWords({ ...gauge, fill: gauge.fill === null ? null : counting })}
          </span>
          <span className={cn("leading-none font-semibold tracking-tight", "text-[26px]", LEVEL_TEXT[gauge.level])} data-testid="workload-level">
            {levelLabel(gauge.level)}
          </span>
        </GaugeArc>
      </button>
      <p className="mt-1 text-center text-xs font-medium tabular-nums" data-testid="workload-counts">
        {gauge.taskCount} {gauge.taskCount === 1 ? "task" : "tasks"} · {gauge.assetUnits} {gauge.assetUnits === 1 ? "asset" : "assets"}
      </p>
      </div>
      <div className={cn(wide && "@2xl:border-l @2xl:border-border/60 @2xl:pl-8")}>
        <div className={cn("mt-4", wide && "@2xl:mt-0")}>
          <WorkloadBreakdown gauge={gauge} onOpen={setFocus} />
        </div>
        {history && <WorkloadHistoryLine points={history.points} kind={history.kind} colorClass={LEVEL_TEXT[gauge.level === "away" || gauge.level === "unknown" ? "light" : gauge.level]} control={history.control} />}
      </div>
      </div>
      <WorkloadDetailDialog gauge={gauge} focus={focus} onFocus={setFocus} title={title} />
    </section>
  );
}

/** The task list's groups, in the order they are read; each is a filter at the top of the list. */
const DETAIL_GROUPS: Array<{ key: WorkloadBucket; label: string }> = [
  { key: "overdue", label: WORKLOAD_BUCKET_LABELS.overdue },
  { key: "underWay", label: WORKLOAD_BUCKET_LABELS.underWay },
  { key: "scheduled", label: WORKLOAD_BUCKET_LABELS.scheduled },
  { key: "undated", label: WORKLOAD_BUCKET_LABELS.undated },
  { key: "noEstimate", label: WORKLOAD_BUCKET_LABELS.noEstimate },
];

/** The colour each group wears, as the dashboard's list colours a status. */
const BUCKET_DOT: Record<WorkloadBucket, string> = { overdue: "bg-red-500", underWay: "bg-orange-500", scheduled: "bg-sky-500", undated: "bg-muted-foreground/40", noEstimate: "bg-muted-foreground/40" };

const DETAIL_SORTS = [
  { key: "hours", label: "Hours" },
  { key: "due", label: "Due date" },
  { key: "name", label: "Name" },
] as const;
type DetailSort = (typeof DETAIL_SORTS)[number]["key"];

/** Where a line's hours came from, in words: "200 Print assets × 0.5 h", or the task's Size. */
export function sourceText(line: WorkloadTaskLine): string {
  if (line.part.rate) return `${line.part.units} ${line.part.type} × ${formatHours(line.part.rate)}`;
  const source = line.task.source;
  if (source.kind === "size") {
    const span = source.fromHours === null ? formatHours(source.toHours) : `${formatHours(source.fromHours).replace(" h", "")}–${formatHours(source.toHours)}`;
    return `Size ${source.size}: ${span}, middle ${formatHours(line.task.hours ?? 0)}`;
  }
  if (source.kind === "assets") {
    if (source.lines.length === 0) return "All assets done";
    return source.lines.map((l) => (l.rate > 0 ? `${l.units} ${l.type} × ${formatHours(l.rate)}` : `${l.units} ${l.type} (no rate)`)).join(" + ");
  }
  return "No Size and no rated assets";
}

/** How a line's counted hours were worked out, shortly: "48 h × 77% in window", "6 h × 1/2". */
function workingText(line: WorkloadTaskLine): string {
  if (line.bucket === "undated") return "No due date";
  if (line.bucket === "noEstimate") return "No estimate";
  const parts = [formatHours(line.part.hours ?? 0)];
  if (line.share !== 1) {
    const n = 1 / line.share;
    parts.push(Math.abs(n - Math.round(n)) < 1e-6 ? `1/${Math.round(n)}` : `${Math.round(line.share * 100)}%`);
  }
  if (line.inWindow !== 1) parts.push(`${Math.round(line.inWindow * 100)}% in window`);
  return parts.length === 1 ? "All of it" : parts.join(" × ");
}

const isCounted = (bucket: WorkloadBucket) => bucket !== "undated" && bucket !== "noEstimate";

/** Most pressing first: the group a task shows when its lines are in several. */
const BUCKET_ORDER: WorkloadBucket[] = ["overdue", "underWay", "scheduled", "undated", "noEstimate"];

/** A task with its lines folded into one row: their hours summed, its most pressing group, everyone on it, the span of its due dates. */
interface TaskRow {
  task: WorkloadTaskLine["task"];
  lines: WorkloadTaskLine[];
  counted: number;
  bucket: WorkloadBucket;
  buckets: WorkloadBucket[];
  firstDue: string | null;
  lastDue: string | null;
  owners: string[];
}

function foldByTask(lines: readonly WorkloadTaskLine[]): TaskRow[] {
  const byTask = new Map<string, WorkloadTaskLine[]>();
  for (const line of lines) byTask.set(line.task.id, [...(byTask.get(line.task.id) ?? []), line]);
  return [...byTask.values()].map((group) => {
    const buckets = BUCKET_ORDER.filter((b) => group.some((l) => l.bucket === b));
    const dues = group.map((l) => l.part.dueDate).filter((d): d is string => !!d).sort();
    return {
      task: group[0]!.task,
      lines: group,
      counted: group.reduce((sum, l) => sum + l.counted, 0),
      bucket: buckets[0]!,
      buckets,
      firstDue: dues[0] ?? null,
      lastDue: dues.at(-1) ?? null,
      owners: [...new Set(group.flatMap((l) => l.part.owners))],
    };
  });
}

/** Lines or Tasks in the lists behind a gauge: kept in this browser. */
const ROWS_KEY = "streamline.workload.detailRows";

/**
 * The lists behind the gauge, laid out as the dashboard's task list: a header
 * with the totals, filters for this list alone, a table with the hours in a
 * tinted column, and the total at the foot. Tasks: each counted piece with its
 * group, people and dates, and how its hours were worked out. People: each
 * person's hours in the window, before and after time off. The totals at the
 * foot are the gauge's own figures.
 */
export function WorkloadDetailDialog({ gauge, focus, onFocus, title }: { gauge: WorkloadGauge; focus: WorkloadFocus | null; onFocus: (focus: WorkloadFocus | null) => void; title: string }) {
  const ws = useWorkspace();
  const router = useRouter();
  const [query, setQuery] = React.useState("");
  const [sort, setSort] = React.useState<DetailSort>("hours");
  // One row per asset line, or per task with its lines folded together.
  const [byTask, setByTask] = React.useState(() => {
    try {
      return window.localStorage.getItem(ROWS_KEY) === "tasks";
    } catch {
      return false;
    }
  });
  const chooseRows = (tasks: boolean) => {
    setByTask(tasks);
    try {
      window.localStorage.setItem(ROWS_KEY, tasks ? "tasks" : "lines");
    } catch {
      /* a remembered choice only */
    }
  };
  // Opened afresh: no search left over, biggest first.
  const [wasOpen, setWasOpen] = React.useState(false);
  if ((focus !== null) !== wasOpen) {
    setWasOpen(focus !== null);
    if (focus !== null) {
      setQuery("");
      setSort("hours");
    }
  }
  const onPeople = focus?.kind === "people";
  const bucket = focus?.kind === "tasks" ? focus.bucket : "all";
  const q = query.trim().toLowerCase();

  const rows = React.useMemo(() => {
    const kept = gauge.lines.filter(
      (l) => (bucket === "all" || l.bucket === bucket) && (!q || l.task.name.toLowerCase().includes(q) || (l.task.ticket ?? "").toLowerCase().includes(q) || l.task.boardName.toLowerCase().includes(q) || l.part.label.toLowerCase().includes(q)),
    );
    const due = (l: WorkloadTaskLine) => l.part.dueDate ?? "9999";
    return kept.sort((a, b) =>
      sort === "hours" ? b.counted - a.counted || due(a).localeCompare(due(b)) : sort === "due" ? due(a).localeCompare(due(b)) || b.counted - a.counted : a.task.name.localeCompare(b.task.name) || b.counted - a.counted,
    );
  }, [gauge.lines, bucket, q, sort]);
  const taskRows = React.useMemo(() => {
    const due = (r: TaskRow) => r.firstDue ?? "9999";
    return foldByTask(rows).sort((a, b) =>
      sort === "hours" ? b.counted - a.counted || due(a).localeCompare(due(b)) : sort === "due" ? due(a).localeCompare(due(b)) || b.counted - a.counted : a.task.name.localeCompare(b.task.name) || b.counted - a.counted,
    );
  }, [rows, sort]);
  const allTasks = React.useMemo(() => new Set(gauge.lines.map((l) => l.task.id)).size, [gauge.lines]);
  const people = gauge.people.filter((p) => !q || p.person.name.toLowerCase().includes(q));
  const shown = rows.reduce((sum, l) => sum + l.counted, 0);
  const narrowed = q !== "" || (!onPeople && bucket !== "all");
  // Counted as the rows are shown: lines, or the tasks with a line in the group.
  const countOf = (lines: readonly WorkloadTaskLine[]) => (byTask ? new Set(lines.map((l) => l.task.id)).size : lines.length);
  const groups = [{ key: "all" as const, label: "All", count: countOf(gauge.lines) }, ...DETAIL_GROUPS.map((g) => ({ ...g, count: countOf(gauge.lines.filter((l) => l.bucket === g.key)) })).filter((g) => g.count > 0)];
  const hrefOf = (line: Pick<WorkloadTaskLine, "task">) => {
    const board = ws.boardById(line.task.boardId);
    return board ? ws.boardPath(board, { itemId: line.task.id }) : null;
  };
  const today = new Date().toISOString().slice(0, 10);

  return (
    <Dialog open={focus !== null} onOpenChange={(open) => !open && onFocus(null)}>
      <DialogContent size="xl" className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 p-0 sm:max-w-[1100px]" data-testid="workload-detail">
        <DialogHeader className="border-b border-border/60 px-5 pt-4 pb-3">
          <DialogTitle className="flex items-baseline gap-2 pr-8">
            {title}
            <span className={cn("text-[13px] font-semibold", LEVEL_TEXT[gauge.level])}>{levelLabel(gauge.level)}</span>
            <span className="text-[13px] font-normal text-muted-foreground tabular">{fillWords(gauge)}</span>
          </DialogTitle>
          <DialogDescription className="tabular-nums" data-testid="workload-detail-hours">
            {formatHours(gauge.loadHours)} of {formatHours(gauge.capacityHours)} · {formatShortDate(gauge.window.from)} – {formatShortDate(gauge.window.to)}
          </DialogDescription>
        </DialogHeader>

        {/* Filters for this list only. */}
        <div className="flex flex-wrap items-center gap-2 border-b border-border/60 px-5 py-2.5">
          <Segmented
            label="Show"
            value={onPeople ? "people" : byTask ? "tasks" : "lines"}
            onChange={(v) => {
              if (v === "people") return onFocus({ kind: "people" });
              chooseRows(v === "tasks");
              if (onPeople) onFocus({ kind: "tasks", bucket: "all" });
            }}
            options={[
              { key: "lines", label: `Lines ${gauge.lines.length}`, testId: "workload-rows-lines" },
              { key: "tasks", label: `Tasks ${allTasks}`, testId: "workload-rows-tasks" },
              { key: "people", label: `People ${gauge.people.length}`, testId: "workload-tab-people" },
            ]}
          />
          <div className="relative w-full max-w-56">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={onPeople ? "Search people" : "Search name, ticket or board"} aria-label={onPeople ? "Search these people" : "Search these tasks"} className="h-8 pl-8 text-[13px]" data-testid="workload-detail-search" />
          </div>
          {!onPeople && groups.length > 2 && (
            <Segmented label="Group" value={bucket} onChange={(v) => onFocus({ kind: "tasks", bucket: v })} options={groups.map((g) => ({ key: g.key, label: `${g.label} ${g.count}`, testId: `workload-group-${g.key}` }))} />
          )}
          {!onPeople && (
            <label className="ml-auto flex items-center gap-1.5 text-2xs text-muted-foreground">
              Sort
              <select value={sort} onChange={(e) => setSort(e.target.value as DetailSort)} className="h-8 rounded-md border border-border/70 bg-card px-2 text-[13px] text-foreground" data-testid="workload-detail-sort">
                {DETAIL_SORTS.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {narrowed && (
            <Button
              variant="ghost"
              size="sm"
              className={cn("h-8 px-2 text-2xs", onPeople && "ml-auto")}
              onClick={() => {
                setQuery("");
                if (!onPeople) onFocus({ kind: "tasks", bucket: "all" });
              }}
              data-testid="workload-show-all"
            >
              <X className="size-3.5" /> Clear
            </Button>
          )}
        </div>

        <div className="scrollbar-thin min-h-0 flex-1 overflow-auto">
          {onPeople ? (
            people.length === 0 ? (
              <p className="px-5 py-14 text-center text-[13px] text-muted-foreground">{gauge.people.length === 0 ? "Nobody here." : "Nobody matches."}</p>
            ) : (
              <table className="w-full min-w-[640px] border-collapse text-[13px]" data-testid="workload-people-table">
                <thead className="sticky top-0 z-10 bg-card text-2xs font-medium text-muted-foreground">
                  <tr className="border-b border-border/60">
                    <th className="py-2 pr-3 pl-5 text-left font-medium">Person</th>
                    <th className={cn(AMOUNT_CELL, "bg-accent-soft py-2 text-foreground")}>Hours</th>
                    <th className="w-36 py-2 pr-3 pl-4 text-left font-medium">Full window</th>
                    <th className="w-44 py-2 pr-3 text-left font-medium">Leave and closures</th>
                    <th className="w-44 py-2 pr-5 text-left font-medium">Shared</th>
                  </tr>
                </thead>
                <tbody>
                  {people.map((p) => {
                    const others = Math.round(1 / p.share) - 1;
                    const user = ws.userById(p.person.id);
                    return (
                      <tr key={p.person.id} className="border-b border-border/40" data-testid="workload-person-line">
                        <td className="max-w-0 py-2.5 pr-3 pl-5">
                          <span className="flex min-w-0 items-center gap-2">
                            {user && <AvatarStack users={[user]} size="xs" />}
                            <PersonName userId={p.person.id} className="truncate font-medium">
                              {p.person.name}
                            </PersonName>
                          </span>
                        </td>
                        <td className={cn(AMOUNT_CELL, "py-2.5 font-semibold")}>{formatHours(p.hours)}</td>
                        <td className="py-2.5 pr-3 pl-4 text-muted-foreground tabular">{formatHours(p.gross)}</td>
                        <td className="py-2.5 pr-3 text-muted-foreground tabular">{p.daysAway > 0 ? `${Math.round(p.daysAway * 10) / 10} d · −${formatHours(p.away)}` : "—"}</td>
                        <td className="py-2.5 pr-5 text-muted-foreground">{others > 0 ? `With ${others} other ${others === 1 ? "team" : "teams"}` : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )
          ) : rows.length === 0 ? (
            <p className="px-5 py-14 text-center text-[13px] text-muted-foreground">{gauge.lines.length === 0 ? "No tasks here." : "Nothing matches these filters."}</p>
          ) : (
            <table className="w-full min-w-[900px] border-collapse text-[13px]" data-testid="workload-task-table">
              <thead className="sticky top-0 z-10 bg-card text-2xs font-medium text-muted-foreground">
                <tr className="border-b border-border/60">
                  <th className="w-24 py-2 pr-2 pl-5 text-left font-medium">Ticket</th>
                  <th className="py-2 pr-3 text-left font-medium">Task</th>
                  <th className={cn(AMOUNT_CELL, "bg-accent-soft py-2 text-foreground")}>Hours</th>
                  <th className="w-40 py-2 pr-3 pl-4 text-left font-medium">Worked out</th>
                  <th className="w-32 py-2 pr-3 text-left font-medium">Group</th>
                  <th className="w-24 py-2 pr-3 text-left font-medium">People</th>
                  <th className="w-44 py-2 pr-5 text-left font-medium">Dates</th>
                </tr>
              </thead>
              <tbody>
                {byTask && taskRows.map((row) => {
                  const href = hrefOf(row);
                  const open = href
                    ? () => {
                        onFocus(null);
                        router.push(href);
                      }
                    : undefined;
                  const owners = row.owners.map((id) => ws.userById(id)).filter((u): u is User => !!u);
                  const counted = row.lines.some((l) => isCounted(l.bucket));
                  const single = row.lines.length === 1 ? row.lines[0]! : null;
                  const late = row.firstDue !== null && row.firstDue < today;
                  return (
                    <tr
                      key={row.task.id}
                      onClick={open}
                      onKeyDown={open ? (e) => (e.key === "Enter" ? open() : undefined) : undefined}
                      tabIndex={open ? 0 : undefined}
                      className={cn("group/row border-b border-border/40", open && "cursor-pointer hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none")}
                      data-testid="workload-task-row"
                    >
                      <td className="py-2 pr-2 pl-5 font-mono text-2xs text-muted-foreground">{row.task.ticket ?? "—"}</td>
                      <td className="max-w-0 py-2 pr-3">
                        <p className="truncate font-medium" title={row.task.name}>
                          {row.task.name}
                        </p>
                        <p className="truncate text-2xs text-muted-foreground">
                          {single ? sourceText(single) : `${row.lines.length} asset lines`} · {row.task.boardName}
                        </p>
                      </td>
                      <td className={cn(AMOUNT_CELL, "py-2", counted ? "font-semibold" : "text-muted-foreground", open && AMOUNT_HOVER)}>{counted ? formatHours(row.counted) : "—"}</td>
                      <td className="truncate py-2 pr-3 pl-4 text-2xs text-muted-foreground tabular">{single ? workingText(single) : `Sum of ${row.lines.length} lines`}</td>
                      <td className="py-2 pr-3">
                        <span className="inline-flex max-w-full items-center gap-1.5" title={row.buckets.map((b) => WORKLOAD_BUCKET_LABELS[b]).join(", ")}>
                          <span aria-hidden className={cn("size-2 shrink-0 rounded-full", BUCKET_DOT[row.bucket])} />
                          <span className="truncate">{WORKLOAD_BUCKET_LABELS[row.bucket]}</span>
                          {row.buckets.length > 1 && <span className="shrink-0 text-2xs text-muted-foreground">+{row.buckets.length - 1}</span>}
                        </span>
                      </td>
                      <td className="py-2 pr-3">{owners.length ? <AvatarStack users={owners} size="xs" max={3} /> : <span className="text-muted-foreground">—</span>}</td>
                      <td className="py-2 pr-5 whitespace-nowrap tabular">
                        <span className={late ? "font-medium text-red-600 dark:text-red-400" : "text-muted-foreground"}>{row.firstDue ? formatShortDate(row.firstDue) : "No date"}</span>
                        {row.lastDue && row.lastDue !== row.firstDue && <span className="text-muted-foreground"> – {formatShortDate(row.lastDue)}</span>}
                      </td>
                    </tr>
                  );
                })}
                {!byTask && rows.map((line) => {
                  const href = hrefOf(line);
                  const open = href
                    ? () => {
                        onFocus(null);
                        router.push(href);
                      }
                    : undefined;
                  const owners = line.part.owners.map((id) => ws.userById(id)).filter((u): u is User => !!u);
                  const counted = isCounted(line.bucket);
                  const late = line.part.dueDate !== null && line.part.dueDate < today;
                  return (
                    <tr
                      key={`${line.task.id}:${line.part.label}:${line.part.dueDate}`}
                      onClick={open}
                      onKeyDown={open ? (e) => (e.key === "Enter" ? open() : undefined) : undefined}
                      tabIndex={open ? 0 : undefined}
                      className={cn("group/row border-b border-border/40", open && "cursor-pointer hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none")}
                      data-testid="workload-task-line"
                    >
                      <td className="py-2 pr-2 pl-5 font-mono text-2xs text-muted-foreground">{line.task.ticket ?? "—"}</td>
                      <td className="max-w-0 py-2 pr-3">
                        <p className="truncate font-medium" title={line.task.name}>
                          {line.task.name}
                        </p>
                        <p className="truncate text-2xs text-muted-foreground" title={sourceText(line)}>
                          {line.part.rate ? `${line.part.label} · ` : ""}
                          {sourceText(line)} · {line.task.boardName}
                        </p>
                      </td>
                      <td className={cn(AMOUNT_CELL, "py-2", counted ? "font-semibold" : "text-muted-foreground", open && AMOUNT_HOVER)}>{counted ? formatHours(line.counted) : "—"}</td>
                      <td className="truncate py-2 pr-3 pl-4 text-2xs text-muted-foreground tabular">{workingText(line)}</td>
                      <td className="py-2 pr-3">
                        <span className="inline-flex max-w-full items-center gap-1.5">
                          <span aria-hidden className={cn("size-2 shrink-0 rounded-full", BUCKET_DOT[line.bucket])} />
                          <span className="truncate">{WORKLOAD_BUCKET_LABELS[line.bucket]}</span>
                        </span>
                      </td>
                      <td className="py-2 pr-3">{owners.length ? <AvatarStack users={owners} size="xs" max={3} /> : <span className="text-muted-foreground">—</span>}</td>
                      <td className="py-2 pr-5 whitespace-nowrap tabular">
                        <span className="text-muted-foreground">{line.task.startDate && line.part.dueDate && line.task.startDate <= line.part.dueDate ? `${formatShortDate(line.task.startDate)} – ` : ""}</span>
                        <span className={late ? "font-medium text-red-600 dark:text-red-400" : "text-muted-foreground"}>{line.part.dueDate ? formatShortDate(line.part.dueDate) : "No date"}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {!onPeople && gauge.scope.kind === "team" && gauge.elsewhere.hours >= 0.05 && (
          <p className="border-t border-border/60 px-5 py-2.5 text-2xs text-muted-foreground" data-testid="workload-elsewhere">
            Also {formatHours(gauge.elsewhere.hours)} on these boards by other teams
            {gauge.elsewhere.people.length > 0 && (
              <>
                {": "}
                {gauge.elsewhere.people.map((id, i) => (
                  <React.Fragment key={id}>
                    {i > 0 && ", "}
                    <PersonName userId={id} className="text-foreground" />
                  </React.Fragment>
                ))}
              </>
            )}
            .
          </p>
        )}
        <footer className="flex items-center gap-3 border-t border-border/60 px-5 py-2.5 text-2xs text-muted-foreground">
          <span className="tabular">
            {onPeople
              ? `${people.length} of ${gauge.people.length} ${gauge.people.length === 1 ? "person" : "people"}`
              : byTask
                ? `${taskRows.length} of ${allTasks} ${allTasks === 1 ? "task" : "tasks"}`
                : `${rows.length} of ${gauge.lines.length} ${gauge.lines.length === 1 ? "line" : "lines"}`}
          </span>
          <span className="ml-auto flex items-baseline gap-2 text-[13px] font-semibold text-foreground">
            <span className="text-2xs font-medium text-muted-foreground">{onPeople ? "Hours available" : narrowed ? "Counted here" : "Hours counted"}</span>
            <span className="tabular" data-testid={onPeople ? "workload-people-total" : "workload-task-total"}>
              {formatHours(onPeople ? (narrowed ? people.reduce((sum, p) => sum + p.hours, 0) : gauge.capacityHours) : shown)}
            </span>
          </span>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
