import type { AssetRates, EntityId, SizeScale, Team, TeamMember, User, WorkloadHistoryTask, WorkloadPart, WorkloadPerson, WorkloadTask, WorkspaceMember } from "@/domain";
import { effortHours, hoursPerUnit, spanHours, weeklyWorkHours } from "@/domain";
import { NO_TEAM, type DashboardFacts } from "@/features/dashboard/analytics";

/**
 * The gauge's inputs, read from what the dashboard already reads: its task
 * facts (status, people, team, dates, size, deliverables), the output rates
 * and the size scale for hours, and the members' seats and teams for capacity.
 *
 * A task's hours, in this order:
 *   1. when it has any deliverables: those still to do, weighed by the output
 *      rates, each line on its own (none rated: no estimate; all done: 0 h left);
 *   2. only when it has none: its Size, the middle of the size's span;
 *   3. otherwise none, and the task is listed as having no estimate.
 */
export function workloadTasksFrom(facts: DashboardFacts, rates: AssetRates, scale: SizeScale): WorkloadTask[] {
  const linesByTask = linesOf(facts);
  const rateByName = new Map(Object.entries(rates).map(([name, rate]) => [name.trim().toLowerCase(), hoursPerUnit(rate)]));
  const rateOf = (type: string) => rateByName.get(type.trim().toLowerCase()) ?? 0;
  const out: WorkloadTask[] = [];
  for (const task of facts.tasks) {
    if (task.isDone || task.isIntake || task.archived) continue;
    const lines = linesByTask.get(task.id) ?? [];
    const open = lines.filter((l) => !l.done);
    // A task with assets is counted by its assets, its Size only when it has
    // none. Lines of a type with no rate give no hours: with none rated, the
    // task has no estimate (the Size doesn't stand in for them).
    let hours: number | null = null;
    let source: WorkloadTask["source"] = { kind: "none" };
    let parts: WorkloadPart[];
    const whole = (label: string, h: number | null): WorkloadPart[] => [{ label, hours: h, dueDate: task.dueDate, owners: task.owners, units: open.reduce((sum, l) => sum + l.units, 0) }];
    if (lines.length > 0) {
      // Each open, rated line on its own: its hours, its own due date and its
      // own people (the task's, where the line has none).
      parts = open
        .filter((l) => rateOf(l.type) > 0)
        .map((l) => ({ label: l.name, hours: l.units * rateOf(l.type), dueDate: l.dueDate ?? task.dueDate, owners: l.assignees.length > 0 ? l.assignees : task.owners, units: l.units, type: l.type, rate: rateOf(l.type) }));
      // Grouped by type so "6 posters × 1.5 h" reads as one line.
      const byType = new Map<string, number>();
      for (const line of open) byType.set(line.type, (byType.get(line.type) ?? 0) + line.units);
      const shown = [...byType].map(([type, units]) => ({ type, units, rate: rateOf(type) }));
      source = { kind: "assets", lines: shown };
      if (parts.length > 0 || open.length === 0) hours = effortHours(shown, rates);
      else parts = whole("No rates", null);
    } else if (task.size && scale[task.size]) {
      const span = spanHours(scale[task.size].span);
      hours = span.from === null ? span.to : (span.from + span.to) / 2;
      source = { kind: "size", size: task.size, fromHours: span.from, toHours: span.to };
      parts = whole(`Size ${task.size}`, hours);
    } else parts = whole("No estimate", null);
    out.push({
      id: task.id,
      name: task.name,
      ticket: task.ticket,
      boardId: task.boardId,
      boardName: task.boardName,
      teamId: task.team.id === NO_TEAM ? null : task.team.id,
      underWay: task.status === "progress" || task.status === "stuck",
      dueDate: task.dueDate,
      startDate: task.startDate,
      owners: task.owners,
      openUnits: open.reduce((sum, l) => sum + l.units, 0),
      openLines: open.length,
      hours,
      source,
      parts,
    });
  }
  return out;
}

