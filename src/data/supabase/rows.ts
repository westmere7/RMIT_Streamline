import { toolbarSlot, COLUMN_ROLES, type ColumnRole } from "@/domain";
import type {
  Activity,
  ActivityEventType,
  ActivityMetadata,
  AutomationAction,
  AutomationCondition,
  AutomationEvent,
  AutomationEventKind,
  AutomationEventPayload,
  AutomationRule,
  AutomationRun,
  AutomationRunStatus,
  AutomationTrigger,
  ConditionMatch,
  BookingFormTemplate,
  Board,
  BoardColumn,
  BoardFavourite,
  BoardGroup,
  BoardMember,
  BoardRole,
  BoardSystemKind,
  BoardType,
  BoardVisibility,
  ColorToken,
  ColumnSettings,
  ColumnType,
  ColumnValue,
  Comment,
  DirectMessage,
  Item,
  ItemColumnValue,
  ItemLink,
  Notification,
  NotificationEntityType,
  NotificationPreferences,
  NotificationType,
  StoredDelivery,
  Team,
  TeamMember,
  TeamRole,
  TeamBoardVisibility,
  BoardEditScope,
  TeamSystemKind,
  Tracker,
  TrackerColumn,
  TrackerRow,
  TrackerSheet,
  User,
  Workspace,
  WorkspaceInvitation,
  WorkspaceMember,
  WorkspaceMemberStatus,
  WorkspaceRole,
} from "@/domain";
import { defaultNotificationPreferences, normaliseAssetRates, normaliseSizeScale, normaliseWorkloadSettings, normaliseWorkTypes, normaliseTicketPrefix, normalizeAssetMapping, upgradeHeaderRows } from "@/domain";

/**
 * Row shapes for `supabase/migrations/*.sql` and the mappers between them and the
 * domain. Postgres is snake_case; the domain is camelCase. JSONB columns
 * (`settings`, `value_json`, `metadata`, tracker `columns`/`rows`) hold the
 * TypeScript unions verbatim, so they only need a cast.
 */

export interface ProfileRow {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  display_name: string;
  avatar_url: string | null;
  job_title: string | null;
  department: string | null;
  timezone: string;
  stakeholder_group: string | null;
  work_hours_start: string | null;
  work_hours_end: string | null;
  deactivated_at: string | null;
  created_at: string;
  updated_at: string;
}

export const PROFILE_COLUMNS =
  "id, email, first_name, last_name, display_name, avatar_url, job_title, department, timezone, stakeholder_group, work_hours_start, work_hours_end, deactivated_at, created_at, updated_at";

