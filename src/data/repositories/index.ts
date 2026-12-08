import type {
  BookingSendBack,
  StoredBookingRequest,
  Activity,
  ActivityInput,
  StatusChange,
  StatusSince,
  AutomationEvent,
  AutomationHeartbeat,
  AutomationRule,
  AutomationRuleInput,
  AutomationRulePatch,
  AutomationRun,
  AutomationRunInput,
  Board,
  BoardColumn,
  BoardColumnInput,
  BoardFavourite,
  ItemFavourite,
  BoardGroup,
  BoardInput,
  BoardMember,
  BoardRole,
  ColumnValue,
  Comment,
  CommentInput,
  CommentPinState,
  CompleteOnboardingInput,
  DirectMessage,
  DirectMessageInput,
  EntityId,
  Item,
  ItemColumnValue,
  ItemInput,
  ItemLink,
  ItemLinkInput,
  InvitationPreview,
  InviteMemberInput,
  Notification,
  NotificationInput,
  NotificationPreferences,
  NotificationPreferencesInput,
  StoredDelivery,
  Team,
  TeamInput,
  Tracker,
  Doc,
  DocInput,
  DocPatch,
  DocSummary,
  TrackerInput,
  TrackerSheet,
  TrackerSheetInput,
  TeamMember,
  TeamRole,
  User,
  UserInput,
  Workspace,
  WorkspaceInvitation,
  WorkspaceMember,
} from "@/domain";
import type { ActivityEventType, LastActivity } from "@/domain";
import type { CalendarFeed, CalendarKeyDate, CalendarKeyDateInput, CalendarKeyDatePatch, CalendarTaskRow, ISODate, LeaveEntry, LeaveEntryInput, LeaveEntryPatch, WorkspaceHoliday, WorkspaceHolidayInput, WorkspaceHolidayPatch } from "@/domain";
import type { ArchivePage, ArchiveQuery, ItemBaseline, ItemBaselineInput, BoardShare, BoardShareInput, SavedBoardTemplate, SavedBoardTemplateInput, SavedBoardView, SavedBoardViewInput, SavedBoardViewPatch, ItemShare, ItemShareInput, ItemSharePatch, BoardViewKind, BookingSavedBlock, BookingSavedBlockInput, BookingSavedService, BookingSavedServiceInput, BookingTemplate, BookingTemplateInput, BookingFormPublication, BookingFormPublicationInput, BookingFormSchedule, BookingFormScheduleInput, BookingFormSchedulePatch, DashboardShare, DashboardShareInput, ItemAsset, ItemAssetInput, ItemAssetPatch, WorkspaceListKey, WorkspaceListOption, WorkspaceListOptionInput, StakeholderPortal, StakeholderPortalInput, PortalPatch, PortalRequest, PortalRequestInput, PortalSubmission, StakeholderDepartment, StakeholderDepartmentInput, SelfJoinInput, SelfJoinPreview, Subscription, SubscriptionInput } from "@/domain";

/**
 * Repository interfaces. Each has a Local (IndexedDB) implementation today and a
 * Supabase implementation later. Services depend only on these interfaces.
 */

export interface UserRepository {
  list(): Promise<User[]>;
  getById(id: EntityId): Promise<User | null>;
  getByEmail(email: string): Promise<User | null>;
  create(input: UserInput): Promise<User>;
  update(id: EntityId, patch: Partial<Omit<User, "id" | "createdAt">>): Promise<User>;
  /** Somebody's email, which is their sign-in address too: changed together, by an admin of `workspaceId`. */
  changeEmail(input: { workspaceId: EntityId; userId: EntityId; email: string }): Promise<void>;
}

/** What a page that could not show something should say: it is not there, or it is not yours to open. */
export type AccessAnswer = "ok" | "denied" | "missing";
export type AccessKind = "team" | "board" | "tracker" | "doc";

export interface WorkspaceRepository {
  list(): Promise<Workspace[]>;
  /**
   * Whether a team, board (by slug), tracker or doc of this workspace exists
   * but is closed to the caller (policies/0029 access_to). Asked only after it
   * could not be shown; anyone outside the workspace hears "missing".
   */
  accessTo(kind: AccessKind, workspaceId: EntityId, ref: string): Promise<AccessAnswer>;
  /**
   * The workspaces this person joined through a join link and is waiting to
   * be let into (migration 0122 my_waiting_workspaces). They can read nothing
   * else there yet, their own seat included.
   */
  listWaiting(userId: EntityId): Promise<Array<{ workspaceId: EntityId; name: string; slug: string }>>;
  /**
   * Whether people who sign up through the join link wait for an admin
   * (migration 0128; on unless switched off). Read on its own, and on when it
   * cannot be read, so nothing depends on the column being there yet.
   */
  getJoinApproval(workspaceId: EntityId): Promise<boolean>;
  setJoinApproval(workspaceId: EntityId, on: boolean): Promise<void>;
  getById(id: EntityId): Promise<Workspace | null>;
  /** `keys: false` leaves out the join and booking keys (an admin's, read by a second call). */
  getBySlug(slug: string, options?: { keys?: boolean }): Promise<Workspace | null>;
  update(id: EntityId, patch: Partial<Omit<Workspace, "id" | "createdAt">>): Promise<Workspace>;
  /**
   * A new workspace. Every Owner is seated in it as OWNER on the way in (the
   * database does this in Supabase; the local provider does it here), so it is
   * never without somebody who can run it.
   */
  create(input: { name: string; slug: string }): Promise<Workspace>;
  /** Deletes a workspace and everything in it. Refused for the last one. Owners only; `confirmName` must be its name. */
  delete(id: EntityId, confirmName: string): Promise<void>;
  /**
   * The Owners: the people above every workspace. Kept apart from member roles
   * so that no workspace admin can make or unmake one.
   */
  listOwners(): Promise<EntityId[]>;
  /** Everyone who has finished joining some workspace: the people an admin can give access to without a new account. */
  listDirectory(): Promise<EntityId[]>;
  /**
   * Removes a person completely (see WorkspaceService.removePerson): their
   * history goes, their work is handed to `handTo`. `workspaceId` is where it is
   * asked from, `confirmName` their name typed back.
   */
  removePerson(input: { workspaceId: EntityId; userId: EntityId; handTo: EntityId; confirmName: string }): Promise<void>;
  /**
   * Takes somebody out of one workspace and leaves the rest of them alone (see
   * WorkspaceService.removeFromWorkspace): their seat, teams and board places
   * here go, boards they own here pass to `handTo`. Refused for an Owner and for
   * anyone not active in another workspace.
   */
  removeSeat(input: { workspaceId: EntityId; userId: EntityId; handTo: EntityId }): Promise<void>;
  /** Makes an onboarded, active person an Owner, which seats them as OWNER in every workspace. */
  addOwner(userId: EntityId, grantedBy: EntityId): Promise<void>;
  /** Unmakes an Owner; their seats stay as MEMBER. Refused for the last Owner. */
  removeOwner(userId: EntityId): Promise<void>;
  /**
   * Takes the next `count` ticket numbers and returns the first of them.
   *
   * The whole of the "no two tasks share a ticket" guarantee rests here: it has
   * to be one atomic step, so that two bookings landing in the same moment
   * queue behind each other and leave with different numbers. Numbers taken are
   * never given back — a ticket is something somebody was told.
   */
  allocateTicketNumbers(workspaceId: EntityId, count?: number): Promise<number>;
  /** The same for bug reports, which are numbered in a series of their own (BUG_001). */
  allocateBugTicketNumbers(workspaceId: EntityId, count?: number): Promise<number>;
  /** Counts one booking against the published form, atomically. */
  countFormBooking(workspaceId: EntityId): Promise<void>;
  listMembers(workspaceId: EntityId): Promise<WorkspaceMember[]>;
  listMembershipsForUser(userId: EntityId): Promise<WorkspaceMember[]>;
  addMember(input: Omit<WorkspaceMember, "id">): Promise<WorkspaceMember>;
  updateMember(id: EntityId, patch: Partial<Omit<WorkspaceMember, "id">>): Promise<WorkspaceMember>;
  removeMember(id: EntityId): Promise<void>;
}

