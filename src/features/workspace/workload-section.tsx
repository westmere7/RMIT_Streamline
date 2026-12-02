"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, RotateCcw } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { WorkloadBounds, WorkloadGroup, WorkloadSettings } from "@/domain";
import { DEFAULT_WORKLOAD_SETTINGS, normaliseWorkloadSettings, WORKLOAD_GROUP_LABELS, WORKLOAD_GROUPS, WORKLOAD_LEVEL_LABELS, WORKLOAD_LEVELS, WORKLOAD_WINDOW_CHOICES, workloadBoundsProblem } from "@/domain";
import { useServices } from "@/features/data/data-context";
import { useWorkspace } from "@/features/workspace/workspace-context";
import { canManageWorkspace } from "@/lib/permissions/permissions";
import { queryKeys } from "@/lib/query/keys";
import { cn } from "@/lib/utils";

const LEVEL_BG = ["bg-violet-400", "bg-sky-500", "bg-emerald-500", "bg-yellow-400", "bg-orange-500", "bg-red-500"];
/** Band names in the bar: white, but dark on the light yellow of Busy. */
const LEVEL_INK = ["text-white/95", "text-white/95", "text-white/95", "text-yellow-950", "text-white/95", "text-white/95"];
/** The preview bar runs to this percentage. */
const PREVIEW_MAX = 150;

type Draft = { windowDays: number } & Record<WorkloadGroup, string[]>;

const toDraft = (s: WorkloadSettings): Draft => ({ windowDays: s.windowDays, team: s.team.map(String), person: s.person.map(String) });
const numbers = (raw: readonly string[]) => raw.map((v) => (v.trim() === "" ? NaN : Number(v)));

/**
 * Settings → Workload: where each level of the workload gauge starts, for a
 * team and for one person, and how far ahead "current" looks. Nothing is
 * written until Save.
 */
