import { addDaysIso, daysBetween, dayCapacity, isWeekend, workingShare, type WorkingCalendar } from "../calendar/calendar";
import type { EntityId, ISODate } from "../common/types";

/**
 * Current workload: how full a team or a person is right now, as one figure (the fill: hours of open work against hours available)
 * and a level word, with every task and every person behind it kept, so each
 * number can be followed back to where it came from.
 *
 * Pure: the caller hands in the tasks (with their hours and where those came
 * from), the people (with their weekly hours and teams), the working calendar
 * (holidays and leave) and the settings.
 */

// ---- levels and settings ---------------------------------------------------------

export const WORKLOAD_LEVELS = ["idle", "light", "steady", "busy", "stretched", "overloaded"] as const;
export type WorkloadLevel = (typeof WORKLOAD_LEVELS)[number];
export const WORKLOAD_LEVEL_LABELS: Record<WorkloadLevel, string> = { idle: "Idle", light: "Light", steady: "Steady", busy: "Busy", stretched: "Stretched", overloaded: "Overloaded" };

/** Whose capacity a gauge is about; each has its own level ranges. */
export const WORKLOAD_GROUPS = ["team", "person"] as const;
export type WorkloadGroup = (typeof WORKLOAD_GROUPS)[number];
export const WORKLOAD_GROUP_LABELS: Record<WorkloadGroup, string> = { team: "Teams", person: "People" };

/**
 * Where each level starts, as a percentage of capacity: Light, Steady, Busy,
 * Stretched and Overloaded, in that order (Idle is everything below the first).
 */
export type WorkloadBounds = readonly [number, number, number, number, number];
/** How many starts a set of bounds holds: one per level above Idle. */
export const WORKLOAD_BOUND_COUNT = WORKLOAD_LEVELS.length - 1;

export interface WorkloadSettings {
  /** Working days ahead that count as "current". */
  windowDays: number;
  team: WorkloadBounds;
  person: WorkloadBounds;
}

export const WORKLOAD_WINDOW_CHOICES = [5, 10, 15, 20] as const;

export const DEFAULT_WORKLOAD_SETTINGS: WorkloadSettings = {
  windowDays: 10,
  // A team at 110% is already a problem, while one person can absorb a busy
  // week, so a team's top bands start lower.
  team: [10, 50, 80, 100, 115],
  person: [10, 40, 75, 95, 120],
};

/**
 * Stored settings, tolerated: anything missing or out of order falls back to
 * the defaults. Four starts were saved before Idle existed (Steady to
 * Overloaded); those keep their places and get the default Idle below them.
 */
export function normaliseWorkloadSettings(raw: unknown): WorkloadSettings {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const bounds = (value: unknown, fallback: WorkloadBounds): WorkloadBounds => {
    if (!Array.isArray(value)) return fallback;
    let nums = value.map((n) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n) : NaN));
    if (nums.length === WORKLOAD_BOUND_COUNT - 1) nums = [Math.min(fallback[0], nums[0]! - 1), ...nums];
    return workloadBoundsProblem(nums) ? fallback : (nums as unknown as WorkloadBounds);
  };
  const window = typeof obj.windowDays === "number" && (WORKLOAD_WINDOW_CHOICES as readonly number[]).includes(obj.windowDays) ? obj.windowDays : DEFAULT_WORKLOAD_SETTINGS.windowDays;
  return {
    windowDays: window,
    team: bounds(obj.team, DEFAULT_WORKLOAD_SETTINGS.team),
    person: bounds(obj.person, DEFAULT_WORKLOAD_SETTINGS.person),
  };
}

/** Why a set of bounds can't be saved, or null. */
export function workloadBoundsProblem(bounds: readonly number[]): string | null {
  if (bounds.length !== WORKLOAD_BOUND_COUNT || bounds.some((n) => !Number.isFinite(n))) return "Enter a number for every level.";
  if (bounds.some((n) => n < 1 || n > 500)) return "Use percentages from 1 to 500.";
  for (let i = 1; i < bounds.length; i++) if (bounds[i]! <= bounds[i - 1]!) return "Each level must start above the one before it.";
  return null;
}