/**
 * The result of adding someone to a workspace: the person, their membership,
 * and the link to send them. Somebody who already has an account (they joined
 * another workspace before) is let in at once and needs no link: `invitation`
 * is null and the membership is ACTIVE.
 */
export interface InviteResult {
  user: User;
  member: WorkspaceMember;
  invitation: WorkspaceInvitation | null;
}

/**
 * Onboarding without email. An admin adds a person (they appear as a pending
 * member straight away) and receives a unique link; opening the link lets the
 * person set a password and finish their profile, which activates them.
 *
 * Coarse-grained on purpose: with Supabase every step that touches auth
 * accounts has to run server-side with the service role, so each method is one
 * round trip there and one IndexedDB transaction locally.
 */
export interface OnboardingRepository {
  /** Creates the account (if new), the INVITED membership, team memberships and a fresh invitation. */
  invite(input: InviteMemberInput): Promise<InviteResult>;
  /** Every invitation of the workspace, live or not. Admin only. */
  listInvitations(workspaceId: EntityId): Promise<WorkspaceInvitation[]>;
  /** Revokes any live invitation for the member and issues a new one. */
  regenerate(workspaceId: EntityId, userId: EntityId): Promise<WorkspaceInvitation>;
  /** Removes a member who never finished onboarding, together with their invitations and (when unused elsewhere) their account. */
  cancel(workspaceId: EntityId, userId: EntityId): Promise<void>;
  /**
   * Sends an existing member through onboarding again: their membership goes back
   * to INVITED and a fresh link is issued. They set a new password when they open it.
   */
  /** `actorId` is who asks; the server reads it from the session instead. */
  reinitiate(workspaceId: EntityId, userId: EntityId, actorId?: EntityId): Promise<WorkspaceInvitation>;
  /** What the workspace's join link may show; safe to call signed out. */
  previewSelfJoin(key: string): Promise<SelfJoinPreview>;
  /**
   * Adds whoever opened the join link as a pending member, as "Add member" does,
   * and hands back the token of their personal link, where they finish as anyone
   * invited does. Only for an email the app has never seen: one it knows is
   * refused with what to do instead, because an existing account is not the
   * link holder's to set a password on.
   */
  selfJoin(input: SelfJoinInput): Promise<{ token: string }>;
  /** What the join page may show for a token; safe to call signed out. */
  preview(token: string): Promise<InvitationPreview>;
  /** Sets the password and profile, activates the membership and burns the token. Returns the sign-in email. */
  /** `waiting`: finished through the join link, so waiting for an admin (migration 0122). */
  complete(input: CompleteOnboardingInput): Promise<{ email: string; userId: EntityId; waiting?: boolean }>;
}

export interface TeamRepository {
  listByWorkspace(workspaceId: EntityId): Promise<Team[]>;
  getById(id: EntityId): Promise<Team | null>;
  create(input: TeamInput): Promise<Team>;
  update(id: EntityId, patch: Partial<Omit<Team, "id" | "createdAt">>): Promise<Team>;
  delete(id: EntityId): Promise<void>;
  listMembersByWorkspace(workspaceId: EntityId): Promise<TeamMember[]>;
  listMembers(teamId: EntityId): Promise<TeamMember[]>;
  addMember(teamId: EntityId, userId: EntityId, role: TeamRole): Promise<TeamMember>;
  removeMember(teamId: EntityId, userId: EntityId): Promise<void>;
}

export interface BoardRepository {
  listByWorkspace(workspaceId: EntityId): Promise<Board[]>;
  getById(id: EntityId): Promise<Board | null>;
  getBySlug(workspaceId: EntityId, slug: string): Promise<Board | null>;
  create(input: BoardInput & { slug: string }): Promise<Board>;
  update(id: EntityId, patch: Partial<Omit<Board, "id" | "createdAt">>): Promise<Board>;
  /** Deletes the board and every group, column, item, value, comment and favourite under it. */
  delete(id: EntityId): Promise<void>;

  listMembers(boardId: EntityId): Promise<BoardMember[]>;
  listMembersByWorkspace(workspaceId: EntityId): Promise<BoardMember[]>;
  setMember(boardId: EntityId, userId: EntityId, role: BoardRole): Promise<BoardMember>;
  removeMember(boardId: EntityId, userId: EntityId): Promise<void>;
  /**
   * Those of these people who can see the board, by the database's own rules
   * (board_viewers, policies/0036). Optional so test doubles need not carry it;
   * a repository without it tells notification delivery nothing is filtered.
   */
  viewersOf?(boardId: EntityId, userIds: readonly EntityId[]): Promise<EntityId[]>;

  listFavourites(userId: EntityId): Promise<BoardFavourite[]>;
  addFavourite(boardId: EntityId, userId: EntityId): Promise<BoardFavourite>;
  removeFavourite(boardId: EntityId, userId: EntityId): Promise<void>;

  listGroups(boardId: EntityId): Promise<BoardGroup[]>;
  getGroup(id: EntityId): Promise<BoardGroup | null>;
  /** `id` lets an optimistic UI keep the id it already rendered (see useBoardMutations). */
  createGroup(input: Omit<BoardGroup, "id" | "createdAt"> & { id?: EntityId }): Promise<BoardGroup>;
  updateGroup(id: EntityId, patch: Partial<Omit<BoardGroup, "id" | "boardId" | "createdAt">>): Promise<BoardGroup>;
  /** Deletes the group and every item in it. */
  deleteGroup(id: EntityId): Promise<void>;
  reorderGroups(boardId: EntityId, orderedIds: EntityId[]): Promise<BoardGroup[]>;