export function WorkloadSettingsSection() {
  const ws = useWorkspace();
  const services = useServices();
  const queryClient = useQueryClient();
  const canEdit = canManageWorkspace(ws.permissions);
  const stored = React.useMemo(() => normaliseWorkloadSettings(ws.workspace.workloadLevels), [ws.workspace.workloadLevels]);
  const [draft, setDraft] = React.useState<Draft>(() => toDraft(stored));
  const settled = JSON.stringify(toDraft(stored));
  const [seen, setSeen] = React.useState(settled);
  const dirty = JSON.stringify(draft) !== settled;
  if (seen !== settled && !dirty) {
    setSeen(settled);
    setDraft(toDraft(stored));
  }
  const problems = Object.fromEntries(WORKLOAD_GROUPS.map((g) => [g, workloadBoundsProblem(numbers(draft[g]))])) as Record<WorkloadGroup, string | null>;
  const blocked = WORKLOAD_GROUPS.some((g) => problems[g]);
  const isDefault = JSON.stringify(draft) === JSON.stringify(toDraft(DEFAULT_WORKLOAD_SETTINGS));

  const save = useMutation({
    mutationFn: async () => {
      const next: WorkloadSettings = { windowDays: draft.windowDays, team: numbers(draft.team) as unknown as WorkloadBounds, person: numbers(draft.person) as unknown as WorkloadBounds };
      await services.repos.workspaces.update(ws.workspace.id, { workloadLevels: normaliseWorkloadSettings(next) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.workspaceContext(ws.workspace.id) });
    },
    onSuccess: () => toast.success("Workload levels saved"),
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not save the workload levels"),
  });

  return (
    <div className="space-y-3" data-testid="workload-settings">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border/70 bg-card p-3 shadow-xs">
        <span className="text-sm font-medium">Current means the next</span>
        <Select value={String(draft.windowDays)} disabled={!canEdit} onValueChange={(v) => setDraft((d) => ({ ...d, windowDays: Number(v) }))}>
          <SelectTrigger className="h-8 w-40" aria-label="Window" data-testid="workload-window">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {WORKLOAD_WINDOW_CHOICES.map((days) => (
              <SelectItem key={days} value={String(days)}>
                {days} working days
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-2xs text-muted-foreground">plus anything overdue or in progress.</span>
      </div>

      {WORKLOAD_GROUPS.map((group) => (
        <BoundsRow key={group} group={group} values={draft[group]} problem={problems[group]} canEdit={canEdit} onChange={(i, value) => setDraft((d) => ({ ...d, [group]: d[group].map((v, j) => (j === i ? value : v)) }))} />
      ))}

      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-2xs text-muted-foreground">Percent of the hours available. Someone in two teams counts half in each.</p>
        {canEdit && !isDefault && (
          <Button variant="ghost" size="sm" className="h-7" disabled={save.isPending} onClick={() => setDraft(toDraft(DEFAULT_WORKLOAD_SETTINGS))} data-testid="workload-reset">
            <RotateCcw className="size-3.5" /> Defaults
          </Button>
        )}
        {canEdit && dirty && (
          <>
            <Button variant="ghost" size="sm" className="h-7" disabled={save.isPending} onClick={() => setDraft(toDraft(stored))}>
              Discard
            </Button>
            <Button size="sm" className="h-7" disabled={save.isPending || blocked} onClick={() => save.mutate()} data-testid="workload-save">
              {save.isPending && <LoaderCircle className="animate-spin" />} Save
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

function BoundsRow({ group, values, problem, canEdit, onChange }: { group: WorkloadGroup; values: string[]; problem: string | null; canEdit: boolean; onChange: (index: number, value: string) => void }) {
  const nums = numbers(values);
  return (
    <section className="@container rounded-xl border border-border/70 bg-card p-4 shadow-xs" data-testid={`workload-bounds-${group}`}>
      <h3 className="text-sm font-semibold">{WORKLOAD_GROUP_LABELS[group]}</h3>
      <RangeBar group={group} nums={nums} canEdit={canEdit} onSet={(i, v) => onChange(i, String(v))} />
      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs @sm:grid-cols-3 @2xl:grid-cols-6">
        {WORKLOAD_LEVELS.map((level, i) => (
          <div key={level}>
            <p className="flex items-center gap-1.5 font-medium">
              <span className={cn("size-2 rounded-full", LEVEL_BG[i])} />
              {WORKLOAD_LEVEL_LABELS[level]}
            </p>
            <label className="mt-1 flex items-center gap-1 text-muted-foreground">
              from
              {i === 0 ? (
                <span className="px-1 text-foreground tabular">0</span>
              ) : (
                <Input aria-label={`${WORKLOAD_LEVEL_LABELS[level]} starts at`} inputMode="numeric" value={values[i - 1]} disabled={!canEdit} onChange={(e) => onChange(i - 1, e.target.value.replace(/[^0-9]/g, ""))} className="h-7 w-14 text-center tabular" data-testid={`workload-${group}-${i - 1}`} />
              )}
              %
            </label>
          </div>
        ))}
      </div>
      {problem && (
        <p className="mt-1.5 text-2xs font-medium text-destructive" role="alert" data-testid={`workload-problem-${group}`}>
          {problem}
        </p>
      )}
    </section>
  );
}

const finite = (n: number | undefined): n is number => typeof n === "number" && Number.isFinite(n);

/**
 * The bands from 0 to 150%, with a handle at each place a level starts. Drag a
 * handle (or press on the bar to take the nearest one) to move it; arrow keys
 * move a focused handle by 1, with Shift by 5. A handle stays between its
 * neighbours. Starts past 150% sit at the end until moved.
 */
function RangeBar({ group, nums, canEdit, onSet }: { group: WorkloadGroup; nums: number[]; canEdit: boolean; onSet: (index: number, value: number) => void }) {
  const track = React.useRef<HTMLDivElement>(null);
  const [active, setActive] = React.useState<number | null>(null);
  const at = (n: number) => (finite(n) ? Math.max(0, Math.min(n, PREVIEW_MAX)) : 0);
  const edges = [0, ...nums.map(at), PREVIEW_MAX];
  const clampFor = (i: number, v: number) => {
    const lo = i === 0 ? 1 : finite(nums[i - 1]) ? nums[i - 1]! + 1 : 1;
    const hi = i === nums.length - 1 ? 500 : finite(nums[i + 1]) ? nums[i + 1]! - 1 : 500;
    return Math.max(lo, Math.min(hi, Math.round(v)));
  };
  const valueAt = (clientX: number) => {
    const box = track.current!.getBoundingClientRect();
    const raw = ((clientX - box.left) / box.width) * PREVIEW_MAX;
    // Whole fives while dragging; the boxes below take any number.
    return Math.max(0, Math.min(PREVIEW_MAX, Math.round(raw / 5) * 5));
  };
  const set = (i: number, v: number) => {
    const next = clampFor(i, v);
    if (next !== nums[i]) onSet(i, next);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canEdit || e.button !== 0) return;
    const v = valueAt(e.clientX);
    // The handle nearest the press; of two on one spot, the one that can move that way.
    let pick = 0;
    let best = Infinity;
    edges.slice(1, -1).forEach((edge, i) => {
      const d = Math.abs(edge - v);
      if (d < best || (d === best && v > edge)) {
        best = d;
        pick = i;
      }
    });
    e.currentTarget.setPointerCapture(e.pointerId);
    setActive(pick);
    set(pick, v);
    e.preventDefault();
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (active === null) return;
    set(active, valueAt(e.clientX));
  };
  const stop = (e: React.PointerEvent<HTMLDivElement>) => {
    if (active === null) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    setActive(null);
  };

  return (
    <div className="mt-8 mb-1 px-2">
      <div
        ref={track}
        className={cn("relative h-9 touch-none select-none", canEdit && "cursor-pointer")}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={stop}
        onPointerCancel={stop}
        data-testid={`workload-bar-${group}`}
      >
        <div className="absolute inset-0 flex overflow-hidden rounded-lg bg-muted">
          {WORKLOAD_LEVELS.map((level, i) => {
            const width = Math.max(0, edges[i + 1]! - edges[i]!);
            return (
              <span key={level} className={cn("flex min-w-0 items-center justify-center overflow-hidden text-2xs font-medium whitespace-nowrap", LEVEL_INK[i], LEVEL_BG[i])} style={{ width: `${(width / PREVIEW_MAX) * 100}%` }}>
                {width >= 20 ? WORKLOAD_LEVEL_LABELS[level] : null}
              </span>
            );
          })}
        </div>
        {nums.map((n, i) => {
          const left = (at(n) / PREVIEW_MAX) * 100;
          const label = WORKLOAD_LEVEL_LABELS[WORKLOAD_LEVELS[i + 1]!];
          return (
            <div
              key={i}
              role="slider"
              tabIndex={canEdit ? 0 : -1}
              aria-label={`${label} starts at`}
              aria-valuemin={1}
              aria-valuemax={500}
              aria-valuenow={finite(n) ? n : undefined}
              aria-disabled={!canEdit}
              onKeyDown={(e) => {
                if (!canEdit || !finite(n)) return;
                const step = e.shiftKey ? 5 : 1;
                if (e.key === "ArrowLeft" || e.key === "ArrowDown") set(i, n - step);
                else if (e.key === "ArrowRight" || e.key === "ArrowUp") set(i, n + step);
                else return;
                e.preventDefault();
              }}
              className={cn(
                "group/handle absolute top-1/2 z-10 h-12 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-foreground/80 shadow-md outline-none focus-visible:ring-2 focus-visible:ring-ring",
                canEdit ? "cursor-ew-resize" : "opacity-60",
                active === i && "scale-110 bg-foreground",
              )}
              style={{ left: `${left}%` }}
              data-testid={`workload-handle-${group}-${i}`}
            >
              <span className={cn("pointer-events-none absolute bottom-full left-1/2 mb-1.5 -translate-x-1/2 rounded bg-foreground px-1.5 py-0.5 text-2xs font-medium whitespace-nowrap text-background tabular", active === i ? "opacity-100" : "opacity-0 group-hover/handle:opacity-100 group-focus-visible/handle:opacity-100")}>
                {finite(n) ? `${n}%` : "–"}
              </span>
            </div>
          );
        })}
      </div>
      <div className="relative mt-1.5 h-3 font-mono text-[10px] text-muted-foreground" aria-hidden>
        {[0, 50, 100, 150].map((p) => (
          <span key={p} className={cn("absolute", p === 0 ? "left-0" : p === PREVIEW_MAX ? "right-0" : "-translate-x-1/2")} style={p === 0 || p === PREVIEW_MAX ? undefined : { left: `${(p / PREVIEW_MAX) * 100}%` }}>
            {p}%
          </span>
        ))}
      </div>
    </div>
  );
}
