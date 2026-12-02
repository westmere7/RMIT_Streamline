"use client";

import { useItemAssets } from "@/features/items/asset-hooks";
import { useQuery } from "@tanstack/react-query";
import { format, isSameYear } from "date-fns";
import {
  Archive,
  ArchiveRestore,
  ArrowRightLeft,
  BadgeCheck,
  CheckCircle2,
  CircleDot,
  ClipboardPen,
  Clock,
  Flag,
  MoveRight,
  PackageCheck,
  PackagePlus,
  Plus,
  RotateCcw,
  Route,
  Send,
  CircleSlash,
  Redo2,
  Undo2,
} from "lucide-react";
import * as React from "react";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Skeleton } from "@/components/ui/skeleton";
import type { Item, StatusColumnSettings } from "@/domain";
import { useItemActivity } from "@/features/activity/hooks";
import { useServices } from "@/features/data/data-context";
import { buildJourney, formatSpan, statusVisits, stayAfter, type Journey, type JourneyStatus, type MilestoneKind } from "@/features/journey/journey";
import { PersonName } from "@/features/members/person-chip";
import { useWorkspace } from "@/features/workspace/workspace-context";
import { colorClasses } from "@/lib/colors";
import { queryKeys } from "@/lib/query/keys";
import { cn } from "@/lib/utils";

/** How each kind of milestone is drawn: an icon on a disc of its own colour. */
const KIND: Record<MilestoneKind, { icon: React.ComponentType<{ className?: string }>; color: string }> = {
  booked: { icon: ClipboardPen, color: "#8b5cf6" },
  created: { icon: Plus, color: "#64748b" },
  allocated: { icon: Send, color: "#f59e0b" },
  moved: { icon: ArrowRightLeft, color: "#0ea5e9" },
  stage: { icon: MoveRight, color: "#64748b" },
  status: { icon: CircleDot, color: "#3b82f6" },
  done: { icon: CheckCircle2, color: "#10b981" },
  "assets-added": { icon: PackagePlus, color: "#6366f1" },
  "asset-done": { icon: PackageCheck, color: "#14b8a6" },
  "assets-complete": { icon: BadgeCheck, color: "#10b981" },
  "asset-reopened": { icon: RotateCcw, color: "#f97316" },
  archived: { icon: Archive, color: "#475569" },
  restored: { icon: ArchiveRestore, color: "#0ea5e9" },
  "sent-back": { icon: Undo2, color: "#f59e0b" },
  resubmitted: { icon: Redo2, color: "#8b5cf6" },
  "send-back-cancelled": { icon: CircleSlash, color: "#64748b" },
};

/**
 * The task's journey, as a pop-up: where it came from, where it went, how long
 * each leg took, and — while it is still going — how long it has been sitting
 * where it is now. Built from the activity log (see `buildJourney`).
 */
export function TaskJourneyDialog({ item, open, onOpenChange }: { item: Item; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg" className="flex max-h-[86vh] flex-col gap-0 overflow-hidden p-0" data-testid="task-journey">
        {open && <JourneyBody item={item} />}
      </DialogContent>
    </Dialog>
  );
}

function JourneyBody({ item }: { item: Item }) {
  const ws = useWorkspace();
  const services = useServices();
  const activity = useItemActivity(item.id);
  const columns = useQuery({ queryKey: queryKeys.boardColumns(item.boardId), queryFn: () => services.repos.boards.listColumns(item.boardId), staleTime: 60_000 });
  // "Now" moves on while the pop-up is open, so a journey still going keeps counting.
  const [now, setNow] = React.useState(() => new Date());
  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const statuses = React.useMemo(
    () =>
      (columns.data ?? [])
        .filter((c) => c.type === "STATUS")
        .flatMap((c) => {
          const settings = c.settings as StatusColumnSettings;
          return settings.labels.map((l) => ({ name: l.name, color: l.color, done: (settings.doneLabelIds ?? []).includes(l.id) }));
        }),
    [columns.data],
  );
  const queueBoardName = ws.boards.find((b) => b.system === "TASK_ALLOCATION")?.name ?? null;
  const assets = useItemAssets(item.id);
  const assetCount = assets.data?.length;
  const journey = React.useMemo(() => buildJourney(activity.data ?? [], { statuses, queueBoardName, now, assetCount }), [activity.data, statuses, queueBoardName, now, assetCount]);
  const loading = activity.isLoading || columns.isLoading || assets.isLoading;

  // What the pointer is on: a status (in the bar) or a step, so the other side can light up what goes with it.
  const [hover, setHover] = React.useState<HoverTarget>(null);

  return (
    <>
      <Header item={item} journey={journey} loading={loading} />
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        {loading ? (
          <div className="space-y-2 p-5">
            <Skeleton className="h-2" />
            <Skeleton className="h-4 w-2/3" />
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-9" />
            ))}
          </div>
        ) : journey.milestones.length === 0 ? (
          <p className="p-10 text-center text-[13px] text-muted-foreground">Nothing recorded for this task yet.</p>
        ) : (
          <>
            <StatusTime journey={journey} hover={hover} onHover={setHover} />
            <Timeline journey={journey} now={now} hover={hover} onHover={setHover} />
          </>
        )}
      </div>
    </>
  );
}