/** The level a fill (0.92 = 92%) falls in. */
export function workloadLevelOf(fill: number, bounds: WorkloadBounds): WorkloadLevel {
  const percent = fill * 100;
  for (let i = bounds.length - 1; i >= 0; i--) if (percent >= bounds[i]!) return WORKLOAD_LEVELS[i + 1]!;
  return "idle";
}

// ---- inputs ----------------------------------------------------------------------

/** Where a task's hours came from, shown beside it so the number can be checked. */
export type WorkloadHoursSource =
  | { kind: "assets"; lines: ReadonlyArray<{ type: string; units: number; rate: number }> }
  | { kind: "size"; size: string; fromHours: number | null; toHours: number }
  | { kind: "none" };

/**
 * One piece of a task's work, counted on its own: an asset line still to do
 * (its hours, its due date, its people), or, for a task without rated assets,
 * the task itself sized from its Size.
 */
export interface WorkloadPart {
  /** "A4 flyer ×200", or "Size M"; what the list shows. */
  label: string;
  /** Null when nothing gives it an estimate. */
  hours: number | null;
  /** The asset's own due date, else the task's. */
  dueDate: ISODate | null;
  /** The asset's people, else the task's. */
  owners: readonly EntityId[];
  /** Asset units on it. */
  units: number;
  /** For an asset line: its type and hours a unit, to show how its hours were reached. */
  type?: string;
  rate?: number;
}

export interface WorkloadTask {
  id: EntityId;
  name: string;
  ticket: string | null;
  boardId: EntityId;
  boardName: string;
  teamId: EntityId | null;
  /** In progress (or stuck) counts as under way; done is left out before this point. */
  underWay: boolean;
  dueDate: ISODate | null;
  /** The start the team set: the timeline's, else the Start day. */
  startDate: ISODate | null;
  owners: readonly EntityId[];
  /** Units and lines on the task's asset lines not yet ticked off. */
  openUnits: number;
  openLines: number;
  /** Remaining hours; null when nothing gives the task an estimate. */
  hours: number | null;
  source: WorkloadHoursSource;
  /** What is counted: each open asset line by its own date and people, or the task as one piece. */
  parts: readonly WorkloadPart[];
}

export interface WorkloadPerson {
  id: EntityId;
  name: string;
  /** Hours a week: five days of the work hours on their profile (weeklyWorkHours). */
  weeklyHours: number;
  teamIds: readonly EntityId[];
}

export type WorkloadScope = { kind: "team"; teamId: EntityId } | { kind: "person"; userId: EntityId };

export function workloadGroupOf(scope: WorkloadScope): WorkloadGroup {
  return scope.kind;
}

// ---- output ----------------------------------------------------------------------

/** Why a task counts, or doesn't. */
export type WorkloadBucket = "overdue" | "underWay" | "scheduled" | "undated" | "noEstimate";
export const WORKLOAD_BUCKET_LABELS: Record<WorkloadBucket, string> = {
  overdue: "Overdue",
  underWay: "In progress",
  scheduled: "Scheduled",
  undated: "No date",
  noEstimate: "No estimate",
};

export interface WorkloadTaskLine {
  task: WorkloadTask;
  /** The piece of the task this line counts (an asset line, or the whole task). */
  part: WorkloadPart;
  bucket: WorkloadBucket;
  /** The part of the task that is the subject's: 1 for a team; for a person, 1 ÷ the owners whose hours count. */
  share: number;
  /** The part of its remaining hours that falls in the window (1 when it is all due by then). */
  inWindow: number;
  /** Hours counted: hours × share × inWindow (0 for No date and No estimate). */
  counted: number;
}

export interface WorkloadPersonLine {
  person: WorkloadPerson;
  /** The part of them that is the subject's: 1, or 1 ÷ their teams for a team. */
  share: number;
  /** Hours they'd have in the window with nobody away and no closures. */
  gross: number;
  /** Hours taken off by leave and closures. */
  away: number;
  /** Days (or parts) off in the window. */
  daysAway: number;
  /** gross − away, times share. */
  hours: number;
}

