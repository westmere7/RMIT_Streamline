import type { EntityId, Timestamps } from "@/domain/common/types";

export interface User extends Timestamps {
  id: EntityId;
  email: string;
  firstName: string;
  lastName: string;
  displayName: string;
  avatarUrl: string | null;
  jobTitle: string | null;
  department: string | null;
  timezone: string;
  /**
   * Added after the first accounts were made, so absent on a row nobody has
   * edited since: which stakeholder group they sit with (Settings → Departments), and
   * when their day starts and ends in their own timezone ("09:00").
   */
  stakeholderGroup?: string | null;
  workHoursStart?: string | null;
  workHoursEnd?: string | null;
  /** Deactivated users keep their history but cannot sign in or be assigned. */
  deactivatedAt: string | null;
}

/** "9:00am – 5:30pm", or null when nobody has said. */
export function formatWorkHours(user: Pick<User, "workHoursStart" | "workHoursEnd">): string | null {
  if (!user.workHoursStart || !user.workHoursEnd) return null;
  return `${formatClock(user.workHoursStart)} – ${formatClock(user.workHoursEnd)}`;
}

/** "09:00" → "9:00am". Anything unparseable is handed back as it was typed. */
export function formatClock(value: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return value;
  const hours = Number(match[1]);
  if (!Number.isFinite(hours) || hours > 23) return value;
  const suffix = hours < 12 ? "am" : "pm";
  const shown = hours % 12 === 0 ? 12 : hours % 12;
  return `${shown}:${match[2]}${suffix}`;
}

/** The day someone works when their profile doesn't say: 9am to 5pm. */
export const DEFAULT_WORK_HOURS = { start: "09:00", end: "17:00" } as const;

/** Minutes past midnight for "09:00" / "17:30"; null for anything else. */
function clockMinutes(value: string | null | undefined): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec((value ?? "").trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours <= 23 && minutes <= 59 ? hours * 60 + minutes : null;
}

/**
 * Hours in someone's working day: the whole span of their work hours, a
 * person's own setting and the same in every workspace. With no work hours,
 * or ones that don't make a day (a finish at or before the start), 9am to 5pm.
 */
export function dailyWorkHours(user: Pick<User, "workHoursStart" | "workHoursEnd"> | null | undefined): number {
  const start = clockMinutes(user?.workHoursStart);
  const end = clockMinutes(user?.workHoursEnd);
  if (start !== null && end !== null && end > start) return (end - start) / 60;
  return (clockMinutes(DEFAULT_WORK_HOURS.end)! - clockMinutes(DEFAULT_WORK_HOURS.start)!) / 60;
}

/** Why a pair of work hours can't be saved, or null. Both are required: capacity is worked out from them. */
export function workHoursProblem(start: string | null | undefined, end: string | null | undefined): string | null {
  const from = clockMinutes(start);
  const to = clockMinutes(end);
  if (from === null || to === null) return "Enter when your day starts and ends.";
  if (to <= from) return "The day has to end after it starts.";
  return null;
}

/** Their working week: five working days of their work hours. What capacity is worked out from. */
export function weeklyWorkHours(user: Pick<User, "workHoursStart" | "workHoursEnd"> | null | undefined): number {
  return dailyWorkHours(user) * 5;
}

export type UserInput = Omit<User, "id" | "createdAt" | "updatedAt" | "deactivatedAt">;

export function userInitials(user: Pick<User, "firstName" | "lastName" | "displayName">): string {
  const first = user.firstName.trim().charAt(0);
  const last = user.lastName.trim().charAt(0);
  if (first || last) return `${first}${last}`.toUpperCase();
  return user.displayName.slice(0, 2).toUpperCase();
}