  listColumns(boardId: EntityId): Promise<BoardColumn[]>;
  /** Several boards' columns in one read (the Calendar's). */
  listColumnsForBoards(boardIds: readonly EntityId[]): Promise<BoardColumn[]>;
  getColumn(id: EntityId): Promise<BoardColumn | null>;
  createColumn(input: BoardColumnInput & { position?: number; id?: EntityId }): Promise<BoardColumn>;
  updateColumn(id: EntityId, patch: Partial<Omit<BoardColumn, "id" | "boardId" | "createdAt">>): Promise<BoardColumn>;
  /** Deletes the column and every value stored against it. */
  deleteColumn(id: EntityId): Promise<void>;
  reorderColumns(boardId: EntityId, orderedIds: EntityId[]): Promise<BoardColumn[]>;
}

export interface ItemRepository {
  listByBoard(boardId: EntityId, options?: { includeArchived?: boolean }): Promise<Item[]>;
  /** Keeps the brief a booking composed on its task, for any Brief column to show. */
  setBookingBrief(itemId: EntityId, brief: string | null): Promise<void>;
  /** The booking briefs of those of these tasks that have one, by task id. */
  listBookingBriefs(itemIds: EntityId[]): Promise<Map<EntityId, string>>;
  /**
   * One page of a board's archive, filtered and counted where the rows live.
   *
   * The board's own read takes every item it has; an archive only ever grows,
   * so it is never read whole. Filtering, ordering, counting and slicing all
   * happen in the database and only the page asked for comes back. Top-level
   * items only: a subitem is archived with its parent and comes back with it.
   */
  listArchivedPage(query: ArchiveQuery): Promise<ArchivePage<Item>>;
  /** How many items sit in a board's archive, filters aside. For the badge on the board. */
  countArchived(boardId: EntityId): Promise<number>;
  /** Tasks on the board now: top-level and not archived. A count only, no rows. */
  countLive(boardId: EntityId): Promise<number>;
  /** countLive for several boards at once; every board asked for has an entry. */
  countLiveMany(boardIds: EntityId[]): Promise<Map<EntityId, number>>;
  listByIds(ids: EntityId[]): Promise<Item[]>;
  /** Whoever already holds this ticket, across the boards given. For the uniqueness check. */
  listByTicket(boardIds: EntityId[], ticket: string): Promise<Item[]>;
  /**
   * Whether a task in the workspace other than `itemId` (and those linked to it
   * across a link carrying the ticket) holds this ticket, boards the caller
   * cannot read included. Yes or no only. The local store reads everything, so
   * `listByTicket` has already answered there.
   */
  ticketTaken(workspaceId: EntityId, ticket: string, itemId: EntityId): Promise<boolean>;
  /** Whether the caller may edit this task's board, as the database decides it. */
  canEdit(itemId: EntityId): Promise<boolean>;
  /** Every task on these boards that holds a ticket. For rewriting a workspace's prefix. */
  listTicketed(boardIds: EntityId[]): Promise<Item[]>;
  /** How many of them there are, counted where the rows live: the sentence before a prefix change does not need the rows themselves. */
  countTicketed(boardIds: EntityId[]): Promise<number>;
  /**
   * Puts a new prefix on every ticket these boards hold, keeping each number.
   * Returns how many changed.
   *
   * Not `updateMany`: every ticket takes a different new value, so nothing
   * batches and a few hundred tickets become a few hundred round trips. This is
   * one statement, which also means it cannot be left half-applied by somebody
   * who gave up waiting and closed the tab.
   */
  rewriteTicketPrefix(boardIds: EntityId[], prefix: string): Promise<number>;
  getById(id: EntityId): Promise<Item | null>;
  create(input: ItemInput & { position: number; id?: EntityId }): Promise<Item>;
  update(id: EntityId, patch: Partial<Omit<Item, "id" | "boardId" | "createdAt">>): Promise<Item>;
  updateMany(patches: Array<{ id: EntityId; patch: Partial<Omit<Item, "id" | "boardId" | "createdAt">> }>): Promise<Item[]>;
  /** Who the asset lines put on this item's PIC (see `ItemAssetService.syncPic`). Not part of `Item`: read only when lines change people. */
  getPicFromAssets(itemId: EntityId): Promise<EntityId[]>;
  setPicFromAssets(itemId: EntityId, userIds: EntityId[]): Promise<void>;
  /**
   * Moves an item, with its subitems and its deliverables, onto another board.
   *
   * `boardId` is not patchable through `update` on purpose: an item carries
   * rows that name its board, and changing the one field would strand them.
   * This moves the lot — the item, its subitems, and the `board_id` its
   * deliverables carry — and drops every column value belonging to a column of
   * the board being left, because a value is keyed by a column that the new
   * board does not have. What the new board's columns should say is the
   * caller's business: it maps them and writes the result afterwards.
   *
   * Everything that identifies the item survives, ids included, so provenance
   * and links pointing at it still resolve. That is the whole reason this is a
   * move rather than a copy and a delete.
   */
  /**
   * Moves a task (and its own subitems) to another board. With `onlyFromBoardId`
   * the move happens only while the task is still there, decided by the task's
   * own row in one step: of two people moving it at once, one moves it and the
   * other is refused (MOVED_MEANWHILE) before anything of theirs is written.
   */
  moveToBoard(itemId: EntityId, input: { boardId: EntityId; groupId: EntityId; position: number; onlyFromBoardId?: EntityId }): Promise<Item>;
  /** Deletes items, their subitems, values and comments. */
  deleteMany(ids: EntityId[]): Promise<void>;

  listValuesByBoard(boardId: EntityId): Promise<ItemColumnValue[]>;
  listValuesByItem(itemId: EntityId): Promise<ItemColumnValue[]>;
  /**
   * Values for a set of items, whichever board they sit on.
   *
   * For readers that hold a list of items rather than a board: asking each of
   * their boards for everything it holds reads far more than the answer needs,
   * and one call per item is worse still.
   */
  listValuesByItems(itemIds: EntityId[]): Promise<ItemColumnValue[]>;
  listValuesByColumns(columnIds: EntityId[]): Promise<ItemColumnValue[]>;
  /**
   * The values on these boards that name this person: every cell whose
   * `userIds` holds them. Asked by the database, so a person's tasks are found
   * without reading every cell of every board. Which column a value sits in is
   * not checked here; the caller holds the columns and decides which count.
   *
   * `direct` reads the table itself rather than through the database's check
   * of what the signed-in person may see: for the server's service-role read,
   * where there is no one signed in, the check finds nothing, and the caller
   * trims by viewer afterwards.
   */
  listValuesNamingUser(boardIds: EntityId[], userId: EntityId, options?: { direct?: boolean }): Promise<ItemColumnValue[]>;
  setValue(itemId: EntityId, columnId: EntityId, value: ColumnValue): Promise<ItemColumnValue>;
  setValues(values: Array<{ itemId: EntityId; columnId: EntityId; value: ColumnValue }>): Promise<ItemColumnValue[]>;
  /**
   * Writes only the pairs that have no value yet and leaves existing rows alone.
   * For defaults applied while a record is being created: a value the user set in
   * the meantime must win over the default that lands a moment later.
   */
  setValuesIfAbsent(values: Array<{ itemId: EntityId; columnId: EntityId; value: ColumnValue }>): Promise<ItemColumnValue[]>;
}