export interface WorkloadGauge {
  scope: WorkloadScope;
  group: WorkloadGroup;
  window: { from: ISODate; to: ISODate; days: number };
  /** Hours of work counted against hours available; null when nobody is available. */
  fill: number | null;
  /** The level, "away" with no hours available, "unknown" when nothing counted has an estimate. */
  level: WorkloadLevel | "away" | "unknown";
  loadHours: number;
  capacityHours: number;
  /** The tasks listed (counted or not) and the asset units on their lines here. */
  taskCount: number;
  assetUnits: number;
  lines: WorkloadTaskLine[];
  people: WorkloadPersonLine[];
  bounds: WorkloadBounds;
  /** For a team: hours in the window on its boards that other teams' people are doing (counted for their teams), and who. */
  elsewhere: { hours: number; people: EntityId[] };
}

// ---- the work ---------------------------------------------------------------------

/** The last day of a window of `days` working days starting today (today counts when it is one). */
export function windowEnd(cal: WorkingCalendar, today: ISODate, days: number): ISODate {
  let day = today;
  let counted = workingShare({ holidays: cal.holidays }, day) > 0 ? 1 : 0;
  for (let guard = 0; counted < days && guard < 400; guard++) {
    day = addDaysIso(day, 1);
    if (workingShare({ holidays: cal.holidays }, day) > 0) counted++;
  }
  return day;
}

/** Working days (holidays only, nobody's leave) in [from, to], both included. */
function workdays(cal: WorkingCalendar, from: ISODate, to: ISODate): number {
  if (to < from) return 0;
  return daysBetween(from, to).reduce((sum, day) => sum + workingShare({ holidays: cal.holidays }, day), 0);
}

export function workloadGauge(input: {
  tasks: readonly WorkloadTask[];
  people: readonly WorkloadPerson[];
  calendar: WorkingCalendar;
  today: ISODate;
  settings: WorkloadSettings;
  scope: WorkloadScope;
}): WorkloadGauge {
  const { tasks, people, calendar, today, settings, scope } = input;
  const group = workloadGroupOf(scope);
  const bounds = settings[group];
  const to = windowEnd(calendar, today, settings.windowDays);

  // ---- load: the subject's open work, and how much of it falls in the window
  const members = new Set(people.map((p) => p.id));
  const teamsOf = new Map(people.map((p) => [p.id, p.teamIds] as const));
  // Where each person's counted hours in the window are, across their teams: the hours they spend on a team's
  // work are its, their spare hours shared equally (teamWeightsOf), so a team is as full as the people doing its work.
  const weights =
    scope.kind === "team"
      ? teamWeightsOf(
          people,
          tasks.flatMap((task) =>
            task.parts.flatMap((part) => {
              const at = pieceInWindow(task, part, calendar, today, to);
              return at && at.counted ? [{ teamId: task.teamId, owners: part.owners, hours: (part.hours ?? 0) * at.inWindow }] : [];
            }),
          ),
          members,
          (person) => daysBetween(today, to).reduce((sum, day) => sum + (isWeekend(day) ? 0 : dayCapacity(calendar, person.weeklyHours, day, person.id)), 0),
        )
      : undefined;
  const lines: WorkloadTaskLine[] = [];
  // A team's: what other teams' people are doing on its boards, counted for their teams instead.
  let elsewhereHours = 0;
  const elsewherePeople = new Set<EntityId>();
  for (const task of tasks) {
    // Each piece on its own: an asset line by its own due date and people.
    for (const part of task.parts) {
      let share = 1;
      let away = 0;
      if (scope.kind === "person") {
        if (!part.owners.includes(scope.userId)) continue;
        share = personShare(part.owners, members);
      } else {
        share = teamShareOf(task.teamId, part.owners, teamsOf, scope.teamId, weights);
        if (task.teamId === scope.teamId) away = 1 - share;
        if (share <= 0 && away <= 0) continue;
      }

      const at = pieceInWindow(task, part, calendar, today, to);
      if (!at) continue;
      const { bucket, inWindow, counted: estimated } = at;
      if (away > 1e-9 && estimated) {
        elsewhereHours += (part.hours ?? 0) * away * inWindow;
        for (const id of part.owners) if (members.has(id) && !(teamsOf.get(id) ?? []).includes(scope.kind === "team" ? scope.teamId : "")) elsewherePeople.add(id);
      }
      if (share <= 1e-9) continue;
      const counted = estimated ? (part.hours ?? 0) * share * inWindow : 0;
      lines.push({ task, part, bucket, share, inWindow, counted });
    }
  }

  // ---- capacity: the subject's people and the hours they have in the window
  const inScope = scope.kind === "person" ? people.filter((p) => p.id === scope.userId) : people.filter((p) => p.teamIds.includes(scope.teamId));
  const days = daysBetween(today, to);
  const personLines: WorkloadPersonLine[] = inScope.map((person) => {
    const share = scope.kind === "team" ? weightOf(weights, person.id, scope.teamId, person.teamIds) : 1;
    let gross = 0;
    let net = 0;
    let daysAway = 0;
    for (const day of days) {
      if (isWeekend(day)) continue;
      gross += person.weeklyHours / 5;
      const have = dayCapacity(calendar, person.weeklyHours, day, person.id);
      net += have;
      daysAway += 1 - (person.weeklyHours > 0 ? have / (person.weeklyHours / 5) : 1);
    }
    // Days take the same share as hours, so "−8 h · 1 d" describe the same thing.
    return { person, share, gross: gross * share, away: (gross - net) * share, daysAway: daysAway * share, hours: net * share };
  });

  const loadHours = lines.reduce((sum, l) => sum + l.counted, 0);
  const capacityHours = personLines.reduce((sum, p) => sum + p.hours, 0);
  const inWindowLines = lines.filter((l) => l.bucket !== "undated");
  const countedLines = lines.filter((l) => l.bucket !== "undated" && l.bucket !== "noEstimate");
  const fill = capacityHours > 0 ? loadHours / capacityHours : null;
  const level: WorkloadGauge["level"] = capacityHours <= 0 ? "away" : inWindowLines.length > 0 && countedLines.length === 0 ? "unknown" : workloadLevelOf(fill ?? 0, bounds);

  return {
    scope,
    group,
    window: { from: today, to, days: settings.windowDays },
    fill,
    level,
    loadHours,
    capacityHours,
    taskCount: new Set(lines.map((l) => l.task.id)).size,
    assetUnits: lines.reduce((sum, l) => sum + l.part.units, 0),
    lines,
    people: personLines,
    bounds,
    elsewhere: { hours: elsewhereHours, people: [...elsewherePeople] },
  };
}

