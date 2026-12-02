import type { AssetRates, EntityId, SizeScale, Team, TeamMember, User, WorkloadHistoryTask, WorkloadPerson, WorkloadTask, WorkspaceMember } from "@/domain";
import { effortHours, hoursPerUnit, spanHours, weeklyWorkHours } from "@/domain";
import { NO_TEAM, type DashboardFacts } from "@/features/dashboard/analytics";

/**
 * The gauge's inputs, read from what the dashboard already reads: its task
 * facts (status, people, team, dates, size, deliverables), the output rates
 * and the size scale for hours, and the members' seats and teams for capacity.
 *
 * A task's hours, in this order:
 *   1. its deliverables still to do, weighed by the output rates (the rule the
 *      Workload view and the dashboard's hours use), when any of them has a
 *      rate (or, with all of them done, when any had one: 0 h left);
 *   2. otherwise its Size: the middle of the size's span;
 *   3. otherwise none, and the task is listed as having no estimate.
 */
export function workloadTasksFrom(facts: DashboardFacts, rates: AssetRates, scale: SizeScale): WorkloadTask[] {
  const linesByTask = new Map<string, Array<{ type: string; units: number; done: boolean }>>();
  for (const asset of facts.assets) {
    const list = linesByTask.get(asset.taskId) ?? [];
    list.push({ type: asset.type, units: asset.units, done: asset.done });
    linesByTask.set(asset.taskId, list);
  }
  const rateByName = new Map(Object.entries(rates).map(([name, rate]) => [name.trim().toLowerCase(), hoursPerUnit(rate)]));
  const out: WorkloadTask[] = [];
  for (const task of facts.tasks) {
    if (task.isDone || task.isIntake || task.archived) continue;
    const lines = linesByTask.get(task.id) ?? [];
    const open = lines.filter((l) => !l.done);
    // Rated by what is left to do; with nothing left, by what was there. Open
    // lines of only unrated types say nothing about the hours, so the Size does.
    const rated = (open.length > 0 ? open : lines).some((l) => (rateByName.get(l.type.trim().toLowerCase()) ?? 0) > 0);
    let hours: number | null = null;
    let source: WorkloadTask["source"] = { kind: "none" };
    if (rated) {
      // Grouped by type so "6 posters × 1.5 h" reads as one line.
      const byType = new Map<string, number>();
      for (const line of open) byType.set(line.type, (byType.get(line.type) ?? 0) + line.units);
      const shown = [...byType].map(([type, units]) => ({ type, units, rate: rateByName.get(type.trim().toLowerCase()) ?? 0 }));
      hours = effortHours(shown, rates);
      source = { kind: "assets", lines: shown };
    } else if (task.size && scale[task.size]) {
      const span = spanHours(scale[task.size].span);
      hours = span.from === null ? span.to : (span.from + span.to) / 2;
      source = { kind: "size", size: task.size, fromHours: span.from, toHours: span.to };
    }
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
    });
  }
  return out;
}

/**
 * Every task for the history, done or not (archived work happened too), with
 * all of its hours: every deliverable weighed by its rate, else its Size.
 */
export function workloadHistoryTasksFrom(facts: DashboardFacts, rates: AssetRates, scale: SizeScale): WorkloadHistoryTask[] {
  const linesByTask = new Map<string, Array<{ type: string; units: number }>>();
  for (const asset of facts.assets) {
    const list = linesByTask.get(asset.taskId) ?? [];
    list.push({ type: asset.type, units: asset.units });
    linesByTask.set(asset.taskId, list);
  }
  const out: WorkloadHistoryTask[] = [];
  for (const task of facts.tasks) {
    if (task.isIntake || !task.dueDate) continue;
    const fromAssets = effortHours(linesByTask.get(task.id) ?? [], rates);
    let hours: number | null = fromAssets > 0 ? fromAssets : null;
    if (hours === null && task.size && scale[task.size]) {
      const span = spanHours(scale[task.size].span);
      hours = span.from === null ? span.to : (span.from + span.to) / 2;
    }
    out.push({ id: task.id, teamId: task.team.id === NO_TEAM ? null : task.team.id, owners: task.owners, startDate: task.startDate, dueDate: task.dueDate, hours });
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
