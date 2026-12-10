"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import type { WorkloadBucket, WorkloadGauge } from "@/domain";
import { formatHours, WORKLOAD_BUCKET_LABELS, workloadBuckets } from "@/domain";
import { overlayContainer } from "@/lib/overlay-container";
import { cn } from "@/lib/utils";
import { fillPercent, hoursLeftText, levelBgClass, levelLabel, levelTextClass, WorkloadDetailDialog, type WorkloadFocus } from "./workload-gauge-view";

/** One row of the comparison: a team or a person, with the gauge its card draws. */
export interface WorkloadCompareRow {
  id: string;
  name: string;
  icon?: React.ReactNode;
  gauge: WorkloadGauge;
}

type CompareSort = "fullest" | "hours" | "name";
const SORT_LABELS: Record<CompareSort, string> = { fullest: "Fullest", hours: "Most hours", name: "A–Z" };

/** The parts of the load drawn in a bar, in the order they stack. Undated and unestimated work has no hours to draw. */
const DRAWN: WorkloadBucket[] = ["underWay", "scheduled", "overdue"];
/** One key for the bars, the same as Who is carrying what's under them: what state the work is in. The level is said in words, with its dot. */
const BUCKET_FILL: Partial<Record<WorkloadBucket, string>> = { underWay: "bg-amber-500", scheduled: "bg-sky-500", overdue: "bg-destructive" };
/** The same states named in the hover card, in their colours; what is not drawn stays quiet. */
const BUCKET_TEXT: Record<WorkloadBucket, string> = { underWay: "text-amber-500", scheduled: "text-sky-500", overdue: "text-destructive", undated: "text-muted-foreground", noEstimate: "text-muted-foreground" };
/** Rows shown before the list scrolls inside the chart. */
const ROW_PX = 46;
const VISIBLE_ROWS = 12;

/** The right end of the scale: at least 150%, a quarter past the fullest, at most 300% (fuller rows run off the end). */
export function compareAxisMax(fills: ReadonlyArray<number | null>): number {
  const fullest = Math.max(1.5, ...fills.map((f) => f ?? 0));
  return Math.min(3, Math.ceil(fullest * 4) / 4);
}

/** Gridlines along the scale: every 50%. */
export function compareTicks(axisMax: number): number[] {
  const step = 0.5;
  const ticks: number[] = [];
  for (let t = 0; t <= axisMax + 1e-9; t += step) ticks.push(Math.round(t * 100) / 100);
  return ticks;
}

/**
 * Every team (or person) side by side on one scale: the hours of work in the
 * window as a share of the hours available, split by what it is, against the
 * 100% line and the level ranges. Slim rows, so a workspace of many teams still
 * fits; past fourteen the list scrolls under a pinned scale. Hovering a row
 * shows its figures, clicking it opens the tasks behind them.
 */