/**
 * Where a piece of work falls in the window: its bucket, the share of its
 * hours inside the window, and whether those hours count; null when none of it
 * is in the window. A piece's hours are spread evenly over its working days,
 * from when the task starts (today, when it has no start or began already) to
 * the piece's due date; the window takes the part that falls inside it. So an
 * asset due in two months weighs on this fortnight only as much as this
 * fortnight's share of it. Overdue work is all due now. With no due date there
 * is nothing to spread it over, so it is listed and not counted.
 */
function pieceInWindow(task: WorkloadTask, part: WorkloadPart, calendar: WorkingCalendar, today: ISODate, to: ISODate): { bucket: WorkloadBucket; inWindow: number; counted: boolean } | null {
  let bucket: WorkloadBucket;
  let inWindow = 1;
  const due = part.dueDate;
  if (!due) bucket = "undated";
  else if (due < today) bucket = "overdue";
  else {
    // From today when it is under way (it has started, whatever the date
    // says) or its start is past, or is after this piece's own due date
    // (that start can't be this piece's); else from its start.
    const begins = !task.underWay && task.startDate && task.startDate > today && task.startDate <= due ? task.startDate : today;
    if (begins > to) return null; // starts after the window
    if (due > to) {
      const all = workdays(calendar, begins, due);
      inWindow = all > 0 ? Math.min(1, workdays(calendar, begins, to) / all) : 1;
      if (inWindow <= 0) return null;
    }
    bucket = task.underWay ? "underWay" : "scheduled";
  }
  if (part.hours === null && bucket !== "undated") bucket = "noEstimate";
  return { bucket, inWindow, counted: bucket !== "undated" && bucket !== "noEstimate" };
}

/**
 * For each person in more than one team: `work`, how their work divides between those teams (where
 * their work on other teams' boards is placed), and `hours`, the part of their hours each team has.
 */
export interface TeamWeights {
  work: ReadonlyMap<EntityId, ReadonlyMap<EntityId, number>>;
  hours: ReadonlyMap<EntityId, ReadonlyMap<EntityId, number>>;
}