export interface ItemLinkRepository {
  /** Links touching the item, from either side. */
  listByItem(itemId: EntityId): Promise<ItemLink[]>;
  /** Links touching any of the items (de-duplicated). */
  listByItems(itemIds: EntityId[]): Promise<ItemLink[]>;
  /** Every link in the workspace, for reads that span every board (the dashboard). */
  listByWorkspace(workspaceId: EntityId): Promise<ItemLink[]>;
  getById(id: EntityId): Promise<ItemLink | null>;
  /** Returns the existing link when the pair is already linked. */
  create(input: ItemLinkInput): Promise<ItemLink>;
  update(id: EntityId, patch: Partial<Pick<ItemLink, "excluded" | "pairs">>): Promise<ItemLink>;
  delete(id: EntityId): Promise<void>;
}

/** Docs (migration 0107): lists without the page, one doc with it. */
export interface DocRepository {
  listByWorkspace(workspaceId: EntityId): Promise<DocSummary[]>;
  getById(id: EntityId): Promise<Doc | null>;
  create(input: DocInput): Promise<Doc>;
  update(id: EntityId, patch: DocPatch): Promise<Doc>;
  delete(id: EntityId): Promise<void>;
}

/** A task as a tag needs it: enough to name it and to say where it lives, nothing else. */
export interface TagTaskRow {
  id: EntityId;
  name: string;
  ticket: string | null;
  boardId: EntityId;
  archived: boolean;
}

/** A tracker sheet's name and tracker, without its rows. */
export interface TagSheetRow {
  id: EntityId;
  trackerId: EntityId;
  name: string;
}

/** An asset line's name and task. */
export interface TagAssetRow {
  id: EntityId;
  itemId: EntityId;
  boardId: EntityId;
  name: string;
}

/** An asset block's name and task: a block is the lines that share its id. */
export interface TagBlockRow {
  blockId: EntityId;
  itemId: EntityId;
  boardId: EntityId;
  name: string;
}

/**
 * The lean reads behind tags in updates (TagService).
 *
 * Every read goes through the reader's own access (RLS on Supabase): what
 * comes back is what this person may see, and nothing else. Ids are only ever
 * asked for in the handful one task's updates name, never a workspace's worth.
 */
export interface TagRepository {
  /** False where there is no account behind the page (a shared link, a portal): nothing to search with. */
  readonly available: boolean;
  /** Live top-level tasks whose name or ticket contains the text, at most `limit`; with no text, the ones changed last. */
  searchTasks(workspaceId: EntityId, query: string, limit: number): Promise<TagTaskRow[]>;
  tasksByIds(ids: readonly EntityId[]): Promise<TagTaskRow[]>;
  /** Every sheet of every tracker in the workspace the reader may see, by name only. */
  sheetsInWorkspace(workspaceId: EntityId): Promise<TagSheetRow[]>;
  assetsByIds(ids: readonly EntityId[]): Promise<TagAssetRow[]>;
  /** Blocks by block id, one row each, from the lines the reader may see. */
  blocksByIds(blockIds: readonly EntityId[]): Promise<TagBlockRow[]>;
}

export interface TrackerRepository {
  listByWorkspace(workspaceId: EntityId): Promise<Tracker[]>;
  getById(id: EntityId): Promise<Tracker | null>;
  create(input: TrackerInput): Promise<Tracker>;
  update(id: EntityId, patch: Partial<Omit<Tracker, "id" | "workspaceId" | "createdAt">>): Promise<Tracker>;
  /** Deletes the tracker and every sheet in it. */
  delete(id: EntityId): Promise<void>;

  listSheets(trackerId: EntityId): Promise<TrackerSheet[]>;
  getSheet(id: EntityId): Promise<TrackerSheet | null>;
  createSheet(input: TrackerSheetInput): Promise<TrackerSheet>;
  updateSheet(id: EntityId, patch: Partial<Omit<TrackerSheet, "id" | "trackerId" | "createdAt">>): Promise<TrackerSheet>;
  /**
   * The same, only if nobody saved the sheet since `expectedUpdatedAt`; null
   * when somebody did, so the caller can merge their change and try again.
   */
  updateSheetIfCurrent(id: EntityId, patch: Partial<Omit<TrackerSheet, "id" | "trackerId" | "createdAt">>, expectedUpdatedAt: string): Promise<TrackerSheet | null>;
  /** The sheet holding a task's deliverables, if one does. */
  getSheetByItem(itemId: EntityId): Promise<TrackerSheet | null>;
  deleteSheet(id: EntityId): Promise<void>;
  reorderSheets(trackerId: EntityId, orderedIds: EntityId[]): Promise<TrackerSheet[]>;
}

/**
 * The workspace's shared option lists (asset types, stakeholder groups). A list
 * nobody has edited has no rows: the domain stands the built-in defaults in for
 * it, and the first save writes the list out whole.
 */
export interface WorkspaceListRepository {
  listByWorkspace(workspaceId: EntityId): Promise<WorkspaceListOption[]>;
  /** Replaces one list with exactly these options, in this order. */
  replace(workspaceId: EntityId, listKey: WorkspaceListKey, options: WorkspaceListOptionInput[]): Promise<WorkspaceListOption[]>;
}

/**
 * Stakeholder departments, their portals, and what each portal publishes.
 *
 * Departments are reconciled from the stakeholder-groups list rather than
 * edited directly, so there is no plain `create` here: `reconcile` takes the
 * whole list plus the renames the editor recorded and settles identity in one
 * operation. See StakeholderPortalService.
 */
export interface StakeholderPortalRepository {
  listDepartments(workspaceId: EntityId, options?: { includeDisabled?: boolean }): Promise<StakeholderDepartment[]>;
  getDepartment(id: EntityId): Promise<StakeholderDepartment | null>;
  createDepartment(input: StakeholderDepartmentInput): Promise<StakeholderDepartment>;
  updateDepartment(id: EntityId, patch: Partial<Pick<StakeholderDepartment, "name" | "color" | "position" | "status">>): Promise<StakeholderDepartment>;