// ---- header ------------------------------------------------------------------

/** One line for who, what and when the journey began; the total on the right, while it runs or once it ended. */
function Header({ item, journey, loading }: { item: Item; journey: Journey; loading: boolean }) {
  const lead = journey.booking
    ? ["Booked", journey.booking.requesterName ? `by ${journey.booking.requesterName}` : null, journey.booking.department ? `for ${journey.booking.department}` : null].filter(Boolean).join(" ")
    : "Created";
  return (
    <div className="flex shrink-0 items-start justify-between gap-4 border-b border-border/70 px-5 pt-4 pb-3 pr-14">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
          <Route className="size-3.5 text-primary" /> Task journey
        </p>
        <DialogTitle className="mt-1 flex min-w-0 items-center gap-2 text-[16px] leading-tight font-semibold tracking-tight">
          {item.ticket && <span className="shrink-0 rounded-md bg-surface-strong px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">{item.ticket}</span>}
          <span className="truncate">{item.name}</span>
        </DialogTitle>
        <DialogDescription className="mt-0.5 truncate text-[12px]">{loading || !journey.start ? " " : `${lead} · ${stamp(journey.start)}`}</DialogDescription>
      </div>
      {!loading && journey.start && (
        <div className="shrink-0 text-right" data-testid="journey-total">
          <p className="text-[22px] leading-none font-semibold tracking-tight tabular">{formatSpan(journey.totalMs)}</p>
          <p className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
            {journey.ongoing ? (
              <>
                <span className="relative flex size-1.5">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex size-1.5 rounded-full bg-emerald-500" />
                </span>
                so far{journey.current ? ` · ${journey.current.name}` : ""}
              </>
            ) : (
              <>
                <Flag className="size-3" /> end to end · archived
              </>
            )}
          </p>
        </div>
      )}
    </div>
  );
}

// ---- time in each status ----------------------------------------------------------

type HoverTarget = { status: string } | { step: number } | null;

/**
 * How long the task spent in each status: one thin bar, a segment each,
 * longest first, and the same as a row of names and times under it. Pointing
 * at a status (in the bar or the row) says more about it and lights up the
 * steps that moved the task into it; pointing at a step lights up its status.
 */