/**
 * How each person in more than one team divides their work and their hours
 * between those teams. Their work on each team's boards (their own part of
 * each piece) is that team's; work on other teams' boards is placed in the
 * same proportions (equally when they have none on their own teams'). The
 * hours they spend on a team's work are that team's, and their spare hours are
 * shared equally between their teams; when they have more work than hours,
 * their hours follow their work. `capacityOf` is the person's hours in the
 * window or period. So a team is about as full as the people doing its work,
 * and a team with no work right now still has its share of their spare time.
 */
export function teamWeightsOf(
  people: readonly WorkloadPerson[],
  entries: Iterable<{ teamId: EntityId | null; owners: readonly EntityId[]; hours: number }>,
  members: ReadonlySet<EntityId>,
  capacityOf: (person: WorkloadPerson) => number,
): TeamWeights {
  const several = people.filter((p) => p.teamIds.length > 1);
  const byId = new Map(several.map((p) => [p.id, p] as const));
  const direct = new Map<EntityId, Map<EntityId, number>>();
  const foreign = new Map<EntityId, number>();
  for (const entry of entries) {
    if (entry.hours <= 0) continue;
    const each = entry.hours * personShare(entry.owners, members);
    for (const id of entry.owners) {
      const person = byId.get(id);
      if (!person || !members.has(id)) continue;
      if (entry.teamId && person.teamIds.includes(entry.teamId)) {
        const mine = direct.get(id) ?? new Map<EntityId, number>();
        mine.set(entry.teamId, (mine.get(entry.teamId) ?? 0) + each);
        direct.set(id, mine);
      } else foreign.set(id, (foreign.get(id) ?? 0) + each);
    }
  }
  const work = new Map<EntityId, ReadonlyMap<EntityId, number>>();
  const hours = new Map<EntityId, ReadonlyMap<EntityId, number>>();
  for (const person of several) {
    const teams = person.teamIds;
    const n = teams.length;
    const mine = direct.get(person.id);
    const own = mine ? [...mine.values()].reduce((sum, h) => sum + h, 0) : 0;
    const split = new Map(teams.map((t) => [t, own > 1e-9 ? (mine!.get(t) ?? 0) / own : 1 / n] as const));
    work.set(person.id, split);
    // Each team's work from them: on its boards, and its part of their work elsewhere.
    const spent = new Map(teams.map((t) => [t, (mine?.get(t) ?? 0) + (foreign.get(person.id) ?? 0) * split.get(t)!] as const));
    const load = [...spent.values()].reduce((sum, h) => sum + h, 0);
    const capacity = capacityOf(person);
    if (capacity <= 1e-9) continue; // nobody's hours to share: equal, as weightOf falls back
    const teamHours = (t: EntityId) => (load >= capacity ? (load > 1e-9 ? (spent.get(t)! * capacity) / load : capacity / n) : spent.get(t)! + (capacity - load) / n);
    hours.set(person.id, new Map(teams.map((t) => [t, teamHours(t) / capacity] as const)));
  }
  return { work, hours };
}

/** The part of a person's hours a team has (`weights.hours`), else equal across their teams. */
export function weightOf(weights: TeamWeights | undefined, personId: EntityId, teamId: EntityId, theirs: readonly EntityId[]): number {
  if (!theirs.includes(teamId)) return 0;
  const mine = weights?.hours.get(personId);
  return mine ? (mine.get(teamId) ?? 0) : 1 / Math.max(1, theirs.length);
}

/** How a person's work elsewhere is placed among their teams (`weights.work`), else equally. */
function workWeightOf(weights: TeamWeights | undefined, personId: EntityId, teamId: EntityId, theirs: readonly EntityId[]): number {
  if (!theirs.includes(teamId)) return 0;
  const mine = weights?.work.get(personId);
  return mine ? (mine.get(teamId) ?? 0) : 1 / Math.max(1, theirs.length);
}

/**
 * A person's part of a task: shared equally among its owners whose hours
 * count (members, not guests or people gone), so the parts add up to the
 * whole task across the people who carry it.
 */
export function personShare(owners: readonly EntityId[], members: ReadonlySet<EntityId>): number {
  return 1 / Math.max(1, owners.filter((id) => members.has(id)).length);
}