  listPortals(workspaceId: EntityId): Promise<StakeholderPortal[]>;
  /** The workspace's own portal: the row with no department. Null before one is made. */
  getUnifiedPortal(workspaceId: EntityId): Promise<StakeholderPortal | null>;
  /**
   * The same portal as a member may read it (migration 0118): the link and its
   * settings, with no password hash, only whether there is one. Null before
   * the portal is made, and for a guest or anyone outside the workspace.
   */
  getUnifiedPortalForMember(workspaceId: EntityId): Promise<{ portal: StakeholderPortal; hasPassword: boolean } | null>;
  getPortalByDepartment(departmentId: EntityId): Promise<StakeholderPortal | null>;
  /** The one lookup a visitor's request turns into. Returns null for an unknown token. */
  getPortalByToken(token: string): Promise<StakeholderPortal | null>;
  createPortal(input: StakeholderPortalInput): Promise<StakeholderPortal>;
  updatePortal(id: EntityId, patch: PortalPatch): Promise<StakeholderPortal>;

  /** A department's requests, newest first, bounded and cursored for stable pagination. */
  listRequests(departmentId: EntityId, options?: { limit?: number; cursor?: string | null }): Promise<{ rows: PortalRequest[]; nextCursor: string | null }>;
  /** How many requests a department has, for the management screen's count. */
  countRequests(departmentId: EntityId): Promise<number>;
  /** The provenance of one item, if it has any. The scope check every task read starts from. */
  getRequestByItem(workspaceId: EntityId, itemId: EntityId): Promise<PortalRequest | null>;
  listRequestsByItems(workspaceId: EntityId, itemIds: readonly EntityId[]): Promise<PortalRequest[]>;
  createRequest(input: PortalRequestInput): Promise<PortalRequest>;
  updateRequest(id: EntityId, patch: Partial<Pick<PortalRequest, "departmentId" | "publicBrief">>): Promise<PortalRequest>;
  deleteRequest(id: EntityId): Promise<void>;

  /** The receipt a submission key already produced, or null when the key is new. */
  getSubmission(portalId: EntityId, submissionKey: string): Promise<PortalSubmission | null>;
  /**
   * Records a submission. Rejects a key that already exists — the unique
   * constraint is the arbiter, so two parallel retries cannot both win.
   */
  createSubmission(input: Omit<PortalSubmission, "id" | "createdAt">): Promise<PortalSubmission>;
  /** Fills in the receipt once the booking behind a claimed key is durable. */
  completeSubmission(id: EntityId, patch: { itemId: EntityId; receipt: unknown }): Promise<PortalSubmission>;
  /** Releases a claimed key whose booking failed, so the caller may retry with it. */
  deleteSubmission(id: EntityId): Promise<void>;
}

export interface ItemAssetRepository {
  /** One line, or null — read before an edit so the activity feed can say what changed. */
  getById(id: EntityId): Promise<ItemAsset | null>;
  /** An item's asset lines in position order. */
  listByItem(itemId: EntityId): Promise<ItemAsset[]>;
  /** The lines of several items at once, for the far side of a board's links. */
  listByItems(itemIds: EntityId[]): Promise<ItemAsset[]>;
  /** Every line on a board, for the recap cells. */
  listByBoard(boardId: EntityId): Promise<ItemAsset[]>;
  /** The lines on these boards that this person is in charge of, in board order (position, then age). */
  listAssignedTo(boardIds: EntityId[], userId: EntityId): Promise<ItemAsset[]>;
  create(input: ItemAssetInput): Promise<ItemAsset>;
  update(id: EntityId, patch: ItemAssetPatch): Promise<ItemAsset>;
  delete(id: EntityId): Promise<void>;
  /** The lines a tracker sheet wrote. */
  listBySheet(sheetId: EntityId): Promise<ItemAsset[]>;
  /** Lets a sheet's lines go of it: they stay on their task as lines of its own. */
  detachFromSheet(sheetId: EntityId): Promise<void>;
  /**
   * Makes lines the lines of sheet rows, keeping their ids and dates. A line is
   * taken only while it is in no sheet and unchanged since it was read
   * (`updatedAt`); the ids taken come back, the rest are left alone. With
   * `itemId`, the line also moves to that task (a linked task's line joining
   * this task's sheet), its board following the task's.
   */
  attachToSheet(sheetId: EntityId, pairs: ReadonlyArray<{ id: EntityId; rowId: string; updatedAt: string; itemId?: EntityId; boardId?: EntityId }>): Promise<EntityId[]>;
  /** Several lines in one write, as a sheet is linked or grows. */
  createMany(inputs: ItemAssetInput[]): Promise<ItemAsset[]>;
  deleteMany(ids: EntityId[]): Promise<void>;
}

/**
 * The public link of a board: at most one per board, looked up either from the
 * board (to manage it) or from the token in the link (to serve it).
 */
export interface BoardShareRepository {
  getByBoard(boardId: EntityId): Promise<BoardShare | null>;
  getByToken(token: string): Promise<BoardShare | null>;
  create(input: BoardShareInput): Promise<BoardShare>;
  update(id: EntityId, patch: Partial<Pick<BoardShare, "token" | "enabled" | "expiresAt" | "passwordHash" | "access">>): Promise<BoardShare>;
  delete(id: EntityId): Promise<void>;
}

/** The public link of one task. At most one per item; the same shape as a board's. */
export interface ItemShareRepository {
  getByItem(itemId: EntityId): Promise<ItemShare | null>;
  getByToken(token: string): Promise<ItemShare | null>;
  /** The shares of these tasks that the reader may manage. */
  listByItems(itemIds: readonly EntityId[]): Promise<ItemShare[]>;
  create(input: ItemShareInput): Promise<ItemShare>;
  update(id: EntityId, patch: ItemSharePatch): Promise<ItemShare>;
  delete(id: EntityId): Promise<void>;
}

/**
 * The booking as last sent (src/domain/booking/send-back.ts), kept so a task
 * sent back opens the form with its answers in it. Only the server's service
 * role reads and writes these on Supabase: they hold the requester's email.
 */
export interface BookingRequestRepository {
  get(itemId: EntityId): Promise<StoredBookingRequest | null>;
  /** Writes it whole, made or replaced. */
  put(input: Pick<StoredBookingRequest, "itemId" | "workspaceId" | "request">): Promise<StoredBookingRequest>;
}

/**
 * Tasks sent back to their requester. At most one open per task. Read on
 * Supabase by people who can edit the task (the token is in the row); written
 * by the server's routes alone.
 */
export interface BookingSendBackRepository {
  /** The one waiting on the requester (expired included), if any. */
  openFor(itemId: EntityId): Promise<BookingSendBack | null>;
  getByToken(token: string): Promise<BookingSendBack | null>;
  create(input: Omit<BookingSendBack, "id" | "sentAt" | "resubmittedAt" | "cancelledAt">): Promise<BookingSendBack>;
  update(id: EntityId, patch: Partial<Pick<BookingSendBack, "resubmittedAt" | "cancelledAt">>): Promise<BookingSendBack>;
  /** Of these tasks, the ones waiting on their requester. */
  openItemIds(itemIds: readonly EntityId[]): Promise<EntityId[]>;
  /**
   * Marks it answered only if it is still open, in one step: true when this
   * call did it. Two submissions at once cannot both go through.
   */
  claimResubmission(id: EntityId, at: string): Promise<boolean>;
}