export function WorkloadCompare({ rows, noun, embedded = false, onOpen }: {
  rows: WorkloadCompareRow[];
  noun: { one: string; many: string };
  /** Inside a panel that already has a title and a frame: neither of its own. */
  embedded?: boolean;
  /** What a click on a row opens; without it, the tasks behind the row. */
  onOpen?: (row: WorkloadCompareRow) => void;
}) {
  const [sort, setSort] = React.useState<CompareSort>("fullest");
  const [hover, setHover] = React.useState<{ id: string; x: number; y: number } | null>(null);
  const [open, setOpen] = React.useState<{ row: WorkloadCompareRow; focus: WorkloadFocus } | null>(null);

  const sorted = React.useMemo(() => {
    const list = rows.slice();
    if (sort === "name") list.sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === "hours") list.sort((a, b) => b.gauge.loadHours - a.gauge.loadHours || a.name.localeCompare(b.name));
    else list.sort((a, b) => (b.gauge.fill ?? -1) - (a.gauge.fill ?? -1) || a.name.localeCompare(b.name));
    return list;
  }, [rows, sort]);

  const axisMax = compareAxisMax(rows.map((r) => r.gauge.fill));
  const ticks = compareTicks(axisMax);
  const at = (fraction: number) => `${(Math.min(fraction, axisMax) / axisMax) * 100}%`;
  const totals = rows.reduce((t, r) => ({ load: t.load + r.gauge.loadHours, capacity: t.capacity + r.gauge.capacityHours }), { load: 0, capacity: 0 });
  const over = rows.filter((r) => (r.gauge.fill ?? 0) > 1).length;
  const hovered = hover ? (rows.find((r) => r.id === hover.id) ?? null) : null;
  const scrolls = rows.length > VISIBLE_ROWS;
  const grid = "grid grid-cols-[minmax(7rem,13rem)_minmax(8rem,1fr)_minmax(6.5rem,max-content)] items-center gap-x-4 sm:grid-cols-[minmax(9rem,15rem)_minmax(10rem,1fr)_11.5rem_6.5rem]";

  if (rows.length === 0) return null;
  return (
    <section className={cn(!embedded && "rounded-2xl border border-border bg-muted/40 p-4 shadow-sm dark:bg-white/[0.035] sm:p-5")} data-testid="workload-compare">
      {/* As Who is carrying what lays itself out: the figures and the key on the left, the sort on the right, then a plain scale. */}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          {!embedded && <h3 className="text-sm font-semibold">Side by side</h3>}
          <p className="text-xs text-muted-foreground" data-testid="workload-compare-summary">
            {rows.length} {rows.length === 1 ? noun.one : noun.many} · {formatHours(totals.load)} of work, {formatHours(totals.capacity)} available
            {totals.capacity > 0 && ` (${Math.round((totals.load / totals.capacity) * 100)}%)`}
            {over > 0 && <> · <span className="font-medium text-foreground">{over} over capacity</span></>}
          </p>
          {/* What the marks mean: identity never by colour alone. */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground" data-testid="workload-compare-legend">
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-amber-500" aria-hidden />In progress</span>
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-sky-500" aria-hidden />Scheduled</span>
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-destructive" aria-hidden />Overdue</span>
            <span className="flex items-center gap-1.5"><span className="h-3 border-l border-dashed border-foreground/60" aria-hidden />100%: the hours available</span>
          </div>
        </div>
        <div className="flex rounded-lg bg-muted p-0.5 text-xs" role="group" aria-label="Sort the rows">
          {(Object.keys(SORT_LABELS) as CompareSort[]).map((s) => (
            <button key={s} type="button" onClick={() => setSort(s)} aria-pressed={sort === s} className={cn("rounded-md px-2.5 py-1", sort === s ? "bg-card font-medium shadow-xs" : "text-muted-foreground hover:text-foreground")} data-testid={`workload-compare-sort-${s}`}>
              {SORT_LABELS[s]}
            </button>
          ))}
        </div>
      </div>

      {/* The scale over the rows: percentages only; each row says its level. */}
      <div className={cn(grid, "pb-1")} aria-hidden>
        <span />
        <div className="relative h-5">
          {ticks.map((t) => (
            <span key={t} className={cn("absolute bottom-0 -translate-x-1/2 text-[11px] tabular-nums", t === 1 ? "font-semibold text-foreground" : "text-muted-foreground")} style={{ left: at(t) }}>
              {Math.round(t * 100)}%
            </span>
          ))}
        </div>
        <span />
        <span className="hidden sm:block" />
      </div>

      <div className={cn("relative", scrolls && "scrollbar-thin overflow-y-auto")} style={scrolls ? { maxHeight: ROW_PX * VISIBLE_ROWS } : undefined} data-testid="workload-compare-rows">
        <ul className="relative">
          {sorted.map((row) => {
            const g = row.gauge;
            const parts = workloadBuckets(g).filter((b) => DRAWN.includes(b.bucket) && b.hours > 0);
            // Each part as a share of the hours available, laid end to end.
            let start = 0;
            const segments = g.capacityHours > 0 ? parts.map((p) => {
              const width = p.hours / g.capacityHours;
              const seg = { bucket: p.bucket, from: start, to: start + width };
              start += width;
              return seg;
            }) : [];
            const runsOff = (g.fill ?? 0) > axisMax;
            return (
              <li key={row.id} style={{ height: ROW_PX }}>
                <button
                  type="button"
                  className={cn(grid, "group h-full w-full rounded-lg px-2 text-left text-xs transition-colors hover:bg-foreground/[0.05] focus-visible:outline-2 focus-visible:outline-ring")}
                  onPointerMove={(e) => setHover({ id: row.id, x: e.clientX, y: e.clientY })}
                  onPointerLeave={() => setHover(null)}
                  onFocus={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    setHover({ id: row.id, x: r.left + r.width / 2, y: r.bottom });
                  }}
                  onBlur={() => setHover(null)}
                  onClick={() => (onOpen ? onOpen(row) : setOpen({ row, focus: { kind: "tasks", bucket: "all" } }))}
                  aria-label={`${row.name}: ${g.fill === null ? "no hours available" : `${fillPercent(g)} of capacity`}, ${levelLabel(g.level)}, ${hoursLeftText(g)} left`}
                  data-testid="workload-compare-row"
                  data-level={g.level}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {row.icon}
                    <span className="truncate text-sm font-semibold">{row.name}</span>
                  </span>
                  <span className="relative block h-full">
                    {/* Gridlines, the 100% line stronger: hours available. */}
                    {ticks.map((t) => (
                      <span key={t} aria-hidden className={cn("absolute inset-y-0 w-px", t === 1 ? "border-l border-dashed border-foreground/45" : "bg-foreground/[0.07]")} style={{ left: at(t) }} />
                    ))}
                    {g.fill === null ? (
                      <span className="absolute inset-y-0 left-1 flex items-center text-[11px] text-muted-foreground">Nobody available</span>
                    ) : (
                      <span className="absolute inset-x-0 top-1/2 h-[18px] -translate-y-1/2">
                        {segments.map((s) => (
                          <span
                            key={s.bucket}
                            aria-hidden
                            className={cn("absolute inset-y-0 rounded-[4px]", BUCKET_FILL[s.bucket])}
                            // 2px of surface between parts.
                            style={{ left: `calc(${at(s.from)} + ${s.from > 0 ? 1 : 0}px)`, width: `max(2px, calc(${(Math.min(s.to, axisMax) - Math.min(s.from, axisMax)) / axisMax * 100}% - ${s.from > 0 ? 2 : 0}px))` }}
                            data-bucket={s.bucket}
                          />
                        ))}
                        {runsOff && <span aria-hidden className="absolute -right-1 top-1/2 -translate-y-1/2 text-base leading-none font-bold text-red-500">›</span>}
                      </span>
                    )}
                  </span>
                  <span className="text-right whitespace-nowrap tabular-nums">
                    <span className="text-[15px] font-bold">{fillPercent(g)}</span>
                    <span className={cn("ml-1.5 text-xs", g.loadHours > g.capacityHours ? "text-red-500" : "text-muted-foreground")}>{hoursLeftText(g)}</span>
                  </span>
                  <span className="hidden items-center gap-1.5 sm:flex">
                    <span className={cn("size-2.5 shrink-0 rounded-full", levelBgClass(g.level))} aria-hidden />
                    <span className="truncate text-xs font-medium">{levelLabel(g.level)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <p className="mt-3 text-2xs text-muted-foreground">Work with no date or no estimate isn’t drawn: hover a row for it{onOpen ? ", click it for the gauge" : ""}.</p>

      {hovered && hover && <CompareTooltip row={hovered} x={hover.x} y={hover.y} />}
      {open && <WorkloadDetailDialog gauge={open.row.gauge} focus={open.focus} onFocus={(focus) => setOpen(focus ? { ...open, focus } : null)} title={open.row.name} />}
    </section>
  );
}

/** The figures behind a row, beside the pointer; kept on screen near the edges. */
function CompareTooltip({ row, x, y }: { row: WorkloadCompareRow; x: number; y: number }) {
  const g = row.gauge;
  const buckets = workloadBuckets(g).filter((b) => b.items > 0);
  const away = g.people.reduce((sum, p) => sum + p.away, 0);
  const width = 280;
  const left = typeof window === "undefined" ? x : Math.min(x + 14, window.innerWidth - width - 8);
  const top = typeof window === "undefined" ? y : Math.min(y + 16, window.innerHeight - 260);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div role="tooltip" className="pointer-events-none fixed z-50 rounded-xl border border-border/70 bg-popover p-3 text-xs text-popover-foreground shadow-xl" style={{ left, top, width }} data-testid="workload-compare-tooltip">
      <div className="flex items-center gap-2">
        {row.icon}
        <span className="min-w-0 flex-1 truncate font-semibold">{row.name}</span>
        <span className={cn("shrink-0 font-semibold", levelTextClass(g.level))}>{levelLabel(g.level)}</span>
      </div>
      <p className="mt-1 text-muted-foreground">
        <span className="font-semibold text-foreground tabular-nums">{fillPercent(g)}</span> of capacity · {formatHours(g.loadHours)} of {formatHours(g.capacityHours)}
      </p>
      <div className="mt-2 grid grid-cols-[1fr_auto_auto] gap-x-3 gap-y-0.5 tabular-nums">
        {buckets.length === 0 && <span className="col-span-3 text-muted-foreground">No open work in the next {g.window.days} working days.</span>}
        {buckets.map((b) => (
          <React.Fragment key={b.bucket}>
            <span className={cn("flex items-center gap-1.5", BUCKET_TEXT[b.bucket])}>{BUCKET_FILL[b.bucket] && <span className={cn("size-2 shrink-0 rounded-full", BUCKET_FILL[b.bucket])} aria-hidden />}{WORKLOAD_BUCKET_LABELS[b.bucket]}</span>
            <span className="text-right">{b.counted ? formatHours(b.hours) : "not counted"}</span>
            <span className="text-right text-muted-foreground">{b.items} {b.items === 1 ? "item" : "items"}</span>
          </React.Fragment>
        ))}
        <span className="col-span-3 my-1 border-t border-border/60" />
        <span>Hours left</span>
        <span className={cn("text-right", g.loadHours > g.capacityHours && "text-red-500")}>{hoursLeftText(g)}</span>
        <span className="text-right text-muted-foreground">{g.people.length} {g.people.length === 1 ? "person" : "people"}</span>
        {away > 0 && (
          <>
            <span>Leave and closures</span>
            <span className="text-right">−{formatHours(away)}</span>
            <span />
          </>
        )}
        {g.elsewhere.hours > 0 && (
          <>
            <span>Done by other teams</span>
            <span className="text-right">{formatHours(g.elsewhere.hours)}</span>
            <span className="text-right text-muted-foreground">{g.elsewhere.people.length} {g.elsewhere.people.length === 1 ? "person" : "people"}</span>
          </>
        )}
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">{g.taskCount} {g.taskCount === 1 ? "task" : "tasks"} · {g.assetUnits} {g.assetUnits === 1 ? "asset" : "assets"} · click for more</p>
    </div>,
    overlayContainer() ?? document.body,
  );
}
