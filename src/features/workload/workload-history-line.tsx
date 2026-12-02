"use client";

import * as React from "react";
import type { WorkloadHistoryPoint, WorkloadPeriodKind } from "@/domain";
import { formatHours } from "@/domain";
import { formatShortDate } from "@/lib/dates/dates";
import { cn } from "@/lib/utils";
import { useRise } from "./use-rise";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Nov 3" for a week (its Monday), "Nov" for a month ("Jan 27" at the turn of a year). */
function periodLabel(point: WorkloadHistoryPoint, kind: WorkloadPeriodKind): string {
  const [y, m, d] = point.from.split("-").map(Number) as [number, number, number];
  if (kind === "month") return m === 1 ? `Jan ${String(y).slice(2)}` : MONTHS[m - 1]!;
  return `${MONTHS[m - 1]} ${d}`;
}

/** Weekly / Monthly, for the history line. */
export function HistoryKindToggle({ kind, onChange }: { kind: WorkloadPeriodKind; onChange: (next: WorkloadPeriodKind) => void }) {
  return (
    <div className="flex rounded-md bg-muted p-0.5 text-2xs" role="group" aria-label="History by">
      {(["week", "month"] as const).map((k) => (
        <button key={k} type="button" onClick={() => onChange(k)} aria-pressed={kind === k} className={cn("rounded px-2 py-0.5", kind === k ? "bg-card font-medium shadow-xs" : "text-muted-foreground hover:text-foreground")} data-testid={`workload-history-${k}`}>
          {k === "week" ? "Weekly" : "Monthly"}
        </button>
      ))}
    </div>
  );
}

/**
 * How full it was, week by week or month by month: a line of the fill, a
 * dashed line at 100%, the latest point marked. Each point gives its figures
 * on hover. `colorClass` is the level's text colour. The line draws itself in
 * from the left when shown, and again on switching weeks and months.
 */
export function WorkloadHistoryLine({ points, kind, colorClass, control }: { points: readonly WorkloadHistoryPoint[]; kind: WorkloadPeriodKind; colorClass: string; control?: React.ReactNode }) {
  const id = React.useId().replace(/:/g, "");
  const gradient = `wl-${id}`;
  const reveal = useRise(1, { duration: 1100, replay: kind });
  if (points.length === 0) return null;
  const fills = points.map((p) => p.fill ?? 0);
  // Up to 200%: past that the line runs off the top, so one extreme week
  // doesn't flatten the rest. The figures are on hover.
  const top = Math.min(2, Math.max(1.2, ...fills)) * 1.08;
  const W = 300;
  const H = 60;
  const x = (i: number) => (points.length === 1 ? W / 2 : (i / (points.length - 1)) * W);
  const y = (f: number) => Math.max(0, H - (f / top) * H);
  const line = fills.map((f, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(f).toFixed(1)}`).join(" ");
  const area = `${line} L${W},${H} L0,${H} Z`;
  const middle = Math.floor((points.length - 1) / 2);
  const describe = (p: WorkloadHistoryPoint) =>
    `${kind === "week" ? `Week of ${formatShortDate(p.from)}` : periodLabel(p, "month")}: ${p.fill === null ? "no hours available" : `${Math.round(p.fill * 100)}%`} · ${formatHours(p.loadHours)} of ${formatHours(p.capacityHours)} · ${p.tasks} ${p.tasks === 1 ? "task" : "tasks"}`;
  return (
    <div className="mt-4" data-testid="workload-history">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <p className="text-2xs font-semibold tracking-wide text-muted-foreground uppercase">History</p>
        {control}
      </div>
      <div className={cn("relative h-16", colorClass)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden>
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity={0.28} />
              <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
            </linearGradient>
            <clipPath id={`${gradient}-clip`}>
              <rect x={-4} y={-H} width={(W + 8) * reveal} height={H * 3} />
            </clipPath>
          </defs>
          <line x1={0} x2={W} y1={y(1)} y2={y(1)} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" className="stroke-muted-foreground/40" />
          <g clipPath={`url(#${gradient}-clip)`}>
            <path d={area} fill={`url(#${gradient})`} />
            <path d={line} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </g>
        </svg>
        {/* The latest point, drawn in HTML so it stays round. */}
        <span className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-current transition-[opacity,scale] duration-300" style={{ left: "100%", top: `${(y(fills[fills.length - 1]!) / H) * 100}%`, opacity: reveal > 0.97 ? 1 : 0, scale: reveal > 0.97 ? "1" : "0.4" }} />
        <span className="absolute right-1 -translate-y-full text-[9px] text-muted-foreground" style={{ top: `${(y(1) / H) * 100}%` }}>
          100%
        </span>
        {/* One column per point, giving its figures. */}
        <div className="absolute inset-0 flex">
          {points.map((p) => (
            <span key={p.from} className="h-full flex-1 rounded-sm hover:bg-foreground/5" title={describe(p)} data-testid="workload-history-point" />
          ))}
        </div>
      </div>
      <div className="mt-1 flex justify-between font-mono text-[9px] tracking-wide text-muted-foreground uppercase">
        <span>{periodLabel(points[0]!, kind)}</span>
        {points.length > 2 && <span>{periodLabel(points[middle]!, kind)}</span>}
        <span>{periodLabel(points[points.length - 1]!, kind)}</span>
      </div>
    </div>
  );
}