/**
 * How much of a piece of work is a team's. Work follows the people doing it:
 * - someone in the board's team: that team's;
 * - someone outside it: their own team's, split across their teams the way
 *   their hours are (by where their work is, `weights`; equally without);
 * - nobody on it, or only people in no team (or guests): the board's team's.
 * Shared between its people equally first, as a person's share is. So every
 * hour lands on exactly one team, and a team's gauge is how loaded its own
 * people are, wherever their work sits.
 */
export function teamShareOf(boardTeamId: EntityId | null, owners: readonly EntityId[], teamsOf: ReadonlyMap<EntityId, readonly EntityId[]>, teamId: EntityId, weights?: TeamWeights): number {
  const counted = owners.filter((id) => teamsOf.has(id));
  if (counted.length === 0) return boardTeamId === teamId ? 1 : 0;
  let share = 0;
  for (const id of counted) {
    const each = 1 / counted.length;
    const theirs = teamsOf.get(id)!;
    if (theirs.length === 0 || (boardTeamId !== null && theirs.includes(boardTeamId))) share += boardTeamId === teamId ? each : 0;
    else if (theirs.includes(teamId)) share += each * workWeightOf(weights, id, teamId, theirs);
  }
  return share;
}

/** Totals per bucket, in a fixed order, for the breakdown. */
export function workloadBuckets(gauge: WorkloadGauge): Array<{ bucket: WorkloadBucket; items: number; hours: number; counted: boolean }> {
  const order: WorkloadBucket[] = ["underWay", "scheduled", "overdue", "undated", "noEstimate"];
  return order.map((bucket) => {
    const mine = gauge.lines.filter((l) => l.bucket === bucket);
    return { bucket, items: mine.length, hours: mine.reduce((sum, l) => sum + l.counted, 0), counted: bucket !== "undated" && bucket !== "noEstimate" };
  });
}

// ---- history ----------------------------------------------------------------------

/**
 * How full the subject was in past weeks or months: the hours of work
 * scheduled in each period (done or not) against the hours people had in it.
 *
 * A task's hours are spread evenly over the working days from its start to
 * its due date (all on the due date when it has no start), so a fortnight's
 * job puts half in each week. Work with no due date or no estimate has no
 * place in the past and is left out. Status history isn't read: this is what
 * was planned for each period, not what was open on each day of it.
 */
export interface WorkloadHistoryTask {
  id: EntityId;
  teamId: EntityId | null;
  startDate: ISODate | null;
  /** Its pieces, done or not: every asset line by its own date and people, or the task sized as one. */
  parts: ReadonlyArray<{ hours: number | null; dueDate: ISODate | null; owners: readonly EntityId[] }>;
}

export type WorkloadPeriodKind = "week" | "month";

export interface WorkloadPeriod {
  from: ISODate;
  to: ISODate;
}

export interface WorkloadHistoryPoint extends WorkloadPeriod {
  loadHours: number;
  capacityHours: number;
  fill: number | null;
  /** Tasks with hours in the period. */
  tasks: number;
}

function weekday(day: ISODate): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

/** The last `count` weeks (Monday to Sunday) or months, oldest first, the current one last. */
export function workloadPeriods(today: ISODate, kind: WorkloadPeriodKind, count = 12): WorkloadPeriod[] {
  const out: WorkloadPeriod[] = [];
  if (kind === "week") {
    const monday = addDaysIso(today, -((weekday(today) + 6) % 7));
    for (let i = count - 1; i >= 0; i--) {
      const from = addDaysIso(monday, -7 * i);
      out.push({ from, to: addDaysIso(from, 6) });
    }
    return out;
  }
  const [y, m] = today.split("-").map(Number) as [number, number];
  for (let i = count - 1; i >= 0; i--) {
    const first = new Date(Date.UTC(y, m - 1 - i, 1));
    const last = new Date(Date.UTC(y, m - i, 0));
    out.push({ from: first.toISOString().slice(0, 10), to: last.toISOString().slice(0, 10) });
  }
  return out;
}

