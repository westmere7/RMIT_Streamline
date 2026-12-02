"use client";

import { Gauge } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import type { WorkloadBucket, WorkloadGauge, WorkloadHistoryPoint, WorkloadLevel, WorkloadPeriodKind, WorkloadTaskLine } from "@/domain";
import { formatHours, WORKLOAD_BUCKET_LABELS, WORKLOAD_LEVEL_LABELS, workloadBuckets } from "@/domain";
import { Freshness } from "@/features/dashboard/dashboard-controls";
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
        <Row label="Hours available" hours={formatHours(gauge.capacityHours)} count={countOf(gauge.people.length, "person", "people")} share={(gauge.capacityHours / scale) * grow} tone="bg-foreground/40" onClick={() => onOpen({ kind: "people" })} testId="workload-row-capacity" />
        {away > 0 && <Row label="Leave and closures" hours={`−${formatHours(away)}`} count={`${Math.round(daysAway * 10) / 10} d`} share={(away / scale) * grow} tone="bg-foreground/20" onClick={() => onOpen({ kind: "people" })} testId="workload-row-away" />}
      </div>
    </div>
  );
}

const countOf = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A row of the breakdown. No `hours`: shown, not counted (no date, or no estimate). */
function Row({ label, hours, count, share, tone, onClick, testId }: { label: string; hours: string | null; count: string; share: number; tone: string; onClick: () => void; testId: string }) {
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

/** The groups of the task list, in the order they are read. */
const DETAIL_GROUPS: Array<{ key: WorkloadBucket; label: string }> = [
  { key: "overdue", label: WORKLOAD_BUCKET_LABELS.overdue },
  { key: "underWay", label: WORKLOAD_BUCKET_LABELS.underWay },
  { key: "scheduled", label: WORKLOAD_BUCKET_LABELS.scheduled },
  { key: "undated", label: WORKLOAD_BUCKET_LABELS.undated },
  { key: "noEstimate", label: WORKLOAD_BUCKET_LABELS.noEstimate },
];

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

/** How a line's counted hours were worked out, shortly: "48 h × 77%", "6 h × ½". */
function workingText(line: WorkloadTaskLine): string {
  if (line.bucket === "undated") return "No due date";
  if (line.bucket === "noEstimate") return "No estimate";
  const parts = [formatHours(line.part.hours ?? 0)];
  if (line.share !== 1) {
    const n = 1 / line.share;
    parts.push(Math.abs(n - Math.round(n)) < 1e-6 ? `1/${Math.round(n)}` : `${Math.round(line.share * 100)}%`);
  }
  if (line.inWindow !== 1) parts.push(`${Math.round(line.inWindow * 100)}% in window`);
  return parts.length === 1 ? "all of it" : parts.join(" × ");
}

/**
 * The lists behind the gauge: each task with its hours and how much of them
 * counts, grouped the way the breakdown is; each person with their week, days
 * off and hours. The totals at the foot are the gauge's own figures.
 */
export function WorkloadDetailDialog({ gauge, focus, onFocus, title }: { gauge: WorkloadGauge; focus: WorkloadFocus | null; onFocus: (focus: WorkloadFocus | null) => void; title: string }) {
  const ws = useWorkspace();
  const bucket = focus?.kind === "tasks" ? focus.bucket : "all";
  const lines = gauge.lines.filter((l) => bucket === "all" || l.bucket === bucket);
  const shown = lines.reduce((sum, l) => sum + l.counted, 0);
  const linkOf = (line: WorkloadTaskLine) => {
    const board = ws.boardById(line.task.boardId);
    return board ? ws.boardPath(board, { itemId: line.task.id }) : null;
  };
  const groups = DETAIL_GROUPS.map((g) => ({
    ...g,
    lines: lines.filter((l) => l.bucket === g.key).sort((a, b) => b.counted - a.counted || (a.task.dueDate ?? "9999").localeCompare(b.task.dueDate ?? "9999")),
  })).filter((g) => g.lines.length > 0);
  const onPeople = focus?.kind === "people";
  return (
    <Dialog open={focus !== null} onOpenChange={(open) => !open && onFocus(null)}>
      <DialogContent size="lg" className="flex max-h-[86vh] flex-col gap-0 p-0" data-testid="workload-detail">
        <DialogHeader className="px-6 pt-6 pb-4">
          <DialogTitle className="flex items-center gap-3 text-base">
            <MiniGauge gauge={gauge} size={44} />
            <span className="min-w-0">
              {title} <span className="text-muted-foreground">·</span> <span className={LEVEL_TEXT[gauge.level]}>{levelLabel(gauge.level)}</span>
            </span>
          </DialogTitle>
          <DialogDescription className="tabular-nums" data-testid="workload-detail-hours">
            {formatHours(gauge.loadHours)} of {formatHours(gauge.capacityHours)} · {formatShortDate(gauge.window.from)} – {formatShortDate(gauge.window.to)}
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 px-6 pb-3">
          <div className="flex rounded-lg bg-muted p-0.5 text-xs" role="group" aria-label="Show">
            <SwitchButton on={!onPeople} onClick={() => onFocus({ kind: "tasks", bucket: "all" })} testId="workload-tab-all">
              Items <span className="tabular-nums">{gauge.lines.length}</span>
            </SwitchButton>
            <SwitchButton on={onPeople} onClick={() => onFocus({ kind: "people" })} testId="workload-tab-people">
              People <span className="tabular-nums">{gauge.people.length}</span>
            </SwitchButton>
          </div>
          {!onPeople && bucket !== "all" && (
            <button type="button" onClick={() => onFocus({ kind: "tasks", bucket: "all" })} className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground" data-testid="workload-show-all">
              {WORKLOAD_BUCKET_LABELS[bucket]} only · show all
            </button>
          )}
        </div>
        <div className="scrollbar-thin min-h-0 flex-1 overflow-auto border-t border-border/60">
          {onPeople ? (
            <ul data-testid="workload-people-table">
              {gauge.people.map((p) => {
                const facts: string[] = [];
                if (p.share !== 1) facts.push(`shared with ${Math.round(1 / p.share) - 1} other ${Math.round(1 / p.share) - 1 === 1 ? "team" : "teams"}`);
                if (p.daysAway > 0) facts.push(`${Math.round(p.daysAway * 10) / 10} d off (−${formatHours(p.away)})`);
                return (
                  <li key={p.person.id} className="flex items-center gap-4 border-b border-border/40 px-6 py-3" data-testid="workload-person-line">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        <PersonName userId={p.person.id}>{p.person.name}</PersonName>
                      </p>
                      {facts.length > 0 && <p className="truncate text-xs text-muted-foreground">{facts.join(" · ")}</p>}
                    </div>
                    <span className="text-sm font-semibold whitespace-nowrap tabular-nums">{formatHours(p.hours)}</span>
                  </li>
                );
              })}
            </ul>
          ) : groups.length === 0 ? (
            <p className="px-6 py-14 text-center text-sm text-muted-foreground">No tasks here.</p>
          ) : (
            <div data-testid="workload-task-table">
              {groups.map((group) => {
                const counted = group.key !== "undated" && group.key !== "noEstimate";
                return (
                  <section key={group.key}>
                    <h3 className="sticky top-0 z-10 flex items-baseline justify-between border-b border-border/40 bg-card/95 px-6 pt-4 pb-2 text-2xs font-semibold tracking-wide text-muted-foreground uppercase backdrop-blur">
                      <span>
                        {group.label} <span className="font-normal tabular-nums">{group.lines.length}</span>
                      </span>
                      <span className="font-normal tabular-nums normal-case">{counted ? formatHours(group.lines.reduce((sum, l) => sum + l.counted, 0)) : "not counted"}</span>
                    </h3>
                    <ul>
                      {group.lines.map((line) => {
                        const href = linkOf(line);
                        return (
                          <li key={`${line.task.id}:${line.part.label}:${line.part.dueDate}`} className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-start gap-x-6 gap-y-0.5 border-b border-border/30 px-6 py-3 sm:grid-cols-[minmax(0,1fr)_auto_5.5rem]" data-testid="workload-task-line">
                            <div className="min-w-0">
                              {href ? (
                                <Link href={href} className="block truncate text-sm font-medium hover:underline">
                                  {line.task.name}
                                </Link>
                              ) : (
                                <span className="block truncate text-sm font-medium">{line.task.name}</span>
                              )}
                              <p className="truncate text-xs text-muted-foreground" title={sourceText(line)}>
                                {line.part.rate ? `${line.part.label} · ` : ""}
                                {sourceText(line)} · {line.task.boardName}
                              </p>
                            </div>
                            <p className="hidden pt-0.5 text-xs whitespace-nowrap text-muted-foreground tabular-nums sm:block">
                              {line.task.startDate && line.part.dueDate && line.task.startDate <= line.part.dueDate ? `${formatShortDate(line.task.startDate)} – ` : ""}
                              {line.part.dueDate ? formatShortDate(line.part.dueDate) : "No date"}
                            </p>
                            <div className="text-right">
                              <p className={cn("text-sm whitespace-nowrap tabular-nums", counted ? "font-semibold" : "text-muted-foreground")}>{counted ? formatHours(line.counted) : "—"}</p>
                              <p className="text-2xs whitespace-nowrap text-muted-foreground tabular-nums">{workingText(line)}</p>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </div>
        {!onPeople && gauge.scope.kind === "team" && gauge.elsewhere.hours >= 0.05 && (
          <p className="border-t border-border/60 px-6 py-2.5 text-xs text-muted-foreground" data-testid="workload-elsewhere">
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
        <div className="flex items-baseline justify-between border-t border-border/60 px-6 py-3.5 text-sm font-semibold">
          <span>{onPeople ? "Hours available" : bucket === "all" ? "Hours counted" : `${WORKLOAD_BUCKET_LABELS[bucket]}, counted`}</span>
          <span className="tabular-nums" data-testid={onPeople ? "workload-people-total" : "workload-task-total"}>
            {formatHours(onPeople ? gauge.capacityHours : shown)}
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SwitchButton({ on, onClick, children, testId }: { on: boolean; onClick: () => void; children: React.ReactNode; testId: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className={cn("flex items-center gap-1.5 rounded-md px-3 py-1", on ? "bg-card font-medium shadow-xs" : "text-muted-foreground hover:text-foreground")} data-testid={testId}>
      {children}
    </button>
  );
}