function StatusTime({ journey, hover, onHover }: { journey: Journey; hover: HoverTarget; onHover: (target: HoverTarget) => void }) {
  const visits = React.useMemo(() => statusVisits(journey), [journey]);
  if (journey.inStatus.length === 0) return null;
  const total = Math.max(1, journey.inStatus.reduce((sum, s) => sum + s.ms, 0));
  const current = journey.ongoing ? journey.current?.name.toLowerCase() : undefined;
  const ordered = [...journey.inStatus].sort((a, b) => b.ms - a.ms);
  const lit = hover && "status" in hover ? hover.status : hover && "step" in hover ? journey.milestones[hover.step]?.to?.name.toLowerCase() : undefined;
  const percent = (ms: number) => (ms > 0 && ms / total < 0.01 ? "<1%" : `${Math.round((ms / total) * 100)}%`);

  const card = (status: (typeof ordered)[number]) => {
    const key = status.name.toLowerCase();
    const seen = visits.get(key);
    return (
      <div className="grid gap-1.5" data-testid="journey-status-tip">
        <StatusLabel name={status.name} color={statusHex(status)} now={current === key} />
        <p className="text-[18px] leading-none font-semibold tabular">
          {formatSpan(status.ms)} <span className="text-[12px] font-normal text-muted-foreground">{percent(status.ms)} of the time</span>
        </p>
        {seen && (
          <p className="text-[12px] text-muted-foreground">
            {seen.times === 1 ? `Entered once, ${stamp(seen.first)}` : `Entered ${seen.times} times, first ${stamp(seen.first)}, last ${stamp(seen.last)}`}
          </p>
        )}
        {current === key && <p className="text-[12px] text-muted-foreground">Still in it now.</p>}
      </div>
    );
  };

  return (
    <section className="grid gap-2 border-b border-border/70 px-5 py-3" data-testid="journey-status-time" onMouseLeave={() => onHover(null)}>
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-surface-strong/80" aria-label="Time in each status">
        {ordered.map((status) => {
          const key = status.name.toLowerCase();
          return (
            <HoverCard key={status.name} openDelay={80} closeDelay={60}>
              <HoverCardTrigger asChild>
                <span
                  className={cn("h-full cursor-default transition-opacity first:rounded-l-full last:rounded-r-full", current === key && "progress-stripes", lit && lit !== key && "opacity-30")}
                  style={{ width: `${Math.max((status.ms / total) * 100, 0.8)}%`, background: statusHex(status) }}
                  onMouseEnter={() => onHover({ status: key })}
                  data-testid="journey-status-segment"
                />
              </HoverCardTrigger>
              <HoverCardContent side="bottom" className="w-60 p-3">
                {card(status)}
              </HoverCardContent>
            </HoverCard>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-x-3.5 gap-y-1">
        {ordered.map((status) => {
          const key = status.name.toLowerCase();
          return (
            <HoverCard key={status.name} openDelay={80} closeDelay={60}>
              <HoverCardTrigger asChild>
                <button
                  type="button"
                  className={cn("inline-flex items-center gap-1.5 rounded px-0.5 text-[11px] text-muted-foreground transition-opacity hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring", lit && lit !== key && "opacity-40")}
                  onMouseEnter={() => onHover({ status: key })}
                  onFocus={() => onHover({ status: key })}
                  data-testid="journey-status-row"
                >
                  <span aria-hidden className="size-1.5 rounded-full" style={{ background: statusHex(status) }} />
                  {status.name} <b className="font-semibold text-foreground tabular">{formatSpan(status.ms)}</b>
                  {current === key && <span className="rounded-full px-1 text-[9px] font-semibold uppercase" style={{ background: `${statusHex(status)}1f`, color: statusHex(status) }}>Now</span>}
                </button>
              </HoverCardTrigger>
              <HoverCardContent side="bottom" className="w-60 p-3">
                {card(status)}
              </HoverCardContent>
            </HoverCard>
          );
        })}
      </div>
    </section>
  );
}

/** A status's name in its colour, and "Now" when the task is in it. */
function StatusLabel({ name, color, now }: { name: string; color: string; now: boolean }) {
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-1.5">
      <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: color }} />
      <span className="truncate text-[12px] font-medium">{name}</span>
      {now && <span className="shrink-0 rounded-full px-1.5 py-px text-[9px] font-semibold tracking-wide uppercase" style={{ background: `${color}1f`, color }}>Now</span>}
    </span>
  );
}

// ---- the timeline --------------------------------------------------------------------

/**
 * One line a step, newest at the top: its day and time, a small disc on the
 * rail, what happened (and to which status, by whom), and on the right how
 * long after the step below it. Pointing at a step opens a card with the rest: the exact moment,
 * who, the time from the start, and how long the task then stayed in the
 * status it moved to.
 */
function Timeline({ journey, now, hover, onHover }: { journey: Journey; now: Date; hover: HoverTarget; onHover: (target: HoverTarget) => void }) {
  const ws = useWorkspace();
  const last = journey.milestones[journey.milestones.length - 1];
  const idle = last && journey.ongoing ? now.getTime() - new Date(last.at).getTime() : 0;
  const litStatus = hover && "status" in hover ? hover.status : null;
  return (
    <ol className="relative px-5 pt-3 pb-4" data-testid="journey-timeline" onMouseLeave={() => onHover(null)}>
      {/* Newest first: where it stands now, then each step back to how it began. */}
      {journey.ongoing ? (
        <Terminal live icon={Clock} title="Still going" detail={journey.current ? `${formatSpan(idle)} since the last step · ${journey.current.name}` : `${formatSpan(idle)} since the last step`} index={0} />
      ) : (
        <Terminal icon={Flag} title="Journey complete" detail={`${formatSpan(journey.totalMs)} from ${journey.booking ? "booking" : "creation"} to archive`} index={0} />
      )}
      {journey.milestones
        .map((m, index) => ({ m, index }))
        .reverse()
        .map(({ m, index }, shown) => {
          const dim = litStatus !== null && m.to?.name.toLowerCase() !== litStatus;
          return <Step key={m.id} journey={journey} index={index} order={shown + 1} now={now} actor={ws.userById(m.actorId)} dim={dim} onHover={onHover} />;
        })}
    </ol>
  );
}

/** The rail and the row's columns, shared by every line of the timeline. */
const ROW = "group/step relative grid grid-cols-[3.75rem_1.25rem_minmax(0,1fr)_auto] items-start gap-x-2.5 rounded-lg py-1.5 pr-1.5 before:absolute before:top-[1.6rem] before:-bottom-1.5 before:left-[calc(3.75rem+0.625rem+0.625rem-1px)] before:w-0.5 before:rounded-full before:bg-border last:before:hidden";

function Step({ journey, index, order, now, actor, dim, onHover }: { journey: Journey; index: number; order: number; now: Date; actor: ReturnType<ReturnType<typeof useWorkspace>["userById"]>; dim: boolean; onHover: (target: HoverTarget) => void }) {
  const m = journey.milestones[index]!;
  const kind = KIND[m.kind];
  const color = m.kind === "status" && m.to ? statusHex(m.to) : kind.color;
  const Icon = kind.icon;
  const stay = stayAfter(journey, index, now);
  return (
    <HoverCard openDelay={120} closeDelay={60}>
      <HoverCardTrigger asChild>
        <li
          tabIndex={0}
          className={cn(ROW, "animate-in fade-in-0 slide-in-from-bottom-1 fill-mode-both cursor-default outline-none transition-[opacity,background-color] duration-300 hover:bg-surface-strong/50 focus-visible:bg-surface-strong/50", dim && "opacity-35")}
          style={{ animationDelay: `${Math.min(order, 12) * 35}ms` }}
          onMouseEnter={() => onHover({ step: index })}
          onFocus={() => onHover({ step: index })}
          data-testid="journey-step"
          data-kind={m.kind}
        >
          <span className="pt-px text-right text-[11px] leading-tight text-muted-foreground tabular">
            <b className="block font-semibold text-foreground">{dayLabel(m.at)}</b>
            {format(new Date(m.at), "HH:mm")}
          </span>
          <span className="relative z-10 mt-0.5 flex size-5 items-center justify-center rounded-full text-white shadow-sm" style={{ background: color, boxShadow: "0 0 0 3px var(--popover)" }}>
            <Icon className="size-3" />
          </span>
          <div className="min-w-0 text-[13px]">
            <p className="truncate font-semibold">
              {m.title}
              {m.detail && <span className="font-normal text-muted-foreground"> · {m.detail}</span>}
            </p>
            <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px] text-muted-foreground">
              {m.from && <StatusChip status={m.from} faded />}
              {m.from && m.to && <MoveRight className="size-3" />}
              {m.to && <StatusChip status={m.to} />}
              {m.progress && m.progress.total > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="h-1 w-14 overflow-hidden rounded-full bg-surface-strong">
                    <span className="block h-full rounded-full" style={{ width: `${Math.round((m.progress.done / m.progress.total) * 100)}%`, background: color }} />
                  </span>
                  <span className="tabular">
                    {m.progress.done} of {m.progress.total}
                  </span>
                </span>
              )}
              {actor && (
                <span className="inline-flex min-w-0 items-center gap-1">
                  <UserAvatar user={actor} size="xs" />
                  <PersonName user={actor} className="truncate" />
                </span>
              )}
            </div>
          </div>
          <span className="pt-px text-[11px] whitespace-nowrap text-muted-foreground tabular">{m.sincePrev === null ? "Start" : `+${formatSpan(m.sincePrev)}`}</span>
        </li>
      </HoverCardTrigger>
      <HoverCardContent side="right" align="start" className="w-72 p-0" data-testid="journey-step-card">
        <div className="flex items-start gap-2.5 border-b border-border/70 p-3">
          <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full text-white" style={{ background: color }}>
            <Icon className="size-3.5" />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold">{m.title}</p>
            {m.detail && <p className="text-[12px] text-muted-foreground">{m.detail}</p>}
            <p className="mt-0.5 text-[11px] text-muted-foreground tabular">{format(new Date(m.at), "EEEE d MMMM yyyy, HH:mm")}</p>
          </div>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 p-3 text-[12px]">
          {actor && (
            <>
              <dt className="text-muted-foreground">By</dt>
              <dd className="flex min-w-0 items-center gap-1.5">
                <UserAvatar user={actor} size="xs" />
                <PersonName user={actor} className="truncate" />
              </dd>
            </>
          )}
          {(m.from || m.to) && (
            <>
              <dt className="text-muted-foreground">Status</dt>
              <dd className="flex flex-wrap items-center gap-1.5">
                {m.from && <StatusChip status={m.from} faded />}
                {m.from && m.to && <MoveRight className="size-3 text-muted-foreground" />}
                {m.to && <StatusChip status={m.to} />}
              </dd>
            </>
          )}
          {stay && m.to && (
            <>
              <dt className="text-muted-foreground">Stayed</dt>
              <dd className="tabular">
                {formatSpan(stay.ms)} in {m.to.name}
                {stay.open ? ", so far" : ""}
              </dd>
            </>
          )}
          {m.progress && m.progress.total > 0 && (
            <>
              <dt className="text-muted-foreground">Assets</dt>
              <dd className="tabular">
                {m.progress.done} of {m.progress.total} delivered
              </dd>
            </>
          )}
          <dt className="text-muted-foreground">From start</dt>
          <dd className="tabular">{m.sinceStart === 0 ? "The start" : formatSpan(m.sinceStart)}</dd>
          {m.sincePrev !== null && (
            <>
              <dt className="text-muted-foreground">After</dt>
              <dd className="tabular">
                {formatSpan(m.sincePrev)} after the step before
              </dd>
            </>
          )}
        </dl>
      </HoverCardContent>
    </HoverCard>
  );
}