/**
 * The public link of a workspace's dashboard: at most one per workspace, looked
 * up either from the workspace (to manage it) or from the token in the link (to
 * serve it).
 */
export interface DashboardShareRepository {
  getByWorkspace(workspaceId: EntityId): Promise<DashboardShare | null>;
  getByToken(token: string): Promise<DashboardShare | null>;
  create(input: DashboardShareInput): Promise<DashboardShare>;
  update(id: EntityId, patch: Partial<Pick<DashboardShare, "token" | "enabled" | "expiresAt" | "passwordHash">>): Promise<DashboardShare>;
  delete(id: EntityId): Promise<void>;
}

/** Saved booking forms, by name, per workspace. The live form itself lives on the workspace row. */
export interface BookingTemplateRepository {
  listByWorkspace(workspaceId: EntityId): Promise<BookingTemplate[]>;
  getById(id: EntityId): Promise<BookingTemplate | null>;
  create(input: BookingTemplateInput): Promise<BookingTemplate>;
  update(id: EntityId, patch: Partial<Pick<BookingTemplate, "name" | "description" | "template">>): Promise<BookingTemplate>;
  delete(id: EntityId): Promise<void>;
}

/** Every booking form a workspace has published, newest first; admins only. */
export interface BookingPublicationRepository {
  listByWorkspace(workspaceId: EntityId, limit: number): Promise<BookingFormPublication[]>;
  getById(id: EntityId): Promise<BookingFormPublication | null>;
  create(input: BookingFormPublicationInput): Promise<BookingFormPublication>;
  /** Removes these entries of one workspace's history (migration 0129; admins). */
  deleteMany(workspaceId: EntityId, ids: EntityId[]): Promise<void>;
}

/** Saved forms put live for a window of days (migration 0151). Windows never overlap. */
export interface BookingScheduleRepository {
  listByWorkspace(workspaceId: EntityId): Promise<BookingFormSchedule[]>;
  create(input: BookingFormScheduleInput): Promise<BookingFormSchedule>;
  update(id: EntityId, patch: BookingFormSchedulePatch): Promise<BookingFormSchedule>;
  delete(id: EntityId): Promise<void>;
}

/** The workspace Calendar (migration 0162): holidays, leave, key dates, feeds and the page's one read. */
export interface CalendarRepository {
  listHolidays(workspaceId: EntityId): Promise<WorkspaceHoliday[]>;
  createHoliday(input: WorkspaceHolidayInput): Promise<WorkspaceHoliday>;
  updateHoliday(id: EntityId, patch: WorkspaceHolidayPatch): Promise<WorkspaceHoliday>;
  deleteHoliday(id: EntityId): Promise<void>;
  listLeave(workspaceId: EntityId): Promise<LeaveEntry[]>;
  createLeave(input: LeaveEntryInput): Promise<LeaveEntry>;
  updateLeave(id: EntityId, patch: LeaveEntryPatch): Promise<LeaveEntry>;
  deleteLeave(id: EntityId): Promise<void>;
  listKeyDates(workspaceId: EntityId): Promise<CalendarKeyDate[]>;
  createKeyDate(input: CalendarKeyDateInput): Promise<CalendarKeyDate>;
  updateKeyDate(id: EntityId, patch: CalendarKeyDatePatch): Promise<CalendarKeyDate>;
  deleteKeyDate(id: EntityId): Promise<void>;
  /** Dated tasks meeting the range in one read, or null where the store has no such read (the service then builds it). */
  listTasks(workspaceId: EntityId, from: ISODate, to: ISODate): Promise<CalendarTaskRow[] | null>;
  /** This person's live feed in the workspace, if any. */
  getFeed(workspaceId: EntityId, userId: EntityId): Promise<CalendarFeed | null>;
  createFeed(workspaceId: EntityId, userId: EntityId, token: string): Promise<CalendarFeed>;
  revokeFeed(id: EntityId): Promise<void>;
}

/** Board layouts saved under a name, per workspace, for new boards to start from. */
export interface BoardTemplateRepository {
  listByWorkspace(workspaceId: EntityId): Promise<SavedBoardTemplate[]>;
  getById(id: EntityId): Promise<SavedBoardTemplate | null>;
  create(input: SavedBoardTemplateInput): Promise<SavedBoardTemplate>;
  update(id: EntityId, patch: Partial<Pick<SavedBoardTemplate, "name" | "description" | "spec">>): Promise<SavedBoardTemplate>;
  delete(id: EntityId): Promise<void>;
}

/**
 * A board's views saved under a name: the shared ones, and the asker's own.
 * Somebody else's private views are never listed.
 */
/** A board's baseline: each task's planned dates, saved and replaced whole (migration 0105). */
export interface BaselineRepository {
  listByBoard(boardId: EntityId): Promise<ItemBaseline[]>;
  saveForBoard(boardId: EntityId, rows: ItemBaselineInput[]): Promise<void>;
  clearForBoard(boardId: EntityId): Promise<void>;
}

export interface SavedViewRepository {
  listByBoard(boardId: EntityId, userId: EntityId): Promise<SavedBoardView[]>;
  create(input: SavedBoardViewInput): Promise<SavedBoardView>;
  update(id: EntityId, patch: SavedBoardViewPatch): Promise<SavedBoardView>;
  delete(id: EntityId): Promise<void>;
}

/** Blocks of a brief kept under a name, per workspace, to be dropped into any service's brief. */
/** Starred tasks, one person's own. */
export interface ItemFavouriteRepository {
  listByUser(userId: EntityId): Promise<ItemFavourite[]>;
  add(input: Pick<ItemFavourite, "userId" | "itemId" | "boardId">): Promise<ItemFavourite>;
  remove(userId: EntityId, itemIds: EntityId[]): Promise<void>;
}

/** Who follows which boards and tasks (see `@/domain/notification/subscription`). */
export interface SubscriptionRepository {
  /** Everything one person follows in a workspace. */
  listByUser(userId: EntityId, workspaceId: EntityId): Promise<Subscription[]>;
  /** Everyone following these boards, whole or by task: the fan-out filters by task itself. */
  listByBoards(boardIds: EntityId[]): Promise<Subscription[]>;
  /** One person's follow of one board or task; replaces the events of an existing one. */
  upsert(input: SubscriptionInput): Promise<Subscription>;
  delete(id: EntityId): Promise<void>;
}