export function workloadHistory(input: {
  tasks: readonly WorkloadHistoryTask[];
  people: readonly WorkloadPerson[];
  calendar: WorkingCalendar;
  scope: WorkloadScope;
  periods: readonly WorkloadPeriod[];
}): WorkloadHistoryPoint[] {
  const { tasks, people, calendar, scope, periods } = input;
  if (periods.length === 0) return [];
  const first = periods[0]!.from;
  const last = periods[periods.length - 1]!.to;
  const holidays: WorkingCalendar = { holidays: calendar.holidays };
  const members = new Set(people.map((p) => p.id));

  // Each piece spread over its working days, from its start (its due date when it has none) to its due date.
  const spread = (task: WorkloadHistoryTask, piece: WorkloadHistoryTask["parts"][number]): Array<{ day: ISODate; part: number }> => {
    if (piece.hours === null || piece.hours <= 0 || !piece.dueDate) return [];
    const due = piece.dueDate;
    const start = task.startDate && task.startDate <= due ? task.startDate : due;
    if (due < first || start > last) return [];
    const days = daysBetween(start, due);
    const daily = days.map((day) => workingShare(holidays, day));
    const total = daily.reduce((sum, w) => sum + w, 0);
    return days.map((day, i) => ({ day, part: total > 0 ? daily[i]! / total : i === days.length - 1 ? 1 : 0 })).filter((d) => d.part > 0 && d.day >= first && d.day <= last);
  };
  const periodOf = new Map<ISODate, number>();
  periods.forEach((period, i) => {
    for (const day of daysBetween(period.from, period.to)) periodOf.set(day, i);
  });
  // A team's history divides each person's hours by where their work was in each period, as the gauge does for the window.
  const teamsOf = new Map(people.map((p) => [p.id, p.teamIds] as const));
  const periodWeights: TeamWeights[] =
    scope.kind === "team"
      ? (() => {
          const entries = periods.map(() => [] as Array<{ teamId: EntityId | null; owners: readonly EntityId[]; hours: number }>);
          for (const task of tasks) {
            for (const piece of task.parts) {
              for (const { day, part } of spread(task, piece)) {
                const i = periodOf.get(day);
                if (i !== undefined) entries[i]!.push({ teamId: task.teamId, owners: piece.owners, hours: piece.hours! * part });
              }
            }
          }
          return entries.map((list, i) =>
            teamWeightsOf(people, list, members, (person) => daysBetween(periods[i]!.from, periods[i]!.to).reduce((sum, day) => sum + dayCapacity(calendar, person.weeklyHours, day, person.id), 0)),
          );
        })()
      : [];

  // Hours by day, and which tasks put them there.
  const byDay = new Map<ISODate, number>();
  const tasksByDay = new Map<ISODate, Set<EntityId>>();
  for (const task of tasks) {
    for (const piece of task.parts) {
      if (scope.kind === "person" && !piece.owners.includes(scope.userId)) continue;
      for (const { day, part } of spread(task, piece)) {
        const share = scope.kind === "person" ? personShare(piece.owners, members) : teamShareOf(task.teamId, piece.owners, teamsOf, scope.teamId, periodWeights[periodOf.get(day) ?? 0]);
        if (share <= 0) continue;
        byDay.set(day, (byDay.get(day) ?? 0) + piece.hours! * share * part);
        const set = tasksByDay.get(day) ?? new Set<EntityId>();
        set.add(task.id);
        tasksByDay.set(day, set);
      }
    }
  }

  const inScope = scope.kind === "person" ? people.filter((p) => p.id === scope.userId) : people.filter((p) => p.teamIds.includes(scope.teamId));
  return periods.map((period, index) => {
    let loadHours = 0;
    let capacityHours = 0;
    const ids = new Set<EntityId>();
    for (const day of daysBetween(period.from, period.to)) {
      loadHours += byDay.get(day) ?? 0;
      for (const id of tasksByDay.get(day) ?? []) ids.add(id);
      for (const person of inScope) {
        const share = scope.kind === "team" ? weightOf(periodWeights[index], person.id, scope.teamId, person.teamIds) : 1;
        capacityHours += dayCapacity(calendar, person.weeklyHours, day, person.id) * share;
      }
    }
    return { ...period, loadHours, capacityHours, fill: capacityHours > 0 ? loadHours / capacityHours : null, tasks: ids.size };
  });
}