function Terminal({ icon: Icon, title, detail, live, index }: { icon: React.ComponentType<{ className?: string }>; title: string; detail: string; live?: boolean; index: number }) {
  return (
    <li className={cn(ROW, "animate-in fade-in-0 fill-mode-both")} style={{ animationDelay: `${Math.min(index, 12) * 35}ms` }} data-testid="journey-end">
      <span className="pt-px text-right text-[11px] font-semibold text-muted-foreground">{live ? "Now" : ""}</span>
      <span className={cn("relative z-10 mt-0.5 flex size-5 items-center justify-center rounded-full", live ? "bg-emerald-500 text-white" : "bg-foreground text-background")} style={{ boxShadow: "0 0 0 3px var(--popover)" }}>
        {live && <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-40" />}
        <Icon className="relative size-3" />
      </span>
      <div className="min-w-0 text-[13px]">
        <p className="font-semibold">{title}</p>
        <p className="text-[12px] text-muted-foreground">{detail}</p>
      </div>
      <span />
    </li>
  );
}

function StatusChip({ status, faded }: { status: JourneyStatus; faded?: boolean }) {
  const classes = status.color ? colorClasses(status.color).soft : "bg-surface-strong text-foreground/80";
  return <span className={cn("rounded-md px-1.5 py-0.5 text-2xs font-medium", classes, faded && "opacity-60")}>{status.name}</span>;
}

// ---- helpers -----------------------------------------------------------------------------

function statusHex(status: JourneyStatus): string {
  if (status.color) return colorClasses(status.color).hex;
  return status.done ? "#10b981" : "#64748b";
}

function dayLabel(iso: string): string {
  const date = new Date(iso);
  return format(date, isSameYear(date, new Date()) ? "MMM d" : "MMM d, yyyy");
}

function stamp(iso: string): string {
  const date = new Date(iso);
  return format(date, isSameYear(date, new Date()) ? "MMM d, HH:mm" : "MMM d yyyy, HH:mm");
}