export function toUser(row: ProfileRow): User {
  return {
    id: row.id,
    email: row.email,
    firstName: row.first_name,
    lastName: row.last_name,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    jobTitle: row.job_title,
    department: row.department,
    timezone: row.timezone,
    stakeholderGroup: row.stakeholder_group ?? null,
    workHoursStart: row.work_hours_start ?? null,
    workHoursEnd: row.work_hours_end ?? null,
    deactivatedAt: row.deactivated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function fromUserPatch(patch: Partial<Omit<User, "id" | "createdAt">>): Record<string, unknown> {
  return pruneUndefined({
    email: patch.email?.toLowerCase(),
    first_name: patch.firstName,
    last_name: patch.lastName,
    display_name: patch.displayName,
    avatar_url: patch.avatarUrl,
    job_title: patch.jobTitle,
    department: patch.department,
    timezone: patch.timezone,
    stakeholder_group: patch.stakeholderGroup,
    work_hours_start: patch.workHoursStart,
    work_hours_end: patch.workHoursEnd,
    deactivated_at: patch.deactivatedAt,
  });
}

export interface WorkspaceRow {
  id: string;
  name: string;
  slug: string;
  logo_url: string | null;
  booking_key?: string | null;
  booking_form: BookingFormTemplate | null;
  booking_form_draft?: BookingFormTemplate | null;
  booking_form_name?: string | null;
  booking_form_published_at?: string | null;
  booking_form_published_by?: string | null;
  booking_form_bookings?: number | null;
  asset_rates: unknown;
  work_types?: unknown;
  size_scale?: unknown;
  workload_levels?: unknown;
  description?: string | null;
  creative_team_name: string | null;
  ticket_prefix: string | null;
  ticket_counter: number | null;
  bug_board_id?: string | null;
  bug_ticket_counter?: number | null;
  join_key?: string | null;
  show_portal_menu?: boolean | null;
  created_at: string;
  updated_at: string;
}

/**
 * Everything a session may read of a workspace. Not join_key or booking_key:
 * those are read through workspace_keys(), by admins and the server only (0140/0149).
 */
export const WORKSPACE_COLUMNS = "id, name, slug, logo_url, booking_form, booking_form_draft, booking_form_name, booking_form_published_at, booking_form_published_by, booking_form_bookings, creative_team_name, asset_rates, work_types, size_scale, workload_levels, description, ticket_prefix, ticket_counter, bug_board_id, bug_ticket_counter, show_portal_menu, created_at, updated_at";

export function toWorkspace(row: WorkspaceRow): Workspace {
  return { id: row.id, name: row.name, slug: row.slug, logoUrl: row.logo_url, bookingKey: row.booking_key ?? null, bookingForm: row.booking_form ?? null, bookingFormDraft: row.booking_form_draft ?? null, bookingFormName: row.booking_form_name ?? null, bookingFormPublishedAt: row.booking_form_published_at ?? null, bookingFormPublishedBy: row.booking_form_published_by ?? null, bookingFormBookings: row.booking_form_bookings ?? 0, creativeTeamName: row.creative_team_name ?? null, description: row.description ?? null, assetRates: normaliseAssetRates(row.asset_rates), workTypes: normaliseWorkTypes(row.work_types), sizeScale: row.size_scale ? normaliseSizeScale(row.size_scale) : null, workloadLevels: row.workload_levels ? normaliseWorkloadSettings(row.workload_levels) : null, ticketPrefix: normaliseTicketPrefix(row.ticket_prefix), ticketCounter: row.ticket_counter ?? 0, bugBoardId: row.bug_board_id ?? null, bugTicketCounter: row.bug_ticket_counter ?? 0, joinKey: row.join_key ?? null, showPortalMenu: row.show_portal_menu ?? true, createdAt: row.created_at, updatedAt: row.updated_at };
}

export interface WorkspaceMemberRow {
  id: string;
  workspace_id: string;
  user_id: string;
  role: WorkspaceRole;
  status: WorkspaceMemberStatus;
  joined_at: string;
  /** numeric(4,1): PostgREST may hand it back as a string. */
  weekly_hours?: number | string | null;
}

export function toWorkspaceMember(row: WorkspaceMemberRow): WorkspaceMember {
  const hours = row.weekly_hours === null || row.weekly_hours === undefined ? null : Number(row.weekly_hours);
  return { id: row.id, workspaceId: row.workspace_id, userId: row.user_id, role: row.role, status: row.status, joinedAt: row.joined_at, weeklyHours: hours !== null && Number.isFinite(hours) ? hours : null };
}

export interface WorkspaceInvitationRow {
  id: string;
  workspace_id: string;
  user_id: string;
  token: string;
  created_by: string | null;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  needs_approval?: boolean | null;
}

export const INVITATION_COLUMNS = "id, workspace_id, user_id, token, created_by, created_at, expires_at, accepted_at, revoked_at, needs_approval";

export function toWorkspaceInvitation(row: WorkspaceInvitationRow): WorkspaceInvitation {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    userId: row.user_id,
    token: row.token,
    createdBy: row.created_by,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    acceptedAt: row.accepted_at,
    revokedAt: row.revoked_at,
    needsApproval: row.needs_approval === true,
  };
}

export interface TeamRow {
  id: string;
  workspace_id: string;
  name: string;
  description: string | null;
  color: ColorToken;
  icon: string;
  archived_at: string | null;
  system: TeamSystemKind | null;
  booking_board_id: string | null;
  board_visibility?: TeamBoardVisibility | null;
  members_can_edit?: boolean | null;
  board_edit?: BoardEditScope | null;
  created_at: string;
  updated_at: string;
}

export const TEAM_COLUMNS = "id, workspace_id, name, description, color, icon, archived_at, system, booking_board_id, board_visibility, members_can_edit, board_edit, created_at, updated_at";

export function toTeam(row: TeamRow): Team {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    description: row.description,
    color: row.color,
    icon: row.icon,
    archivedAt: row.archived_at,
    system: row.system ?? null,
    bookingBoardId: row.booking_board_id ?? null,
    boardVisibility: row.board_visibility === "TEAM" ? "TEAM" : "WORKSPACE",
    membersCanEdit: row.members_can_edit === true,
    boardEdit: row.board_edit === "TEAM" || row.board_edit === "VIEWERS" ? row.board_edit : "ADDED",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface TeamMemberRow {
  id: string;
  team_id: string;
  user_id: string;
  role: TeamRole;
}

export function toTeamMember(row: TeamMemberRow): TeamMember {
  return { id: row.id, teamId: row.team_id, userId: row.user_id, role: row.role };
}

export interface BoardRow {
  id: string;
  workspace_id: string;
  team_id: string | null;
  name: string;
  slug: string;
  description: string | null;
  type: BoardType;
  visibility: BoardVisibility;
  owner_id: string;
  color: ColorToken;
  icon: string;
  archived_at: string | null;
  system: BoardSystemKind | null;
  assets_fill_pic: boolean | null;
  assets_clear_pic: boolean | null;
  primary_action: unknown;
  view_only: boolean | null;
  follows_team?: boolean | null;
  edit_scope?: BoardEditScope | null;
  landing_group_id?: string | null;
  created_at: string;
  updated_at: string;
}

export const BOARD_COLUMNS = "id, workspace_id, team_id, name, slug, description, type, visibility, owner_id, color, icon, archived_at, system, assets_fill_pic, assets_clear_pic, primary_action, view_only, follows_team, edit_scope, landing_group_id, created_at, updated_at";

export function toBoard(row: BoardRow): Board {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    teamId: row.team_id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    type: row.type,
    visibility: row.visibility,
    ownerId: row.owner_id,
    color: row.color,
    icon: row.icon,
    archivedAt: row.archived_at,
    system: row.system ?? null,
    assetsFillPic: row.assets_fill_pic ?? true,
    assetsClearPic: row.assets_clear_pic ?? false,
    primaryAction: row.primary_action ? toolbarSlot(row.primary_action) : null,
    viewOnly: row.view_only ?? false,
    followsTeam: row.follows_team ?? true,
    editScope: row.edit_scope === "TEAM" || row.edit_scope === "VIEWERS" ? row.edit_scope : "ADDED",
    landingGroupId: row.landing_group_id ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function fromBoardPatch(patch: Partial<Omit<Board, "id" | "createdAt">>): Record<string, unknown> {
  return pruneUndefined({
    workspace_id: patch.workspaceId,
    team_id: patch.teamId,
    name: patch.name,
    slug: patch.slug,
    description: patch.description,
    type: patch.type,
    visibility: patch.visibility,
    owner_id: patch.ownerId,
    color: patch.color,
    icon: patch.icon,
    archived_at: patch.archivedAt,
    system: patch.system,
    assets_fill_pic: patch.assetsFillPic,
    assets_clear_pic: patch.assetsClearPic,
    primary_action: patch.primaryAction,
    view_only: patch.viewOnly,
    follows_team: patch.followsTeam,
    edit_scope: patch.editScope,
    landing_group_id: patch.landingGroupId,
  });
}

export interface BoardMemberRow {
  id: string;
  board_id: string;
  user_id: string;
  role: BoardRole;
}

export function toBoardMember(row: BoardMemberRow): BoardMember {
  return { id: row.id, boardId: row.board_id, userId: row.user_id, role: row.role };
}

export interface BoardFavouriteRow {
  id: string;
  board_id: string;
  user_id: string;
  created_at: string;
}

export function toBoardFavourite(row: BoardFavouriteRow): BoardFavourite {
  return { id: row.id, boardId: row.board_id, userId: row.user_id, createdAt: row.created_at };
}

export interface BoardGroupRow {
  id: string;
  board_id: string;
  name: string;
  color: ColorToken;
  position: number;
  collapsed: boolean;
  created_at: string;
  /** Added by migration 0132. */
  role?: BoardGroup["role"];
}

export function toBoardGroup(row: BoardGroupRow): BoardGroup {
  return {
    id: row.id,
    boardId: row.board_id,
    name: row.name,
    color: row.color,
    position: row.position,
    collapsed: row.collapsed,
    createdAt: row.created_at,
    role: row.role ?? null,
  };
}

export function fromBoardGroupPatch(patch: Partial<Omit<BoardGroup, "id" | "boardId" | "createdAt">>): Record<string, unknown> {
  return pruneUndefined({ name: patch.name, color: patch.color, position: patch.position, collapsed: patch.collapsed });
}

export interface BoardColumnRow {
  id: string;
  board_id: string;
  name: string;
  type: ColumnType;
  settings: ColumnSettings;
  position: number;
  width: number;
  hidden: boolean;
  /** Added by migration 0044; absent on a row read before it ran. */
  hidden_in_panel?: boolean;
  role?: string | null;
  /** Added by migration 0075. */
  removed?: boolean;
  created_at: string;
}

export function toBoardColumn(row: BoardColumnRow): BoardColumn {
  return {
    id: row.id,
    boardId: row.board_id,
    name: row.name,
    type: row.type,
    settings: row.settings,
    position: row.position,
    width: row.width,
    hidden: row.hidden,
    hiddenInPanel: row.hidden_in_panel ?? false,
    role: (COLUMN_ROLES as readonly string[]).includes(row.role ?? "") ? (row.role as ColumnRole) : null,
    removed: row.removed ?? false,
    createdAt: row.created_at,
  };
}

export function fromBoardColumnPatch(patch: Partial<Omit<BoardColumn, "id" | "boardId" | "createdAt">>): Record<string, unknown> {
  return pruneUndefined({
    name: patch.name,
    type: patch.type,
    settings: patch.settings,
    position: patch.position,
    width: patch.width,
    hidden: patch.hidden,
    hidden_in_panel: patch.hiddenInPanel,
    role: patch.role,
    removed: patch.removed,
  });
}

export interface ItemRow {
  id: string;
  board_id: string;
  group_id: string;
  parent_item_id: string | null;
  name: string;
  description: string | null;
  position: number;
  created_by: string;
  archived_at: string | null;
  cover_url?: string | null;
  ticket?: string | null;
  /** Added by migration 0134. */
  booked_via?: Item["bookedVia"];
  /** Added by migration 0135. */
  allocated_at?: string | null;
  created_at: string;
  updated_at: string;
}

export function toItem(row: ItemRow): Item {
  return {
    id: row.id,
    boardId: row.board_id,
    groupId: row.group_id,
    parentItemId: row.parent_item_id,
    name: row.name,
    description: row.description,
    position: row.position,
    createdBy: row.created_by,
    archivedAt: row.archived_at,
    coverUrl: row.cover_url ?? null,
    ticket: row.ticket ?? null,
    bookedVia: row.booked_via ?? null,
    allocatedAt: row.allocated_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function fromItemPatch(patch: Partial<Omit<Item, "id" | "boardId" | "createdAt">>): Record<string, unknown> {
  return pruneUndefined({
    group_id: patch.groupId,
    parent_item_id: patch.parentItemId,
    name: patch.name,
    description: patch.description,
    position: patch.position,
    created_by: patch.createdBy,
    archived_at: patch.archivedAt,
    cover_url: patch.coverUrl,
    ticket: patch.ticket,
    // Written only by the server (allocating, booking, re-allocating): 0135 refuses it from a member.
    allocated_at: patch.allocatedAt,
    updated_at: patch.updatedAt,
  });
}

export interface ItemColumnValueRow {
  id: string;
  item_id: string;
  column_id: string;
  value_json: ColumnValue;
  updated_at: string;
}

export function toItemColumnValue(row: ItemColumnValueRow): ItemColumnValue {
  return { id: row.id, itemId: row.item_id, columnId: row.column_id, value: row.value_json, updatedAt: row.updated_at };
}

export interface ItemLinkRow {
  id: string;
  workspace_id: string;
  item_a_id: string;
  item_b_id: string;
  excluded: string[];
  pairs?: [string, string][];
  created_by: string;
  created_at: string;
}

export function toItemLink(row: ItemLinkRow): ItemLink {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    itemAId: row.item_a_id,
    itemBId: row.item_b_id,
    excluded: row.excluded ?? [],
    pairs: (row.pairs ?? []).filter((p): p is [string, string] => Array.isArray(p) && p.length === 2),
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

export interface TrackerTableRow {
  id: string;
  workspace_id: string;
  team_id: string | null;
  name: string;
  description: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export function toTracker(row: TrackerTableRow): Tracker {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    teamId: row.team_id,
    name: row.name,
    description: row.description,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface TrackerSheetRow {
  id: string;
  tracker_id: string;
  name: string;
  position: number;
  columns: TrackerColumn[];
  rows: TrackerRow[];
  frozen_columns: number;
  item_id?: string | null;
  asset_mapping?: unknown;
  created_at: string;
  updated_at: string;
}

export function toTrackerSheet(row: TrackerSheetRow): TrackerSheet {
  return {
    id: row.id,
    trackerId: row.tracker_id,
    name: row.name,
    position: row.position,
    columns: row.columns ?? [],
    rows: upgradeHeaderRows(row.rows ?? [], row.columns ?? []),
    frozenColumns: row.frozen_columns,
    itemId: row.item_id ?? null,
    assetMapping: normalizeAssetMapping(row.asset_mapping, row.columns ?? []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface CommentRow {
  id: string;
  item_id: string;
  author_id: string;
  body: string;
  mention_user_ids: string[];
  shared_id: string | null;
  parent_id?: string | null;
  created_at: string;
  updated_at: string;
  comment_reactions?: Array<{ user_id: string; emoji: string; created_at: string }> | null;
  comment_checks?: Array<{ check_key: string; checked_by: string | null; checked_at: string }> | null;
  /** One-to-one (comment_id is its key), so PostgREST may give an object or a one-row array. */
  comment_pins?: CommentPinRow | CommentPinRow[] | null;
}

interface CommentPinRow {
  overview: boolean;
  pinned_by: string | null;
  pinned_at: string;
}

export function toComment(row: CommentRow): Comment {
  return {
    id: row.id,
    itemId: row.item_id,
    authorId: row.author_id,
    body: row.body,
    mentionUserIds: row.mention_user_ids ?? [],
    sharedId: row.shared_id ?? null,
    parentId: row.parent_id ?? null,
    reactions: (row.comment_reactions ?? []).map((r) => ({ userId: r.user_id, emoji: r.emoji, createdAt: r.created_at })).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    checks: (row.comment_checks ?? []).map((c) => ({ key: c.check_key, userId: c.checked_by, checkedAt: c.checked_at })),
    pin: toCommentPin(row.comment_pins),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toCommentPin(raw: CommentRow["comment_pins"]): Comment["pin"] {
  const row = Array.isArray(raw) ? raw[0] : raw;
  return row ? { overview: !!row.overview, pinnedBy: row.pinned_by ?? null, pinnedAt: row.pinned_at } : null;
}

export interface DirectMessageRow {
  id: string;
  workspace_id: string;
  sender_id: string;
  recipient_id: string;
  body: string;
  read_at: string | null;
  created_at: string;
}

export function toDirectMessage(row: DirectMessageRow): DirectMessage {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    senderId: row.sender_id,
    recipientId: row.recipient_id,
    body: row.body,
    readAt: row.read_at,
    createdAt: row.created_at,
  };
}

export interface ActivityRow {
  id: string;
  workspace_id: string;
  board_id: string | null;
  item_id: string | null;
  actor_id: string;
  event_type: ActivityEventType;
  metadata: ActivityMetadata;
  created_at: string;
}

export function toActivity(row: ActivityRow): Activity {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    boardId: row.board_id,
    itemId: row.item_id,
    actorId: row.actor_id,
    eventType: row.event_type,
    metadata: row.metadata,
    createdAt: row.created_at,
  };
}

export interface NotificationRow {
  id: string;
  user_id: string;
  workspace_id?: string | null;
  type: NotificationType;
  delivery: StoredDelivery | null;
  title: string;
  body: string | null;
  entity_type: NotificationEntityType;
  entity_id: string;
  board_id: string | null;
  actor_id: string | null;
  read_at: string | null;
  created_at: string;
}

export function toNotification(row: NotificationRow): Notification {
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    // Rows written before deliveries existed were the loud kind.
    delivery: row.delivery ?? "NOTIFICATION",
    title: row.title,
    body: row.body,
    entityType: row.entity_type,
    entityId: row.entity_id,
    boardId: row.board_id,
    workspaceId: row.workspace_id ?? null,
    actorId: row.actor_id,
    readAt: row.read_at,
    createdAt: row.created_at,
  };
}

export interface NotificationPreferencesRow {
  user_id: string;
  types: Record<string, string> | null;
  muted_board_ids: string[] | null;
  browser_enabled: boolean | null;
  updated_at: string;
}

export function toNotificationPreferences(row: NotificationPreferencesRow): NotificationPreferences {
  const base = defaultNotificationPreferences(row.user_id);
  return {
    userId: row.user_id,
    types: { ...base.types, ...((row.types ?? {}) as NotificationPreferences["types"]) },
    mutedBoardIds: row.muted_board_ids ?? [],
    browserEnabled: row.browser_enabled ?? false,
    updatedAt: row.updated_at,
  };
}

/** Drops keys the caller did not set, so a patch never overwrites with null by accident. */
export function pruneUndefined(record: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) if (value !== undefined) out[key] = value;
  return out;
}

// ---------------------------------------------------------------------------
// Automations (migrations/0052_automations.sql)
// ---------------------------------------------------------------------------

/**
 * `trigger_json` rather than `trigger`: the column would have been legal, but
 * "trigger" is a keyword in the one language where these rows are also written
 * by actual triggers, and a table where `trigger` means two things is a table
 * somebody misreads at two in the morning.
 *
 * `trigger_kind` and `trigger_column_id` are generated columns the database
 * keeps in step with the JSON; they exist so the enqueue check on every cell
 * edit is an index probe. Nothing reads them here.
 */
export interface AutomationRuleRow {
  id: string;
  workspace_id: string;
  board_id: string;
  name: string;
  enabled: boolean;
  trigger_json: AutomationTrigger;
  condition_match: ConditionMatch;
  conditions: AutomationCondition[];
  actions: AutomationAction[];
  created_by: string | null;
  created_at: string;
  updated_at: string;
  last_run_at: string | null;
  run_count: number;
  last_error: string | null;
}

export function toAutomationRule(row: AutomationRuleRow): AutomationRule {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    boardId: row.board_id,
    name: row.name,
    enabled: row.enabled,
    trigger: row.trigger_json,
    conditionMatch: row.condition_match,
    conditions: row.conditions ?? [],
    actions: row.actions ?? [],
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastRunAt: row.last_run_at,
    runCount: row.run_count,
    lastError: row.last_error,
  };
}

export interface AutomationEventRow {
  id: number;
  board_id: string;
  item_id: string | null;
  kind: AutomationEventKind;
  column_id: string | null;
  actor_id: string | null;
  payload: AutomationEventPayload;
  depth: number;
  created_at: string;
  claimed_at: string | null;
  processed_at: string | null;
  attempts: number;
  error: string | null;
}

export function toAutomationEvent(row: AutomationEventRow): AutomationEvent {
  return {
    // A bigint identity in Postgres, a string everywhere above it: the id is
    // only ever passed back to say "this one is done", and numbers that large
    // stop being exact in JavaScript long before this queue stops being useful.
    id: String(row.id),
    boardId: row.board_id,
    itemId: row.item_id,
    kind: row.kind,
    columnId: row.column_id,
    actorId: row.actor_id,
    payload: row.payload ?? {},
    depth: row.depth,
    createdAt: row.created_at,
    processedAt: row.processed_at,
    attempts: row.attempts,
    error: row.error,
  };
}

export interface AutomationRunRow {
  id: string;
  rule_id: string;
  board_id: string;
  item_id: string | null;
  status: AutomationRunStatus;
  summary: string;
  detail: string | null;
  created_at: string;
}

export function toAutomationRun(row: AutomationRunRow): AutomationRun {
  return {
    id: row.id,
    ruleId: row.rule_id,
    boardId: row.board_id,
    itemId: row.item_id,
    status: row.status,
    summary: row.summary,
    detail: row.detail,
    createdAt: row.created_at,
  };
}