export interface BookingSavedBlockRepository {
  listByWorkspace(workspaceId: EntityId): Promise<BookingSavedBlock[]>;
  create(input: BookingSavedBlockInput): Promise<BookingSavedBlock>;
  update(id: EntityId, patch: Partial<Pick<BookingSavedBlock, "name" | "block">>): Promise<BookingSavedBlock>;
  delete(id: EntityId): Promise<void>;
}

/** Services stashed for the workspace, to add to any form later. */
export interface BookingSavedServiceRepository {
  listByWorkspace(workspaceId: EntityId): Promise<BookingSavedService[]>;
  create(input: BookingSavedServiceInput): Promise<BookingSavedService>;
  update(id: EntityId, patch: Partial<Pick<BookingSavedService, "name" | "service">>): Promise<BookingSavedService>;
  delete(id: EntityId): Promise<void>;
}

export interface CommentRepository {
  listByItem(itemId: EntityId): Promise<Comment[]>;
  /** Every update on any of the items, for per-item counts across a board. */
  listByItems(itemIds: EntityId[]): Promise<Comment[]>;
  /** Every copy of one update, including the one it was posted from. */
  listBySharedId(sharedId: EntityId): Promise<Comment[]>;
  create(input: CommentInput): Promise<Comment>;
  update(id: EntityId, patch: Pick<Comment, "body" | "mentionUserIds">): Promise<Comment>;
  delete(id: EntityId): Promise<void>;
  /** Gives (`on`) or takes back one person's emoji on a comment. Giving one twice is a no-op. */
  setReaction(comment: Pick<Comment, "id" | "itemId">, userId: EntityId, emoji: string, on: boolean): Promise<void>;
  /** Ticks (`on`) or unticks one checklist box on a comment. Ticking one twice is a no-op. */
  setCheck(comment: Pick<Comment, "id" | "itemId">, key: string, userId: EntityId, on: boolean): Promise<void>;
  /** Pins an update, pins it to the task's overview (taking the overview from any other), or unpins it. */
  setPin(comment: Pick<Comment, "id" | "itemId">, userId: EntityId, state: CommentPinState): Promise<void>;
}

export interface MessageRepository {
  /** Every message between two people, oldest first. */
  listThread(workspaceId: EntityId, userId: EntityId, otherUserId: EntityId): Promise<DirectMessage[]>;
  /** Every message the user sent or received in the workspace, newest first. */
  listForUser(workspaceId: EntityId, userId: EntityId): Promise<DirectMessage[]>;
  create(input: DirectMessageInput): Promise<DirectMessage>;
  /** Marks everything the user received from `otherUserId` as read. */
  markThreadRead(workspaceId: EntityId, userId: EntityId, otherUserId: EntityId): Promise<void>;
  delete(id: EntityId): Promise<void>;
}

export interface ActivityRepository {
  listByWorkspace(workspaceId: EntityId, limit: number): Promise<Activity[]>;
  listByBoard(boardId: EntityId, limit: number): Promise<Activity[]>;
  /** One person's latest moves in a workspace, newest first. */
  listByActor(workspaceId: EntityId, actorId: EntityId, limit: number): Promise<Activity[]>;
  listByItem(itemId: EntityId): Promise<Activity[]>;
  /** Every change of a status in the workspace, oldest first, trimmed to what the dashboard reads. */
  listStatusChanges(workspaceId: EntityId): Promise<StatusChange[]>;
  /**
   * Each task's newest activity of these kinds on a board: one row a task, for
   * a Last updated column. `skipSynced` leaves out changes copied from a linked task.
   */
  listLastByBoard(boardId: EntityId, eventTypes: readonly ActivityEventType[], skipSynced: boolean): Promise<LastActivity[]>;
  /** Each task's newest status change on a board, one row a task (board_status_since, migration 0104). */
  listStatusSinceByBoard(boardId: EntityId): Promise<StatusSince[]>;
  create(input: ActivityInput): Promise<Activity>;
  createMany(inputs: ActivityInput[]): Promise<Activity[]>;
  /** Re-allocating starts a task's history again. Server-side only on Supabase: no policy lets a member delete activity. */
  deleteMany(ids: EntityId[]): Promise<void>;
}

/**
 * Rules, the queue they are woken by, and the log of what they did.
 *
 * Split across three concerns on purpose. The browser only ever touches
 * `listRulesByBoard`, the four rule mutations and `listPendingBoardIds`;
 * everything with `Event` or `claim` in the name is the server-side runner's,
 * and the Supabase policies (policies/0017, 0018) make that split real rather
 * than a convention — a browser may see which boards have a row waiting in the
 * queue, and can neither read the rest of the row's business nor write one.
 */
export interface AutomationRepository {
  listRulesByBoard(boardId: EntityId): Promise<AutomationRule[]>;
  listRulesByWorkspace(workspaceId: EntityId): Promise<AutomationRule[]>;
  getRule(id: EntityId): Promise<AutomationRule | null>;
  createRule(input: AutomationRuleInput): Promise<AutomationRule>;
  updateRule(id: EntityId, patch: AutomationRulePatch): Promise<AutomationRule>;
  deleteRule(id: EntityId): Promise<void>;
  /** Stamped after a drain: how many times it has fired, and what went wrong last. */
  recordRuleOutcome(id: EntityId, outcome: { lastRunAt: string | null; ranCount: number; lastError: string | null }): Promise<void>;

  /** Every enabled rule in the workspace whose trigger is woken by the clock. */
  listScheduledRules(): Promise<AutomationRule[]>;

  /**
   * Takes the next batch of unprocessed events and marks them claimed, so two
   * runners overlapping do not both act on the same change.
   */
  claimEvents(limit: number): Promise<AutomationEvent[]>;
  /**
   * Marks an event processed. `attempts` is the total after this one; the
   * runner knows it from the row it claimed and passes it so the finish is one
   * write rather than a read and a write. Left out, it is read first.
   */
  finishEvent(id: string, outcome: { error?: string | null; attempts?: number }): Promise<void>;
  /** Events raised for a board, newest first — what the board's automation log reads. */
  listRecentEvents(boardId: EntityId, limit: number): Promise<AutomationEvent[]>;
  /**
   * Boards with something still in the queue: the one thing a browser reads
   * from it, so a board can show its automations at work. Scoped by the
   * reader's row access, so it answers "any of my boards" without being told
   * which those are.
   */
  listPendingBoardIds(): Promise<EntityId[]>;

  /** The loop breaker: the depth the runner is about to act at, against one task. */
  markDepth(itemId: EntityId, depth: number): Promise<void>;
  clearMark(itemId: EntityId): Promise<void>;

  /**
   * Claims one scheduled firing, returning false when it has already happened.
   * The uniqueness is the database's, so two runners racing produce one firing.
   */
  claimScheduleFire(ruleId: EntityId, itemId: EntityId | null, fireKey: string): Promise<boolean>;