/** Each task's asset lines, as the dashboard reads them. */
function linesOf(facts: DashboardFacts): Map<string, Array<{ name: string; type: string; units: number; done: boolean; dueDate: string | null; assignees: readonly string[] }>> {
  const byTask = new Map<string, Array<{ name: string; type: string; units: number; done: boolean; dueDate: string | null; assignees: readonly string[] }>>();
  for (const asset of facts.assets) {
    const list = byTask.get(asset.taskId) ?? [];
    list.push({ name: asset.name, type: asset.type, units: asset.units, done: asset.done, dueDate: asset.dueDate, assignees: asset.assignees });
    byTask.set(asset.taskId, list);
  }
  return byTask;
}

/**
 * Every task for the history, done or not (archived work happened too), each
 * asset line with all of its hours by its own date and people, else the task
 * sized from its Size as one piece.
 */
export function workloadHistoryTasksFrom(facts: DashboardFacts, rates: AssetRates, scale: SizeScale): WorkloadHistoryTask[] {
  const linesByTask = linesOf(facts);
  const rateByName = new Map(Object.entries(rates).map(([name, rate]) => [name.trim().toLowerCase(), hoursPerUnit(rate)]));
  const rateOf = (type: string) => rateByName.get(type.trim().toLowerCase()) ?? 0;
  const out: WorkloadHistoryTask[] = [];
  for (const task of facts.tasks) {
    if (task.isIntake) continue;
    const all = linesByTask.get(task.id) ?? [];
    const lines = all.filter((l) => rateOf(l.type) > 0 && l.units > 0);
    let parts: WorkloadHistoryTask["parts"] = lines.map((l) => ({ hours: l.units * rateOf(l.type), dueDate: l.dueDate ?? task.dueDate, owners: l.assignees.length > 0 ? l.assignees : task.owners }));
    // Its Size only when it has no assets at all.
    if (all.length === 0 && task.size && scale[task.size]) {
      const span = spanHours(scale[task.size].span);
      parts = [{ hours: span.from === null ? span.to : (span.from + span.to) / 2, dueDate: task.dueDate, owners: task.owners }];
    }
    if (parts.length === 0) continue;
    out.push({ id: task.id, teamId: task.team.id === NO_TEAM ? null : task.team.id, startDate: task.startDate, parts });
  }
  return out;
}

/** The teams a gauge is drawn for: not archived, and not the built-in Admin team. */
export function workloadTeams<T extends Pick<Team, "archivedAt" | "system">>(teams: readonly T[]): T[] {
  return teams.filter((t) => !t.archivedAt && !t.system);
}

/**
 * Everyone with a seat who isn't a guest, with their week and their teams (the
 * built-in Admin team left out). Their week is five days of the work hours on
 * their profile: their own setting, the same in every workspace.
 */
export function workloadPeopleFrom(members: readonly WorkspaceMember[], teamMembers: readonly TeamMember[], teams: readonly Team[], userById: (id: string) => User | undefined): WorkloadPerson[] {
  const teamIds = new Set(workloadTeams(teams).map((t) => t.id));
  const teamsOf = new Map<EntityId, EntityId[]>();
  for (const tm of teamMembers) {
    if (!teamIds.has(tm.teamId)) continue;
    const list = teamsOf.get(tm.userId) ?? [];
    if (!list.includes(tm.teamId)) list.push(tm.teamId);
    teamsOf.set(tm.userId, list);
  }
  return members
    .filter((m) => m.status === "ACTIVE" && m.role !== "GUEST" && !userById(m.userId)?.deactivatedAt)
    .map((m) => ({ id: m.userId, name: userById(m.userId)?.displayName ?? "Someone", weeklyHours: weeklyWorkHours(userById(m.userId)), teamIds: teamsOf.get(m.userId) ?? [] }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
