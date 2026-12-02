import type { WorkloadSettings } from "@/domain/workload/workload-gauge";
import type { BookingFormTemplate } from "@/domain/booking/booking-template";
import type { AssetRates } from "@/domain/workspace/asset-rate";
import type { WorkTypes } from "@/domain/workspace/work-type";
import type { SizeScale } from "@/domain/workspace/size-scale";
import type { EntityId, Timestamps } from "@/domain/common/types";

export const WORKSPACE_ROLES = ["OWNER", "ADMIN", "MEMBER", "GUEST"] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];

export interface Workspace extends Timestamps {
  id: EntityId;
  name: string;
  slug: string;
  logoUrl: string | null;
  /** Secret in the public booking link (/book/<slug>/<key>). Null until an admin first opens the workspace. */
  bookingKey?: string | null;
  /** The live booking form, as this workspace shaped it. Null or absent means the built-in form. */
  bookingForm?: BookingFormTemplate | null;
  /**
   * The form an administrator is working on, which nobody is served.
   *
   * Building a four-step form is not a five-minute job, and the whole of it
   * happens while stakeholders are still booking. The editor saves here;
   * `bookingForm` changes only when somebody publishes this onto it. Null means
   * there is no work in progress.
   */
  bookingFormDraft?: BookingFormTemplate | null;
  /** What the live form was called when it was published. */
  bookingFormName?: string | null;
  /** When the live form was last published. Null when that was before it was recorded. */
  bookingFormPublishedAt?: string | null;
  /** Who published it (migration 0119). Null for a form published before that was recorded. */
  bookingFormPublishedBy?: string | null;
  /** Tasks booked through the form since it was last published. */
  bookingFormBookings?: number | null;
  /**
   * What the stakeholder portal calls the team — "RMIT Creative", say, where the
   * workspace itself is "RMIT VN MKT". Presentation only: it never renames the
   * workspace or touches its slug, and the workspace's own name stands in when
   * it is unset.
   */
  creativeTeamName?: string | null;
  /**
   * How fast each asset type is produced, keyed by type name.
   *
   * What turns a count of deliverables into hours of work on the dashboard.
   * Absent or empty means nobody has recorded a rate yet, and the effort figure
   * says so rather than guessing. See `@/domain/workspace/asset-rate`.
   */
  assetRates?: AssetRates | null;
  /** Which work type each asset type belongs to, for the dashboard's work type radar. See `@/domain/workspace/work-type`. */
  workTypes?: WorkTypes | null;
  /**
   * One line about the workspace (Settings → Overview), at most
   * MAX_WORKSPACE_DESCRIPTION characters. Shown in link previews to anyone who
   * has a link, so nothing private belongs in it.
   */
  description?: string | null;
  /** What each T-shirt size means in working time. Absent means the defaults. See `@/domain/workspace/size-scale`. */
  sizeScale?: SizeScale | null;
  /**
   * Where each workload level starts, for teams and for people, and how many
   * working days count as "current". Absent means the defaults; read through
   * normaliseWorkloadSettings. See `@/domain/workload/workload-gauge`.
   */
  workloadLevels?: WorkloadSettings | null;
  /**
   * What this workspace stamps on its tickets: "CP" gives CP_001, CP_002.
   *
   * Absent means nobody has changed it and the default stands. Changing it is a
   * decision about codes already quoted in emails and spreadsheets, so the
   * tickets already handed out are left alone unless somebody asks for them to
   * be rewritten. See `@/domain/item/ticket`.
   */
  ticketPrefix?: string | null;
  /**
   * How many tickets this workspace has handed out.
   *
   * The next one is this plus one. It counts issued tickets rather than tasks,
   * so it never goes backwards: a task deleted does not free its number, and a
   * number is not reused — a ticket is what somebody was told, and telling two
   * people the same one is the fault this whole system exists to avoid.
   */
  ticketCounter?: number | null;
  /** The secret in the workspace's join link (/invite/<key>), which lets people add themselves as pending members. Null when it is off. */
  joinKey?: string | null;
  /** How many bug tickets (BUG_001, …) this workspace has handed out; a series apart from `ticketCounter`. */
  bugTicketCounter?: number | null;
  /** The App development board bug reports land on, beside its built-in kind. Null until the first report makes it. */
  bugBoardId?: EntityId | null;
  /**
   * Whether the menu offers Portal and Booking. A workspace that takes no
   * bookings can take it out. Absent means on. The page itself stays at its
   * address; only the entry goes.
   */
  showPortalMenu?: boolean | null;
}

/** AWAITING_APPROVAL: joined through the join link, finished onboarding, not yet let in by an admin (migration 0122). */
export type WorkspaceMemberStatus = "ACTIVE" | "INVITED" | "AWAITING_APPROVAL" | "DEACTIVATED";

export interface WorkspaceMember {
  id: EntityId;
  workspaceId: EntityId;
  userId: EntityId;
  role: WorkspaceRole;
  status: WorkspaceMemberStatus;
  joinedAt: string;
  /**
   * Hours a week they work in this workspace, for capacity on the Workload
   * view. Absent or null for the usual week, DEFAULT_WEEKLY_HOURS. On the seat
   * because someone split across two workspaces works part of a week in each.
   */
  weeklyHours?: number | null;
}

/** A full-time week, for anyone whose seat does not say otherwise. */
/** A workspace description is one line for a link preview, not a page. */
export const MAX_WORKSPACE_DESCRIPTION = 280;

export const DEFAULT_WEEKLY_HOURS = 38;

/** The hours a week someone has for the work in this workspace. */
/** Hours to the nearest half hour, the only steps weekly hours are kept in. */
export function roundToHalfHour(hours: number): number {
  return Math.round(hours * 2) / 2;
}

export function weeklyHoursOf(member: Pick<WorkspaceMember, "weeklyHours"> | null | undefined): number {
  const hours = member?.weeklyHours;
  return typeof hours === "number" && Number.isFinite(hours) && hours >= 0 ? hours : DEFAULT_WEEKLY_HOURS;
}