  listRuns(boardId: EntityId, limit: number): Promise<AutomationRun[]>;
  /** The same log across several boards at once, for the workspace-wide screen. */
  listRunsForBoards(boardIds: EntityId[], limit: number): Promise<AutomationRun[]>;
  listRunsByRule(ruleId: EntityId, limit: number): Promise<AutomationRun[]>;
  recordRuns(inputs: AutomationRunInput[]): Promise<void>;

  /** Drops processed events, old log rows and expired marks. */
  sweep(keepDays: number): Promise<number>;

  /** When the runner last looked at all, whether or not it found anything. */
  readHeartbeat(): Promise<AutomationHeartbeat | null>;
  recordHeartbeat(report: Omit<AutomationHeartbeat, "lastRunAt">): Promise<void>;
}

/** A notification with the delivery its recipient's preferences decided. */
export type DeliverableNotification = NotificationInput & { delivery: StoredDelivery };

/** Per-person "last looked at this item's updates" markers. */
export interface ItemReadRepository {
  /** Item id → ISO time the person last viewed its updates. */
  listByUser(userId: EntityId): Promise<Record<EntityId, string>>;
  markSeen(userId: EntityId, itemId: EntityId, seenAt: string): Promise<void>;
}

/**
 * When each person last opened each task (migration 0124), for the recently
 * visited tasks on Home. Strictly their own.
 */
export interface ItemVisitRepository {
  record(userId: EntityId, itemId: EntityId): Promise<void>;
  /** Their most recent visits, newest first. */
  listRecent(userId: EntityId, limit: number): Promise<Array<{ itemId: EntityId; visitedAt: string }>>;
}

export interface NotificationRepository {
  listByUser(userId: EntityId): Promise<Notification[]>;
  create(input: DeliverableNotification): Promise<Notification>;
  createMany(inputs: DeliverableNotification[]): Promise<Notification[]>;
  markRead(id: EntityId, read: boolean): Promise<Notification>;
  /** Marks read; `delivery` narrows it to one badge (used by "mark all read"). */
  markAllRead(userId: EntityId, delivery?: StoredDelivery, workspaceId?: EntityId): Promise<void>;
  /**
   * Throws the notifications away, rather than marking them read.
   *
   * `delivery` narrows it to one tab, so clearing the loud list does not take
   * the quiet updates with it. A notification is a record that somebody was
   * told, not the thing they were told about — the task, comment or mention it
   * points at is untouched — which is why this is a delete and not an archive.
   */
  deleteAll(userId: EntityId, delivery?: StoredDelivery, workspaceId?: EntityId): Promise<void>;
}

/**
 * One row per person: which events interrupt them, which boards they have
 * unsubscribed from, and whether the browser may raise an OS notification.
 */
export interface NotificationPreferencesRepository {
  /** Null when the person has never changed anything, so defaults apply. */
  get(userId: EntityId): Promise<NotificationPreferences | null>;
  save(userId: EntityId, patch: NotificationPreferencesInput): Promise<NotificationPreferences>;
  /** Preferences for several recipients at once, for the delivery decision. */
  getMany(userIds: readonly EntityId[]): Promise<Map<EntityId, NotificationPreferences>>;
}

/** Administrative operations that only make sense for a resettable local store. */
/** A key of a person's own settings on a board: a view's, or "columns" for the columns they hid on an unsaved Default view. */
export type PersonalViewKey = BoardViewKind | "columns";

export interface DataAdminRepository {
  /** Wipes all data and re-applies the seed. */
  resetToSeed(): Promise<void>;
  /** Marks the current user as having visited a board (for "Recently visited"). */
  /** Marks the board as just opened; with `view`, also remembers the view this person used there. */
  recordBoardVisit(userId: EntityId, boardId: EntityId, view?: BoardViewKind): Promise<void>;
  /** The view this person last used on the board, or null when they never chose one. */
  getBoardVisitView(userId: EntityId, boardId: EntityId): Promise<BoardViewKind | null>;
  /** Per-view settings this person chose on the board, keyed by view kind. */
  getBoardViewSettings(userId: EntityId, boardId: EntityId): Promise<Record<string, unknown>>;
  /** Replaces one view's settings (or, under "columns", the person's hidden columns) on the board for this person, leaving the rest alone. */
  saveBoardViewSettings(userId: EntityId, boardId: EntityId, view: PersonalViewKey, settings: Record<string, unknown>): Promise<void>;
  listRecentBoardIds(userId: EntityId, limit: number): Promise<EntityId[]>;
  /** Serialises every store so the state can be moved to another browser. */
  exportAll(): Promise<DataExport>;
  /** Replaces every store with the contents of a previous export. */
  importAll(data: DataExport): Promise<void>;
}

/** Portable snapshot of the local database (Settings → Data → Export). */
export interface DataExport {
  format: "streamline-export";
  version: 1;
  exportedAt: string;
  stores: Record<string, unknown[]>;
}

export function isDataExport(value: unknown): value is DataExport {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<DataExport>;
  return v.format === "streamline-export" && v.version === 1 && typeof v.stores === "object" && v.stores !== null;
}

export interface Repositories {
  users: UserRepository;
  workspaces: WorkspaceRepository;
  onboarding: OnboardingRepository;
  teams: TeamRepository;
  boards: BoardRepository;
  items: ItemRepository;
  links: ItemLinkRepository;
  trackers: TrackerRepository;
  tags: TagRepository;
  docs: DocRepository;
  comments: CommentRepository;
  itemAssets: ItemAssetRepository;
  workspaceLists: WorkspaceListRepository;
  stakeholderPortals: StakeholderPortalRepository;
  bookingTemplates: BookingTemplateRepository;
  bookingPublications: BookingPublicationRepository;
  bookingSchedules: BookingScheduleRepository;
  calendar: CalendarRepository;
  boardTemplates: BoardTemplateRepository;
  savedViews: SavedViewRepository;
  baselines: BaselineRepository;
  bookingSavedBlocks: BookingSavedBlockRepository;
  bookingSavedServices: BookingSavedServiceRepository;
  subscriptions: SubscriptionRepository;
  itemFavourites: ItemFavouriteRepository;
  boardShares: BoardShareRepository;
  itemShares: ItemShareRepository;
  bookingRequests: BookingRequestRepository;
  bookingSendBacks: BookingSendBackRepository;
  dashboardShares: DashboardShareRepository;
  itemReads: ItemReadRepository;
  itemVisits: ItemVisitRepository;
  messages: MessageRepository;
  activities: ActivityRepository;
  automations: AutomationRepository;
  notifications: NotificationRepository;
  notificationPreferences: NotificationPreferencesRepository;
  admin: DataAdminRepository;
}

export class NotFoundError extends Error {
  constructor(entity: string, id: string) {
    super(`${entity} ${id} was not found`);
    this.name = "NotFoundError";
  }
}
