import type {
  Board,
  BoardColumn,
  BoardGroup,
  BookingBlock,
  BookingForm,
  BookingFormTemplate,
  BookingReceipt,
  BookingRequest,
  BookingTeamOption,
  BookingSavedBlock,
  BookingSavedService,
  BookingServiceType,
  BookingTemplate,
  BookingFormPublication,
  BookingFormPublicationInput,
  BookingPastSummary,
  ColumnValue,
  EntityId,
  Item,
  NotificationInput,
  PriorityColumnSettings,
  TagOption,
  WorkspaceMember,
} from "@/domain";
import { DEFAULT_FORM_VERSION, activeSchedule, formForSubmission, overlappingSchedule, scheduleDatesProblem, scheduleToday, windowOpensAt, type BookingFormSchedule, type LiveBookingForm, type Workspace, landingGroupOf } from "@/domain";
import { BOOKING_ASSET_TYPES, RefusedError, MAX_BOOKING_SAVED_BLOCK_NAME, MAX_BOOKING_TEMPLATE_DESCRIPTION, MAX_BOOKING_TEMPLATE_NAME, copyBlockWithNewIds, defaultBookingFormTemplate, flattenBlocks, formatAnswerDate, intakeGroupOf, isEmptyValue, isQuestionBlock, routeBooking, ruleMatches, serviceById, ticketPrefixOf, toTagOptions } from "@/domain";
import type { Repositories } from "@/data/repositories";
import { NotFoundError } from "@/data/repositories";
import { newId } from "@/lib/ids";
import {
  bookingRequestSchema,
  composeBrief,
  describeBooking,
  isDefaultBookingTemplate,
  mapBookingToColumns,
  normaliseBookingTemplate,
  readBookingBlock,
  readBookingService,
  readBookingTemplate,
  resolveBookingDraft,
  resolveBookingTemplate,
  validateBookingAgainstTemplate,
} from "./booking";
import type { ItemAssetService } from "./item-asset-service";
import { richTextToPlain } from "@/lib/rich-text";
import { mapColumns, translateValue } from "./item-link-sync";
import { projectStatus } from "./portal/portal-projection";
import type { ItemService } from "./item-service";
import type { NotificationService } from "./notification-service";
import type { TicketService } from "./ticket-service";
import type { WorkspaceService } from "./workspace-service";

/**
 * How the browser reaches the booking endpoints when it cannot run the service
 * itself. With Supabase a public booking has no session behind it, so the form
 * is loaded and submitted through the app's own route handlers, which run this
 * same service with the service role. Local mode needs no transport: the
 * browser store is right there.
 */
export interface BookingTransport {
  getForm(input: { workspaceSlug: string; key: string | null }): Promise<BookingForm>;
  submit(input: BookingSubmission): Promise<BookingReceipt>;
  /** The name the workspace has for this email, for the form to fill in. */
  lookupRequester(input: { workspaceSlug: string; key: string | null; email: string }): Promise<string | null>;
  /**
   * Allocating a request: the server's, since the person allocating need not
   * be able to edit the board it goes to (src/server/allocation.ts).
   */
  allocate?(input: { itemId: EntityId; boardId: EntityId }): Promise<{ item: Item; board: Board }>;
  /** The bookings made with this email, when the published form lists them on its receipt. */
  pastBookings?(input: { workspaceSlug: string; key: string | null; email: string }): Promise<BookingPastSummary[]>;
  /** A booked task's receipt link, for someone who can edit it (src/server/task-link.ts); null when it has none. */
  staffTaskLink?(input: { itemId: EntityId }): Promise<string | null>;
}

/**
 * Who asked, as a person the workspace knows.
 *
 * A booking's requester is a person, shown in the board's Requester column
 * like anyone else in a people column. Someone signed in is who they are; for
 * the public form, the email says who: somebody the workspace already has is
 * that person, and somebody new becomes a pending member, as an admin's "Add
 * member" makes one. The name typed on the form is used only for somebody new:
 * the form is public and checks nobody's email, so it renames nobody already
 * in the member list, pending or joined.
 * Pending members cannot sign in or see anything until they onboard.
 *
 * The browser's copy works on the local repositories; the server hands in one
 * that uses the service role (src/server/requesters.ts).
 */
export interface RequesterDirectory {
  /** This workspace's person with this email, whatever their status. */
  find(workspaceId: EntityId, email: string): Promise<{ userId: EntityId; name: string } | null>;
  /**
   * The person for this email: found (keeping the name they have), or added as
   * a pending member under the typed name. Null for an account this workspace
   * does not have: a public form never adds an existing person anywhere.
   */
  ensure(workspaceId: EntityId, person: { name: string; email: string }, invitedBy: EntityId): Promise<EntityId | null>;
}

/** "Priya Nair" as a first and last name, for the profile. */
export function splitPersonName(name: string): { firstName: string; lastName: string; displayName: string } {
  const displayName = name.trim().replace(/\s+/g, " ");
  const [first = "", ...rest] = displayName.split(" ");
  return { firstName: first, lastName: rest.join(" "), displayName };
}

function localRequesterDirectory(repos: Repositories): RequesterDirectory {
  const inWorkspace = async (workspaceId: EntityId, email: string) => {
    const user = await repos.users.getByEmail(email.trim().toLowerCase());
    if (!user) return { user: null, member: null };
    const member = (await repos.workspaces.listMembers(workspaceId)).find((m) => m.userId === user.id) ?? null;
    return { user, member };
  };
  return {
    async find(workspaceId, email) {
      const { user, member } = await inWorkspace(workspaceId, email);
      return user && member ? { userId: user.id, name: user.displayName } : null;
    },
    async ensure(workspaceId, person, invitedBy) {
      const email = person.email.trim().toLowerCase();
      const name = splitPersonName(person.name);
      const { user, member } = await inWorkspace(workspaceId, email);
      // Somebody the workspace has keeps their name, pending or joined: see the note above.
      if (user && member) return user.id;
      // An account this workspace does not have is left alone: a public form never adds anyone. See requesters.ts.
      if (user) return null;
      const invited = await repos.onboarding.invite({ workspaceId, invitedBy, email, firstName: name.firstName || email, lastName: name.lastName, jobTitle: null, role: "MEMBER", teamIds: [] });
      return invited.user.id;
    },
  };
}

export interface BookingSubmission {
  workspaceSlug: string;
  /** The secret from the public link; null from inside the app. */
  key: string | null;
  request: BookingRequest;
  /**
   * The signed-in member booking, when there is one: the item is recorded as
   * theirs. Only honoured where the caller is trusted (local mode, or the server
   * after checking the session); the HTTP transport drops it and the server
   * reads the session instead.
   */
  actorId?: EntityId | null;
}

/** Where a booking goes when the group its rule picked has been deleted. */
export const ALLOCATED_GROUP_NAME = "Allocated";

export class BookingAccessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BookingAccessError";
  }
}

/**
 * A booking the form's own rules refuse: an answer missing, a department or a
 * service not on the list, a board with nowhere to put it. The HTTP layer turns
 * it into a 400 with this message; a plain Error there read as a server fault.
 */
export class BookingValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BookingValidationError";
  }
}

/** What booking needs of the receipt links (BookingTaskLinkService). */
export interface BookingTaskLinks {
  linkFor(itemId: EntityId, workspaceSlug: string): Promise<string>;
  shareForBooking(itemId: EntityId, actorId: EntityId): Promise<void>;
  receiptLinkOpen(itemId: EntityId): Promise<boolean>;
}

export class BookingService {
  private requesterDirectory: RequesterDirectory | null = null;

  /** The server's directory, which can add people through the service role. */
  useRequesters(directory: RequesterDirectory): void {
    this.requesterDirectory = directory;
  }

  /** The directory handed in, or the local one. */
  private get requesters(): RequesterDirectory {
    return (this.requesterDirectory ??= localRequesterDirectory(this.repos));
  }

  private taskLinks: BookingTaskLinks | null = null;

  /** Where a receipt's task link comes from (BookingTaskLinkService). */
  useTaskLinks(links: BookingTaskLinks): void {
    this.taskLinks = links;
  }

  /**
   * The task's own link for its receipt, while its share still opens from
   * the receipt address (made at booking when the form gave task links; New
   * link retires it), else null.
   */
  async taskLinkFor(workspaceId: EntityId, itemId: EntityId): Promise<string | null> {
    if (!this.taskLinks) return null;
    // While the task's share is still opened by its receipt address (0165); New link retires it.
    if (!(await this.taskLinks.receiptLinkOpen(itemId).catch(() => false))) return null;
    const workspace = await this.repos.workspaces.getById(workspaceId);
    if (!workspace) return null;
    return this.taskLinks.linkFor(itemId, workspace.slug).catch(() => null);
  }

  /**
   * A booked task's receipt link, for its Share dialog: the same link its
   * requester was given, while its share still opens from it. Null for a task
   * that was not booked, or whose receipt address is retired.
   */
  async staffTaskLink(workspaceId: EntityId, item: Pick<Item, "id" | "bookedVia" | "parentItemId">): Promise<string | null> {
    if (!item.bookedVia || item.parentItemId) return null;
    if (this.transport?.staffTaskLink) return this.transport.staffTaskLink({ itemId: item.id });
    return this.taskLinkFor(workspaceId, item.id);
  }

  /** This workspace's person for an email, by whichever directory is in use. */
  async requesterOf(workspaceId: EntityId, email: string): Promise<{ userId: EntityId; name: string } | null> {
    const clean = email.trim().toLowerCase();
    return clean ? this.requesters.find(workspaceId, clean) : null;
  }

  /** Who a booking is written as on this board when nobody signed in made it. */
  bookingActor(members: readonly WorkspaceMember[], board: Board): EntityId {
    return this.actorFor(members, board, null);
  }

  /** This workspace's name for an email, by whichever directory is in use (the portal's lookup, in local mode). */
  async requesterNameFor(workspaceId: EntityId, email: string): Promise<string | null> {
    return (await this.requesters.find(workspaceId, email.trim().toLowerCase()))?.name ?? null;
  }

  /**
   * The name the workspace has for this email, for the booking form to fill in
   * as someone types. Nothing for an email it does not know.
   */
  async lookupRequester(input: { workspaceSlug: string; key: string | null; email: string }): Promise<string | null> {
    const email = input.email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return null;
    if (this.transport) return this.transport.lookupRequester({ ...input, email });
    const workspace = await this.requireWorkspace(input.workspaceSlug, input.key);
    return (await this.requesters.find(workspace.id, email))?.name ?? null;
  }

  /**
   * The bookings made with this email, newest first, for the receipt to list.
   * Nothing unless the published form says to show them.
   */
  async pastBookings(input: { workspaceSlug: string; key: string | null; email: string }): Promise<BookingPastSummary[]> {
    const email = input.email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return [];
    if (this.transport) return this.transport.pastBookings ? this.transport.pastBookings({ ...input, email }) : [];
    const workspace = await this.requireWorkspace(input.workspaceSlug, input.key);
    return this.pastBookingsFor(workspace.id, email);
  }

  /**
   * The tasks whose Requester column names the person with this email, on any
   * board of the workspace (a booking moves when it is allocated). Ticket, name,
   * when and status only. The form's own switch decides, here on the server,
   * so a form that does not list them answers nothing to anyone who asks.
   */
  async pastBookingsFor(workspaceId: EntityId, email: string, limit = 20): Promise<BookingPastSummary[]> {
    const clean = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) return [];
    const workspace = await this.repos.workspaces.getById(workspaceId);
    if (!workspace || (await liveBookingForm(this.repos, workspace)).template.review.showPastBookings !== true) return [];
    const person = await this.requesters.find(workspaceId, clean);
    if (!person) return [];
    const boards = (await this.repos.boards.listByWorkspace(workspaceId)).filter((b) => b.archivedAt === null);
    const named = await this.repos.items.listValuesNamingUser(
      boards.map((b) => b.id),
      person.userId,
    );
    const ids = [...new Set(named.filter((v) => v.value.type === "REQUESTER").map((v) => v.itemId))];
    if (ids.length === 0) return [];
    const items = (await this.repos.items.listByIds(ids))
      // Bookings only: a hand-made task with a Requester column was never booked.
      .filter((item) => item.archivedAt === null && item.parentItemId === null && !!item.bookedVia)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
    const onBoards = [...new Set(items.map((item) => item.boardId))];
    const [columnsByBoard, values, portal] = await Promise.all([
      Promise.all(onBoards.map(async (id) => [id, await this.repos.boards.listColumns(id)] as const)).then((rows) => new Map(rows)),
      this.repos.items.listValuesByItems(items.map((item) => item.id)),
      // The workspace's portal opens each one; its own password still stands in front of it.
      this.repos.stakeholderPortals.getUnifiedPortal(workspaceId).catch(() => null),
    ]);
    const portalPath = (itemId: EntityId) => (portal?.enabled ? `/${encodeURIComponent(workspace.slug)}/portal?task=${encodeURIComponent(itemId)}` : null);
    const valuesByItem = new Map<EntityId, Map<string, ColumnValue>>();
    for (const row of values) {
      const map = valuesByItem.get(row.itemId) ?? new Map<string, ColumnValue>();
      map.set(row.columnId, row.value);
      valuesByItem.set(row.itemId, map);
    }
    return items.map((item) => {
      const status = projectStatus(columnsByBoard.get(item.boardId) ?? [], valuesByItem.get(item.id));
      return { itemId: item.id, ticket: item.ticket ?? null, title: item.name, bookedAt: item.createdAt, status: status ? { name: status.name, color: status.color } : null, portalPath: portalPath(item.id) };
    });
  }

  /**
   * The workspace's active departments, written out from Settings' list the
   * first time anything asks (see StakeholderPortalService.ensureDepartments).
   * Handed in once both services exist, since the portal builds its form
   * through this one.
   */
  private departmentsOf: (workspaceId: EntityId) => Promise<ReadonlyArray<{ name: string; color: string; status?: string }>> = (workspaceId) => this.repos.stakeholderPortals.listDepartments(workspaceId);

  useDepartments(source: (workspaceId: EntityId) => Promise<ReadonlyArray<{ name: string; color: string; status?: string }>>): void {
    this.departmentsOf = source;
  }

  constructor(
    private readonly repos: Repositories,
    private readonly workspace: WorkspaceService,
    private readonly items: ItemService,
    private readonly assets: ItemAssetService,
    private readonly notifications: NotificationService,
    private readonly tickets: TicketService,
    private readonly transport: BookingTransport | null,
  ) {}

  // ---- the public form -----------------------------------------------------

  /**
   * What the booking page shows. `key` is the secret from the public link; pass
   * null from inside the app, where the person is already signed in (the
   * transport carries their session instead).
   */
  async getForm(input: { workspaceSlug: string; key: string | null }): Promise<BookingForm> {
    if (this.transport) return this.transport.getForm(input);
    const workspace = await this.requireWorkspace(input.workspaceSlug, input.key);
    return this.buildForm(workspace.id);
  }

  async submit(input: BookingSubmission): Promise<BookingReceipt> {
    if (this.transport) return this.transport.submit(input);
    const workspace = await this.requireWorkspace(input.workspaceSlug, input.key);
    return this.book(workspace.id, input.request, input.actorId ?? null);
  }

  /**
   * The system entities with the workspace's teams and boards: the quick
   * read-only lookup when everything is in place, the create-or-repair path
   * when it is not (a brand-new workspace, or a system row someone archived).
   */
  private async systemEntities(workspaceId: EntityId) {
    const found = await this.workspace.findSystemEntities(workspaceId);
    if (found) return found;
    const ensured = await this.workspace.ensureSystemEntities(workspaceId);
    const [teams, boards] = await Promise.all([this.repos.teams.listByWorkspace(workspaceId), this.repos.boards.listByWorkspace(workspaceId)]);
    return { ...ensured, teams, boards };
  }

  /** The form for a workspace, once the caller has been allowed in. */
  /**
   * `draft`: the form being edited (the workspace's saved draft) in place of the
   * live one, for the preview page; the live form when there is no draft.
   */
  async buildForm(workspaceId: EntityId, which: { draft?: boolean } = {}): Promise<BookingForm> {
    const { workspace, board: allocation, teams, boards } = await this.systemEntities(workspaceId);
    const offered = teams.filter((t) => t.archivedAt === null && !t.system).sort((a, b) => a.name.localeCompare(b.name));
    const receiving = offered.map((team) => (team.bookingBoardId ? boards.find((b) => b.id === team.bookingBoardId && b.archivedAt === null && !b.system) : undefined));
    const columns = await this.repos.boards.listColumns(allocation.id);

    const priorityColumn = columns.find((c) => c.type === "PRIORITY");
    const priorities = priorityColumn ? (priorityColumn.settings as PriorityColumnSettings).labels.map((l) => ({ name: l.name, color: l.color })) : [];
    // The workspace's own list first (Settings → Departments), then the receiving
    // column's palette, then the built-in words.
    const assetColumn = columns.find((c) => c.type === "TAGS" && c.settings.kind === "tags" && c.name.toLowerCase().includes("asset"));
    const columnTypes = assetColumn && assetColumn.settings.kind === "tags" && assetColumn.settings.options.length ? assetColumn.settings.options : BOOKING_ASSET_TYPES;
    const storedLists = await this.repos.workspaceLists.listByWorkspace(workspaceId);
    const listTypes = storedLists.filter((row) => row.listKey === "ASSET_TYPES");
    const assetTypes = listTypes.length > 0 ? toTagOptions(listTypes) : columnTypes;

    const options: BookingTeamOption[] = offered.map((team, i) => ({ id: team.id, name: team.name, description: team.description, color: team.color, icon: team.icon, boardName: receiving[i]?.name ?? null }));
    // The form live today: a scheduled one while its window runs, else the default.
    const live = await liveBookingForm(this.repos, workspace);
    const draft = which.draft && workspace.bookingFormDraft ? readBookingTemplate(workspace.bookingFormDraft) : null;
    const template = draft ?? live.template;
    // The boards the form's own routing names, so it can tell the requester where a booking goes. Only those.
    const named = new Set<string>();
    for (const service of template.services) {
      if (!service.routing?.enabled) {
        if (service.boardId) named.add(service.boardId);
        continue;
      }
      for (const rule of service.routing.rules) named.add(rule.boardId);
      if (service.routing.otherwise.kind === "board") named.add(service.routing.otherwise.boardId);
    }
    const routedBoards = boards
      .filter((b) => named.has(b.id) && b.archivedAt === null && !b.system)
      .map((b) => ({ id: b.id, name: b.name, teamName: teams.find((t) => t.id === b.teamId)?.name ?? null }));
    // The stakeholder groups, so "school or department" is picked from a list
    // rather than typed six different ways.
    const departments: TagOption[] = (await this.activeDepartments(workspaceId)).map((row) => ({ name: row.name, color: row.color as TagOption["color"] }));
    // The team's closures from today on. A store without the Calendar yet has none.
    const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
    const closures = (await this.repos.calendar.listHolidays(workspaceId).catch(() => []))
      .filter((h) => h.endsOn >= today)
      .slice(0, 40)
      .map((h) => ({ name: h.name, startsOn: h.startsOn, endsOn: h.endsOn, halfDay: h.halfDay }));
    return { closures, workspaceId, workspaceName: workspace.name, workspaceSlug: workspace.slug, assetTypes, departments, priorities, teams: options, boards: routedBoards, ticketPrefix: ticketPrefixOf(workspace.ticketPrefix), template, publishedAt: live.schedule ? new Date(windowOpensAt(live.schedule)).toISOString() : (workspace.bookingFormPublishedAt ?? null), version: live.version };
  }

  /**
   * Writes a booking onto its board: the chosen team's receiving board when it
   * has one, otherwise Task Allocation with the requested team noted. Each asset
   * line lands on the item's Assets tab and nowhere else. The item is recorded as
   * the signed-in member when one booked it, else as the person on the form (the
   * pending member a public booking makes of them), else as the workspace owner;
   * the requester is in the columns and the description regardless.
   */
  /**
   * The workspace's department called `name`, as the list spells it. Refused
   * when it is not one of the active departments, and when there are none to
   * pick from: a booking always says whose work it is.
   */
  private async resolveDepartment(workspaceId: EntityId, name: string | null | undefined): Promise<string> {
    const departments = await this.activeDepartments(workspaceId);
    if (departments.length === 0) throw new BookingValidationError("No departments are set up yet. Add them in Settings → Departments.");
    const wanted = (name ?? "").trim().toLowerCase();
    const found = departments.find((d) => d.name.trim().toLowerCase() === wanted);
    if (!found) throw new BookingValidationError(wanted ? `“${name!.trim()}” is not one of the departments. Pick one from the list.` : "Pick your department from the list.");
    return found.name;
  }

  /** The departments a booking may name: the active ones, in the list's order. */
  private async activeDepartments(workspaceId: EntityId) {
    return (await this.departmentsOf(workspaceId)).filter((d) => d.status === undefined || d.status === "ACTIVE");
  }

  /**
   * A request checked the way every booking is: against the form it was filled
   * in on, with only the answers that form asks, by the form's own rules, the
   * department from the list, and the brief composed here. A new booking and a
   * task sent back and answered again both go through this.
   */
  async prepareRequest(workspaceId: EntityId, rawRequest: BookingRequest, stakeholder: string | null = null, bookedAt: Date = new Date()) {
    const request = bookingRequestSchema.parse(rawRequest) as BookingRequest;
    const { workspace, board: allocation, teams } = await this.systemEntities(workspaceId);
    // The form the visitor filled in: the live one, or the one live a moment
    // ago if the form changed while they were typing (formForSubmission).
    const template = (await bookingFormForSubmission(this.repos, workspace, request.formVersion)).template;
    const service = serviceById(template, request.serviceTypeId);
    if (request.serviceTypeId && !service) throw new BookingValidationError("That kind of work is no longer on the form. Start again and pick another.");

    // Routing is the service's, never the caller's. The stakeholder was not
    // asked which team should do this and cannot be allowed to answer it: the
    // team behind each service is set in the form editor, by somebody who knows.
    const team = service?.teamId ? (teams.find((t) => t.id === service.teamId && t.workspaceId === workspaceId && !t.archivedAt && !t.system) ?? null) : null;
    request.teamId = team?.id ?? null;

    // Only answers to questions this service asks travel, and only sub-services
    // it actually offers - everything else is a word the caller made up.
    // Follow-ups included: a question a choice opens is still a question this
    // service asks, and an answer to one has to be allowed through.
    const asked = new Set(flattenBlocks([...(template.basics.blocks ?? []), ...(service?.blocks ?? [])]).filter(isQuestionBlock).map((b) => b.id));
    request.answers = Object.fromEntries(Object.entries(request.answers).filter(([id]) => asked.has(id)));
    const offered = new Set((service?.subServices ?? []).map((o) => o.name));
    request.subServices = request.subServices.filter((name) => offered.has(name));

    // The form's own rules: what it marked required, answered in the shape it asked for.
    const problems = validateBookingAgainstTemplate(request, template);
    if (Object.keys(problems).length) throw new BookingValidationError(Object.values(problems).join(". "));

    // The department is one of the workspace's own, from Settings → Departments,
    // on every link: the dashboard reads it, and a word that is not on the list
    // is a department it cannot count. The portal's arrives already checked by
    // id; the form's arrives as a name and is checked here, then written in the
    // list's own spelling.
    const department = await this.resolveDepartment(workspaceId, stakeholder ?? request.department);
    request.department = department;

    // The brief is composed here, from the template and the answers, whatever
    // the caller sent as one. What the team reads is what the form asked for.
    // "Booked:" is when it was booked: a request sent again keeps its first time, as its Booking time column does.
    request.brief = composeBrief(request, template, { at: bookedAt });
    return { request, template, service, team, workspace, allocation, teams, department };
  }

  async book(workspaceId: EntityId, rawRequest: BookingRequest, memberId: EntityId | null = null, stakeholder: string | null = null): Promise<BookingReceipt> {
    const { request, template, service, team, allocation, teams, department, workspace } = await this.prepareRequest(workspaceId, rawRequest, stakeholder);

    // Where it goes: the service's own rules when it has them switched on, else
    // the team's nominated board. A board a rule names that has gone (archived,
    // deleted, moved) falls back to the team's board, then the queue.
    const route = service ? routeBooking(service, request.subServices) : ({ kind: "team" } as const);
    const usable = (b: Board | null): b is Board => !!b && b.workspaceId === workspaceId && b.archivedAt === null && !b.system;
    let receiving: Board | null = null;
    if (route.kind === "board") receiving = await this.repos.boards.getById(route.boardId);
    if (!usable(receiving) && route.kind !== "allocation" && team?.bookingBoardId) receiving = await this.repos.boards.getById(team.bookingBoardId);
    const direct = usable(receiving);
    const board = direct ? receiving! : allocation;
    // The team whose board it landed on, which a rule may make another than the service's.
    const landedTeam = direct ? (teams.find((t) => t.id === board.teamId) ?? null) : null;

    const [columns, groups, members] = await Promise.all([this.repos.boards.listColumns(board.id), this.repos.boards.listGroups(board.id), this.repos.workspaces.listMembers(workspaceId)]);
    // Who adds a requester the workspace does not have yet: the signed-in member, else the owner.
    const inviterId = this.actorFor(members, board, memberId);
    // Task Allocation's intake group wherever it sits; a team's board, the group
    // its rule names while that group is still on the board, else its first group.
    const chosenGroupId = direct && route.kind === "board" && route.boardId === board.id ? (route.groupId ?? null) : null;
    const group = board.system === "TASK_ALLOCATION" ? intakeGroupOf(groups) : await this.landingGroup(board, groups, chosenGroupId);
    if (!group) throw new BookingValidationError(`${board.name} has no group to receive bookings.`);

    // A retry of a booking that already landed (the answer was lost on the way
    // back) is answered with that booking's receipt, not booked a second time.
    const landed = await this.alreadyBooked(workspaceId, request.itemId, teams);
    if (landed) return { ...landed, assetCount: request.assets.length };

    // Who asked, as a person. A member signed in and booking as themselves is
    // themselves; booking for someone else, or with no account, the email on the
    // form says who, found or added. A booking is never refused over this: if
    // the person cannot be recorded, their name still travels in the description.
    const signedIn = memberId && members.some((m) => m.userId === memberId && m.status === "ACTIVE") ? memberId : null;
    const formEmail = request.requesterEmail.trim().toLowerCase();
    const ownEmail = signedIn && formEmail ? ((await this.repos.users.getById(signedIn))?.email.trim().toLowerCase() ?? null) : null;
    let requesterId: EntityId | null = signedIn && (!formEmail || formEmail === ownEmail) ? signedIn : null;
    if (!requesterId && formEmail) {
      try {
        requesterId = await this.requesters.ensure(workspaceId, { name: request.requesterName, email: request.requesterEmail }, inviterId);
      } catch (error) {
        console.error("Could not record the requester as a person", error);
      }
    }
    // Who the booking is recorded as: the member signed in, else the person who
    // booked it (found or just added), and only when there is nobody to name,
    // the owner. The task, its first activity and the admins' alert then say who
    // actually booked it rather than the owner.
    const actorId = signedIn ?? requesterId ?? inviterId;

    const placement = mapBookingToColumns(request, columns, { team, template, stakeholder: department, requesterId, teamOwnsBoard: direct && !!team && board.teamId === team.id });
    const description = describeBooking(request, placement);
    // The form names the id the item will have so a submission that is retried
    // cannot book the same thing twice. Honoured only if it is still free: an id
    // already in use would fail the insert.
    const proposed = request.itemId && !(await this.repos.items.getById(request.itemId)) ? request.itemId : undefined;
    const itemId = proposed ?? newId();
    // The ticket is taken before the write and belongs to this booking whatever
    // happens next. It cannot be worked out in the browser the way the old
    // booking code was — a number in a series is the workspace's to give — so
    // the form promises one and the receipt is where the stakeholder first sees it.
    const ticket = await this.tickets.issue(workspaceId);
    const item = await this.items.createItem(
      {
        id: itemId,
        boardId: board.id,
        groupId: group.id,
        name: request.title,
        description: description || null,
        ticket,
        values: placement.values.map((v) => ({ columnId: v.columnId, value: v.value })),
        // So the task's journey can open on "Booked by Priya for Marketing".
        activity: { via: stakeholder ? "portal" : "booking", requesterName: request.requesterName || undefined, department: request.department?.trim() || undefined },
      },
      actorId,
    );
    // The asset lines land on the item's Assets tab, where type, quantity, person
    // in charge and due date live — and nowhere else. They used to be written a
    // second time as subitems, which made every booking arrive as a task with a
    // fold-out of rows saying the same thing the Assets tab already said, and
    // doubled what a board counted. A deliverable is not a task.
    // Each row's own type first; failing that, the one type the whole request named.
    const assetType = request.assetTypes.length === 1 ? request.assetTypes[0]! : null;
    try {
      await this.assets.addMany(
        request.assets.map((asset) => ({ itemId: item.id, boardId: board.id, name: asset.name, assetType: asset.assetType?.trim() || assetType, quantity: asset.quantity, dueDate: request.dueDate, notes: asset.spec?.trim() || null })),
        actorId,
      );
    } catch (error) {
      // A booking without its deliverables is half a booking: taken away again,
      // so the stakeholder's retry makes one whole task rather than a second half.
      await this.repos.items.deleteMany([item.id]).catch(() => undefined);
      throw error;
    }

    // The brief on the task itself, so a Brief column on whichever board it ends up on can show it.
    if (request.brief.trim()) await this.repos.items.setBookingBrief(item.id, request.brief);
    // The booking as sent, so it can open filled in if the team sends it back.
    // The task is booked either way: without this, the requester retypes it.
    await this.repos.bookingRequests.put({ itemId: item.id, workspaceId, request: { ...request, itemId: item.id } }).catch((error: unknown) => console.error("Could not keep the booking's answers", error));
    // A form that gives task links shares the task by its receipt link: on, for
    // anyone. From here the task's Share settings decide (0165). The booking is
    // in either way; a share that cannot be made means no link on the receipt.
    const shareLink = template.review.shareTaskLink === true && !!this.taskLinks && (await this.taskLinks.shareForBooking(item.id, actorId).then(() => true, (error: unknown) => (console.error("Could not share the booked task", error), false)));
    // What happened to it, for the admins: which rule (or none) sent it where, or that it waits on Task Allocation.
    const routing = service?.routing?.enabled ? service.routing : null;
    const rule = routing ? (routing.rules.find((r) => ruleMatches(r, request.subServices)) ?? null) : null;
    const wanted = new Set((rule?.workTypes ?? []).map((w) => w.trim().toLowerCase()));
    const named = route.kind === "board" ? route.boardId : null;
    const alert = bookingAlert({
      requesterName: request.requesterName,
      itemName: item.name,
      serviceName: service?.name?.trim() || null,
      boardName: board.name,
      teamName: landedTeam?.name ?? null,
      groupName: direct ? group.name : null,
      toQueue: !direct,
      routing: rule ? "rule" : routing ? "otherwise" : "off",
      matched: request.subServices.filter((w) => wanted.has(w.trim().toLowerCase())),
      picked: request.subServices,
      fellBack: (named !== null && board.id !== named) || (route.kind === "team" && !direct && !!team?.bookingBoardId),
      dueDate: request.dueDate,
    });
    await this.notifyAdmins(members, board, item, alert, actorId);
    // A figure for the form editor. The booking has landed either way, so a
    // counter that cannot be bumped is not a reason to tell the stakeholder no.
    await this.repos.workspaces.countFormBooking(workspaceId).catch(() => undefined);
    return {
      itemId: item.id,
      itemName: item.name,
      boardId: board.id,
      boardName: board.name,
      boardSlug: board.slug,
      teamName: direct ? (landedTeam?.name ?? team?.name ?? board.name) : null,
      ticket: item.ticket ?? ticket,
      submittedAt: item.createdAt,
      assetCount: request.assets.length,
      taskLink: shareLink ? await this.taskLinks!.linkFor(item.id, workspace.slug).catch(() => null) : null,
    };
  }

  /**
   * The receipt of a booking made under this id in the last hour, if there is
   * one in this workspace: the same submission sent again.
   */
  private async alreadyBooked(workspaceId: EntityId, itemId: EntityId | null | undefined, teams: ReadonlyArray<{ id: EntityId; name: string }>): Promise<Omit<BookingReceipt, "assetCount"> | null> {
    if (!itemId) return null;
    const item = await this.repos.items.getById(itemId);
    if (!item?.bookedVia || Date.now() - Date.parse(item.createdAt) > 60 * 60 * 1000) return null;
    const board = await this.repos.boards.getById(item.boardId);
    if (!board || board.workspaceId !== workspaceId) return null;
    return {
      itemId: item.id,
      itemName: item.name,
      boardId: board.id,
      boardName: board.name,
      boardSlug: board.slug,
      teamName: board.system ? null : (teams.find((t) => t.id === board.teamId)?.name ?? board.name),
      ticket: item.ticket ?? "",
      submittedAt: item.createdAt,
    };
  }

  // ---- shaping the form ----------------------------------------------------

  /**
   * The form an administrator is working on, which is the live one until they
   * have started. Inside the app only: a draft is nobody else's business.
   */
  async getDraft(workspaceId: EntityId): Promise<BookingFormTemplate> {
    const workspace = await this.repos.workspaces.getById(workspaceId);
    if (!workspace) throw new NotFoundError("Workspace", workspaceId);
    return resolveBookingDraft(workspace);
  }

  /**
   * Keeps the editor's work without putting it in front of anybody.
   *
   * Building a four-step form takes longer than a sitting, and for the whole of
   * that time stakeholders are still booking through the form that was live
   * when it started. So editing writes here and only here; `publishForm` is the
   * one act that changes what anybody is served.
   */
  async saveDraft(workspaceId: EntityId, input: BookingFormTemplate): Promise<BookingFormTemplate> {
    const template = normaliseBookingTemplate(input);
    await this.repos.workspaces.update(workspaceId, { bookingFormDraft: template });
    return template;
  }

  /** Throws the work in progress away; the editor goes back to whatever is live. */
  async discardDraft(workspaceId: EntityId): Promise<BookingFormTemplate> {
    await this.repos.workspaces.update(workspaceId, { bookingFormDraft: null });
    const workspace = await this.repos.workspaces.getById(workspaceId);
    return resolveBookingTemplate(workspace);
  }

  /**
   * Puts a form live, for everyone from now on - the public link and the
   * stakeholder portal included. The draft is cleared with it: what was being
   * worked towards has arrived, and leaving it behind would have the editor
   * open for ever after on a "draft" identical to the live form. Unless
   * `keepDraft`: a saved template published straight from the list is not what
   * the draft was working towards, so the draft stays where it was.
   * `publishedBy` is who did it, shown beside when.
   */
  async publishForm(workspaceId: EntityId, input: BookingFormTemplate, name?: string | null, options: { keepDraft?: boolean; publishedBy?: EntityId | null } = {}): Promise<BookingFormTemplate> {
    const template = normaliseBookingTemplate(input);
    // A form published exactly as the built-in one is stored as nothing at all,
    // so the workspace goes on following the built-in form as the app improves
    // it rather than pinning today's copy of it.
    const stored = isDefaultBookingTemplate(template) ? null : template;
    const publishedAt = new Date().toISOString();
    const named = name?.trim().slice(0, 120) || null;
    await this.repos.workspaces.update(workspaceId, {
      bookingForm: stored,
      ...(options.keepDraft ? {} : { bookingFormDraft: null }),
      bookingFormName: named,
      bookingFormPublishedAt: publishedAt,
      bookingFormPublishedBy: options.publishedBy ?? null,
      bookingFormBookings: 0,
    });
    await this.recordPublication({ workspaceId, name: named, template: stored, publishedAt, publishedBy: options.publishedBy ?? null });
    return template;
  }

  /**
   * A saved form, live now as the default form, under its own name. The draft
   * stays where it was: it was not what the draft was working towards.
   */
  async publishSavedForm(workspaceId: EntityId, templateId: EntityId, publishedBy: EntityId | null): Promise<BookingFormTemplate> {
    const saved = (await this.listTemplates(workspaceId)).find((t) => t.id === templateId);
    if (!saved) throw new NotFoundError("Saved form", templateId);
    return this.publishForm(workspaceId, saved.template, saved.name, { keepDraft: true, publishedBy });
  }

  /** The workspace's scheduled forms, soonest first, each read as a current form. */
  async listSchedules(workspaceId: EntityId): Promise<BookingFormSchedule[]> {
    return (await this.repos.bookingSchedules.listByWorkspace(workspaceId)).map((row) => ({ ...row, template: readBookingTemplate(row.template) ?? defaultBookingFormTemplate() }));
  }

  /**
   * Puts a saved form live for a window of days (Vietnam days, both included),
   * after which the default form comes back by itself. The window keeps a copy
   * of the form as it is now. Windows never overlap.
   */
  async scheduleSavedForm(workspaceId: EntityId, input: { templateId: EntityId; startsOn: string; endsOn: string }, actorId: EntityId | null): Promise<BookingFormSchedule> {
    const saved = (await this.listTemplates(workspaceId)).find((t) => t.id === input.templateId);
    if (!saved) throw new NotFoundError("Saved form", input.templateId);
    await this.checkWindow(workspaceId, input.startsOn, input.endsOn, null);
    return this.repos.bookingSchedules.create({ workspaceId, templateId: saved.id, name: saved.name, template: normaliseBookingTemplate(saved.template), startsOn: input.startsOn, endsOn: input.endsOn, createdBy: actorId });
  }

  /** New days for a window, or its copy taken again from the saved form it came from. */
  async updateSchedule(workspaceId: EntityId, scheduleId: EntityId, input: { startsOn?: string; endsOn?: string; refreshCopy?: boolean }): Promise<BookingFormSchedule> {
    const current = (await this.repos.bookingSchedules.listByWorkspace(workspaceId)).find((s) => s.id === scheduleId);
    if (!current) throw new NotFoundError("Scheduled form", scheduleId);
    const startsOn = input.startsOn ?? current.startsOn;
    const endsOn = input.endsOn ?? current.endsOn;
    if (input.startsOn !== undefined || input.endsOn !== undefined) await this.checkWindow(workspaceId, startsOn, endsOn, scheduleId);
    let copy: { name: string; template: BookingFormTemplate } | null = null;
    if (input.refreshCopy) {
      const saved = current.templateId ? (await this.listTemplates(workspaceId)).find((t) => t.id === current.templateId) : undefined;
      if (!saved) throw new RefusedError("The saved form this came from has been deleted, so there is nothing newer to copy.");
      copy = { name: saved.name, template: normaliseBookingTemplate(saved.template) };
    }
    return this.repos.bookingSchedules.update(scheduleId, { startsOn, endsOn, ...(copy ?? {}) });
  }

  /** Takes a window off the schedule. A live one ends now: the default form is back. */
  async deleteSchedule(scheduleId: EntityId): Promise<void> {
    await this.repos.bookingSchedules.delete(scheduleId);
  }

  private async checkWindow(workspaceId: EntityId, startsOn: string, endsOn: string, exceptId: EntityId | null): Promise<void> {
    const problem = scheduleDatesProblem(startsOn, endsOn, scheduleToday());
    if (problem) throw new RefusedError(problem);
    const clash = overlappingSchedule(await this.repos.bookingSchedules.listByWorkspace(workspaceId), startsOn, endsOn, exceptId);
    if (clash) throw new RefusedError(`Those days overlap “${clash.name}” (${clash.startsOn} to ${clash.endsOn}). Pick other days or change that one first.`);
  }

  /** Back to the built-in form, live and in the editor. */
  async resetForm(workspaceId: EntityId, publishedBy: EntityId | null = null): Promise<BookingFormTemplate> {
    const publishedAt = new Date().toISOString();
    await this.repos.workspaces.update(workspaceId, { bookingForm: null, bookingFormDraft: null, bookingFormName: null, bookingFormPublishedAt: publishedAt, bookingFormPublishedBy: publishedBy, bookingFormBookings: 0 });
    await this.recordPublication({ workspaceId, name: null, template: null, publishedAt, publishedBy });
    return defaultBookingFormTemplate();
  }

  /**
   * The publish, in the history of past forms. The form is live already, so
   * a history that cannot be written (the table not there yet, a dropped
   * connection) is noted and let go rather than reported as a failed publish.
   */
  private async recordPublication(input: BookingFormPublicationInput): Promise<void> {
    try {
      await this.repos.bookingPublications.create(input);
    } catch (error) {
      console.warn("The publish was not added to the past forms", error);
    }
  }

  /** The forms this workspace has published, newest first, each read as a current one (null: the built-in form). */
  async listPublications(workspaceId: EntityId, limit = 30): Promise<BookingFormPublication[]> {
    const rows = await this.repos.bookingPublications.listByWorkspace(workspaceId, limit);
    return rows.map((row) => ({ ...row, template: row.template ? (readBookingTemplate(row.template) ?? null) : null }));
  }

  /**
   * Removes past forms. The live form's own entry always stays: it is the one
   * the workspace published last, and Re-publish elsewhere relies on it.
   * Returns how many went.
   */
  async deletePublications(workspaceId: EntityId, ids: EntityId[]): Promise<number> {
    const all = await this.repos.bookingPublications.listByWorkspace(workspaceId, 1000);
    const live = await this.livePublicationId(workspaceId, all);
    const wanted = new Set(ids);
    const doomed = all.filter((row) => wanted.has(row.id) && row.id !== live).map((row) => row.id);
    await this.repos.bookingPublications.deleteMany(workspaceId, doomed);
    return doomed.length;
  }

  /** Every past form but the live one. Returns how many went. */
  async cleanUpPublications(workspaceId: EntityId): Promise<number> {
    const all = await this.repos.bookingPublications.listByWorkspace(workspaceId, 1000);
    // When the live entry cannot be told apart, the newest stays: deleting too little is the safe mistake.
    const keep = (await this.livePublicationId(workspaceId, all)) ?? all[0]?.id ?? null;
    const doomed = all.filter((row) => row.id !== keep).map((row) => row.id);
    await this.repos.bookingPublications.deleteMany(workspaceId, doomed);
    return doomed.length;
  }

  /** The entry for the form live now: the newest, when it was published when the workspace says it was. */
  private async livePublicationId(workspaceId: EntityId, rows: readonly BookingFormPublication[]): Promise<EntityId | null> {
    const workspace = await this.repos.workspaces.getById(workspaceId);
    const newest = rows[0];
    if (!newest || !workspace?.bookingFormPublishedAt) return null;
    return Date.parse(newest.publishedAt) === Date.parse(workspace.bookingFormPublishedAt) ? newest.id : null;
  }

  /**
   * A past form, live again, under its own name. It becomes the newest entry
   * in the history. A draft somebody is part-way through stays; a draft that
   * was only the old live form goes, so the editor opens on the form now live.
   */
  async republish(workspaceId: EntityId, publicationId: EntityId, publishedBy: EntityId | null): Promise<BookingFormTemplate> {
    const row = await this.repos.bookingPublications.getById(publicationId);
    if (!row || row.workspaceId !== workspaceId) throw new NotFoundError("Published form", publicationId);
    const workspace = await this.repos.workspaces.getById(workspaceId);
    const live = resolveBookingTemplate(workspace ?? ({} as never));
    const draft = workspace?.bookingFormDraft ? readBookingTemplate(workspace.bookingFormDraft) : null;
    const keepDraft = !!draft && JSON.stringify(normaliseBookingTemplate(draft)) !== JSON.stringify(normaliseBookingTemplate(live));
    const template = row.template ? (readBookingTemplate(row.template) ?? defaultBookingFormTemplate()) : defaultBookingFormTemplate();
    return this.publishForm(workspaceId, template, row.name, { keepDraft, publishedBy });
  }

  /**
   * The workspace's saved forms, each read as a current one.
   *
   * A template saved by an earlier version is stored in the shape that version
   * wrote, and every reader here — the editor, the list, the counts — expects
   * the current one. Migrating on the way out means one place knows about the
   * old shape; the row itself is left as it is until somebody saves over it.
   */
  async listTemplates(workspaceId: EntityId): Promise<BookingTemplate[]> {
    const rows = await this.repos.bookingTemplates.listByWorkspace(workspaceId);
    return rows.map((row) => ({ ...row, template: readBookingTemplate(row.template) ?? defaultBookingFormTemplate() }));
  }

  /**
   * Saves a form under a name, for the workspace rather than for whoever saved
   * it: one administrator writing a summer form and another loading it back in
   * November is the whole point of these. The same name (whatever its case)
   * replaces the earlier one.
   */
  async saveTemplate(workspaceId: EntityId, input: { name: string; description?: string | null; template: BookingFormTemplate }, actorId: EntityId): Promise<BookingTemplate> {
    const name = input.name.trim();
    if (!name) throw new Error("Give the saved form a name.");
    if (name.length > MAX_BOOKING_TEMPLATE_NAME) throw new Error("Keep the name under " + MAX_BOOKING_TEMPLATE_NAME + " characters.");
    const description = input.description?.trim().slice(0, MAX_BOOKING_TEMPLATE_DESCRIPTION) || null;
    const template = normaliseBookingTemplate(input.template);
    const existing = (await this.repos.bookingTemplates.listByWorkspace(workspaceId)).find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (existing) return this.repos.bookingTemplates.update(existing.id, { name, description, template });
    return this.repos.bookingTemplates.create({ workspaceId, name, description, template, createdBy: actorId });
  }

  async deleteTemplate(id: EntityId): Promise<void> {
    await this.repos.bookingTemplates.delete(id);
  }

  // ---- saved blocks -----------------------------------------------------------

  /** The workspace's saved blocks, each checked against the current shape; one that no longer reads is left out. */
  async listSavedBlocks(workspaceId: EntityId): Promise<BookingSavedBlock[]> {
    const rows = await this.repos.bookingSavedBlocks.listByWorkspace(workspaceId);
    return rows.flatMap((row) => {
      try {
        return [{ ...row, block: readBookingBlock(row.block) }];
      } catch {
        return [];
      }
    });
  }

  /**
   * Keeps one block under a name, for the workspace. The same name (whatever
   * its case) replaces the earlier one, as a template does.
   */
  async saveBlock(workspaceId: EntityId, input: { name: string; block: BookingBlock }, actorId: EntityId): Promise<BookingSavedBlock> {
    const name = input.name.trim();
    if (!name) throw new Error("Give the block a name.");
    if (name.length > MAX_BOOKING_SAVED_BLOCK_NAME) throw new Error("Keep the block name under " + MAX_BOOKING_SAVED_BLOCK_NAME + " characters.");
    const block = readBookingBlock(input.block);
    const existing = (await this.repos.bookingSavedBlocks.listByWorkspace(workspaceId)).find((b) => b.name.toLowerCase() === name.toLowerCase());
    if (existing) return this.repos.bookingSavedBlocks.update(existing.id, { name, block });
    return this.repos.bookingSavedBlocks.create({ workspaceId, name, block, createdBy: actorId });
  }

  /**
   * Changes a saved block where it is: its name and its block. Its own name in
   * another case is fine; another saved block's name is not (that would be two
   * under one name, and saving by name could not tell them apart).
   */
  async updateSavedBlock(workspaceId: EntityId, id: EntityId, input: { name: string; block: BookingBlock }): Promise<BookingSavedBlock> {
    const name = input.name.trim();
    if (!name) throw new Error("Give the block a name.");
    if (name.length > MAX_BOOKING_SAVED_BLOCK_NAME) throw new Error("Keep the block name under " + MAX_BOOKING_SAVED_BLOCK_NAME + " characters.");
    const block = readBookingBlock(input.block);
    const all = await this.repos.bookingSavedBlocks.listByWorkspace(workspaceId);
    if (!all.some((b) => b.id === id)) throw new Error("That saved block is no longer there.");
    const clash = all.find((b) => b.id !== id && b.name.toLowerCase() === name.toLowerCase());
    if (clash) throw new Error(`A saved block is already called “${clash.name}”.`);
    return this.repos.bookingSavedBlocks.update(id, { name, block });
  }

  /** A second saved block like this one, named "<name> (copy)" (or the next free "(copy N)"), with ids of its own. */
  async duplicateSavedBlock(workspaceId: EntityId, id: EntityId, actorId: EntityId): Promise<BookingSavedBlock> {
    const all = await this.repos.bookingSavedBlocks.listByWorkspace(workspaceId);
    const source = all.find((b) => b.id === id);
    if (!source) throw new Error("That saved block is no longer there.");
    const taken = new Set(all.map((b) => b.name.toLowerCase()));
    const named = (n: number) => {
      const suffix = n === 1 ? " (copy)" : ` (copy ${n})`;
      return source.name.slice(0, MAX_BOOKING_SAVED_BLOCK_NAME - suffix.length).trimEnd() + suffix;
    };
    let n = 1;
    while (taken.has(named(n).toLowerCase())) n += 1;
    // A saved block goes by its question, so the copy's question says it is a copy.
    const block = copyBlockWithNewIds(readBookingBlock(source.block));
    const suffix = n === 1 ? " (copy)" : ` (copy ${n})`;
    if (isQuestionBlock(block)) block.label = `${block.label}${suffix}`;
    else if (block.kind === "text") block.text = `${block.text}${suffix}`;
    return this.repos.bookingSavedBlocks.create({ workspaceId, name: named(n), block, createdBy: actorId });
  }

  async deleteSavedBlock(id: EntityId): Promise<void> {
    await this.repos.bookingSavedBlocks.delete(id);
  }

  // ---- stashed services -------------------------------------------------------

  /** The workspace's stashed services, each checked against the current shape; one that no longer reads is left out. */
  async listSavedServices(workspaceId: EntityId): Promise<BookingSavedService[]> {
    const rows = await this.repos.bookingSavedServices.listByWorkspace(workspaceId);
    return rows.flatMap((row) => {
      try {
        return [{ ...row, service: readBookingService(row.service) }];
      } catch {
        return [];
      }
    });
  }

  /**
   * Keeps a copy of a service for the workspace, under the service's name. A
   * stashed service of the same name (whatever its case) is replaced, as a
   * saved block is. `replaced` says whether one was.
   */
  async stashService(workspaceId: EntityId, input: BookingServiceType, actorId: EntityId): Promise<{ saved: BookingSavedService; replaced: boolean }> {
    const service = readBookingService(input);
    const name = service.name.trim();
    const existing = (await this.repos.bookingSavedServices.listByWorkspace(workspaceId)).find((s) => s.name.trim().toLowerCase() === name.toLowerCase());
    if (existing) return { saved: await this.repos.bookingSavedServices.update(existing.id, { name, service }), replaced: true };
    return { saved: await this.repos.bookingSavedServices.create({ workspaceId, name, service, createdBy: actorId }), replaced: false };
  }

  async deleteSavedService(id: EntityId): Promise<void> {
    await this.repos.bookingSavedServices.delete(id);
  }

  // ---- allocation ----------------------------------------------------------

  /**
   * A manager places a request from Task Allocation onto a team's board.
   *
   * The request *moves*. It is not copied and the two are not linked: the task
   * the stakeholder booked and the task the team works on are one row, so there
   * is one status, one due date and one set of deliverables, and nothing has to
   * be kept in step. Task Allocation is a queue, and an allocated request has
   * left it.
   *
   * The item keeps its id, so everything pointing at it still resolves - its
   * provenance above all, which is what puts the request in its department's
   * portal. That is why this is a move and not a create-and-delete: deleting
   * the origin would cascade the portal row away and the request would vanish
   * from the portal it was booked through.
   *
   * Column values are translated across, because the two boards describe
   * themselves differently: the mapping is the one a link uses, so a status or
   * a date lands in the column that means the same thing on the team's board,
   * and a value with nowhere to go is dropped rather than stranded.
   */
  async allocate(itemId: EntityId, targetBoardId: EntityId, actorId: EntityId): Promise<{ item: Item; board: Board }> {
    if (this.transport?.allocate) return this.transport.allocate({ itemId, boardId: targetBoardId });
    const item = await this.repos.items.getById(itemId);
    if (!item) throw new NotFoundError("Item", itemId);
    const [source, target] = await Promise.all([this.repos.boards.getById(item.boardId), this.repos.boards.getById(targetBoardId)]);
    if (!source || !target) throw new NotFoundError("Board", targetBoardId);
    if (source.system !== "TASK_ALLOCATION") throw new RefusedError("Only requests on the Task Allocation board can be allocated.");
    if (item.parentItemId) throw new RefusedError("A subitem goes with its task. Allocate the task instead.");
    if (item.archivedAt) throw new RefusedError("Restore the request before allocating it.");
    if (target.system || target.archivedAt || target.workspaceId !== source.workspaceId) throw new RefusedError("Pick an active team board in this workspace.");

    const [groups, sourceColumns, targetColumns, sourceValues, targetItems] = await Promise.all([
      this.repos.boards.listGroups(target.id).then((gs) => gs.slice().sort((a, b) => a.position - b.position)),
      this.repos.boards.listColumns(source.id),
      this.repos.boards.listColumns(target.id),
      this.repos.items.listValuesByItem(item.id),
      this.repos.items.listByBoard(target.id),
    ]);
    // Always the board's landing group (its first group when none is chosen): allocating picks a board, not a group.
    const group = landingGroupOf(target, groups);
    if (!group) throw new RefusedError(`${target.name} has no group to receive the task.`);

    // Worked out before the move, while the values still have their columns.
    // Anything the team's board has no column for is left behind.
    const carried: Array<{ itemId: EntityId; columnId: EntityId; value: ColumnValue }> = [];
    let briefCarried = false;
    const briefColumn = sourceColumns.find((c) => c.type === "BRIEF") ?? sourceColumns.find((c) => c.type === "RICH_TEXT") ?? null;
    for (const { source: sc, target: tc } of mapColumns(sourceColumns, targetColumns).mapped) {
      const value = sourceValues.find((v) => v.columnId === sc.id)?.value;
      if (!value || isEmptyValue(value)) continue;
      const translated = translateValue(value, sc, tc);
      if (translated.kind !== "value") continue;
      carried.push({ itemId: item.id, columnId: tc.id, value: translated.value });
      if (sc.id === briefColumn?.id) briefCarried = true;
    }

    // The brief is a column, and a column does not travel to a board that has
    // no column to receive it. It is also the one thing on the task the
    // requester actually wrote, so rather than leave it behind on a board
    // nobody will look at again, it goes back into the description on the way
    // out — flattened, because a description has no formatting to show. A team
    // board with a Brief column of its own never reaches this: the value is
    // carried across as a value, with its formatting on it.
    const briefValue = briefColumn ? sourceValues.find((v) => v.columnId === briefColumn.id)?.value : undefined;
    const brief = briefValue && "text" in briefValue ? richTextToPlain(briefValue.text ?? "").trim() : "";
    // Claimed first, and only while it is still on Task Allocation: of two
    // people allocating it at once, one moves it and the other is told so,
    // before anything of theirs is written.
    const position = targetItems.filter((i) => i.groupId === group.id && i.parentItemId === null).length;
    await this.repos.items.moveToBoard(item.id, { boardId: target.id, groupId: group.id, position, onlyFromBoardId: source.id });
    if (brief && !briefCarried && !(item.description ?? "").includes(brief)) {
      const description = item.description?.trim() ? `${brief}\n\n${item.description.trim()}` : brief;
      await this.repos.items.update(item.id, { description });
    }
    // When it reached the team (allocating again after a re-allocation sets it again).
    const moved = await this.repos.items.update(item.id, { allocatedAt: new Date().toISOString() });
    if (carried.length) await this.repos.items.setValues(carried);
    // The recap column counts an item's deliverables per board, and they have
    // just changed board, so the figure is worked out again where they landed.
    await this.assets.recompute(item.id, target.id);
    await this.repos.activities.create({
      workspaceId: source.workspaceId,
      boardId: target.id,
      itemId: item.id,
      actorId,
      eventType: "ITEM_MOVED",
      metadata: { itemName: item.name, boardName: target.name, from: source.name, to: target.name },
    });
    return { item: moved, board: target };
  }

  // ---- helpers -------------------------------------------------------------

  private async requireWorkspace(slug: string, key: string | null) {
    const workspace = await this.repos.workspaces.getBySlug(slug);
    if (!workspace) throw new BookingAccessError("This booking link does not point at a workspace.");
    // In local mode the browser is the whole system, so a signed-in person may
    // book without the key; a public visitor must carry the right one.
    if (key !== null && workspace.bookingKey && key !== workspace.bookingKey) throw new BookingAccessError("This booking link is no longer valid. Ask the team for the current one.");
    return workspace;
  }

  /**
   * The group a booking lands in on a team's board: the one its rule picked, or
   * with none picked the board's landing group (else its top group). A picked group that has since been
   * deleted (or a board with no groups at all) falls back to one called
   * "Allocated", made at the top of the board the first time it is needed and
   * used again after that.
   */
  private async landingGroup(board: Board, groups: readonly BoardGroup[], chosenGroupId: EntityId | null): Promise<BoardGroup> {
    const ordered = groups.slice().sort((a, b) => a.position - b.position);
    if (chosenGroupId) {
      const chosen = groups.find((g) => g.id === chosenGroupId);
      if (chosen) return chosen;
    } else {
      const landing = landingGroupOf(board, ordered);
      if (landing) return landing;
    }
    const isAllocated = (g: BoardGroup) => g.name.trim().toLowerCase() === ALLOCATED_GROUP_NAME.toLowerCase();
    const existing = groups.find(isAllocated);
    if (existing) return existing;
    const top = ordered[0] ? ordered[0].position - 1 : 0;
    const made = await this.repos.boards.createGroup({ boardId: board.id, name: ALLOCATED_GROUP_NAME, color: "green", position: top, collapsed: false });
    // Two bookings at once may each have made one: the first made is kept, and
    // the other, still empty, is taken away again.
    const all = (await this.repos.boards.listGroups(board.id)).filter(isAllocated).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    const first = all[0] ?? made;
    if (first.id !== made.id) await this.repos.boards.deleteGroup(made.id).catch(() => undefined);
    return first;
  }

  /** Who a booking is recorded as: the member who booked it if they belong here, else the workspace owner, else the board's owner. */
  private actorFor(members: readonly WorkspaceMember[], board: Board, memberId: EntityId | null): EntityId {
    if (memberId && members.some((m) => m.userId === memberId && m.status === "ACTIVE")) return memberId;
    const owner = members.find((m) => m.role === "OWNER" && m.status === "ACTIVE") ?? members.find((m) => m.role === "OWNER");
    return owner?.userId ?? board.ownerId;
  }

  private async notifyAdmins(members: readonly WorkspaceMember[], board: Board, item: Item, alert: { title: string; body: string }, actorId: EntityId): Promise<void> {
    const admins = members.filter((m) => m.status === "ACTIVE" && (m.role === "OWNER" || m.role === "ADMIN"));
    const inputs: NotificationInput[] = admins.map((m) => ({
      userId: m.userId,
      type: "TASK_BOOKED",
      title: alert.title,
      body: alert.body,
      entityType: "ITEM",
      entityId: item.id,
      boardId: board.id,
      actorId,
    }));
    if (inputs.length) await this.notifications.deliver(inputs);
  }
}

/** What the admins' alert for a booking is worked out from. */
export interface BookingAlertFacts {
  requesterName: string;
  itemName: string;
  serviceName: string | null;
  /** The board it landed on (Task Allocation when `toQueue`). */
  boardName: string;
  /** The team whose board it landed on, when not the queue. */
  teamName: string | null;
  groupName: string | null;
  toQueue: boolean;
  /** Auto-allocation off, a rule matched, or on with no rule matching. */
  routing: "off" | "rule" | "otherwise";
  /** The work types picked that the rule names. */
  matched: readonly string[];
  picked: readonly string[];
  /** The board the rule or service named is gone, so it went to the team's board or the queue. */
  fellBack: boolean;
  dueDate: string | null;
}

const listed = (names: readonly string[]) => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/**
 * The admins' alert for a booking, saying exactly what happened: which rule sent
 * it to which board and group, that no rule matched, that the board named was
 * gone, or that it waits on Task Allocation to be allocated.
 */
export function bookingAlert(f: BookingAlertFacts): { title: string; body: string } {
  const who = f.requesterName.trim() || "Someone";
  const place = f.teamName && !f.boardName.toLowerCase().includes(f.teamName.toLowerCase()) ? `${f.boardName} (${f.teamName})` : f.boardName;
  const into = f.groupName ? `${f.groupName} on ${f.boardName}` : f.boardName;
  const service = f.serviceName ?? "this service";
  const title = f.toQueue ? `${who} booked “${f.itemName}”: waiting on Task Allocation` : f.routing === "rule" && !f.fellBack ? `${who} booked “${f.itemName}”: auto-allocated to ${place}` : `${who} booked “${f.itemName}”: sent to ${place}`;
  const landing = f.toQueue ? "it's waiting on Task Allocation for you to allocate" : `it went to ${into}`;
  let body: string;
  if (f.routing === "rule") {
    const by = `${service}'s rule for ${listed(f.matched)}`;
    body = f.fellBack ? `${by} names a board that's no longer there, so ${landing}.` : `Auto-allocated by ${by}: it's in ${into}, nothing to allocate.`;
  } else if (f.routing === "otherwise") {
    const what = f.picked.length ? listed(f.picked) : "no work types";
    body = `No ${service} rule matched ${what}, so ${landing}.`;
  } else if (f.fellBack) {
    body = `The board ${service} sends bookings to is no longer there, so ${landing}.`;
  } else {
    body = f.toQueue ? "Open it on Task Allocation to allocate it." : `${service} sends its bookings straight to ${f.boardName}: it's in ${into}.`;
  }
  if (f.dueDate) body += ` Due ${formatAnswerDate(f.dueDate)}.`;
  return { title, body: body.charAt(0).toUpperCase() + body.slice(1) };
}

/** Columns the Task Allocation board is created with. Kept here so the form and the board agree. */
export function taskAllocationColumns(_teamNames: readonly string[] = []): Array<Pick<BoardColumn, "name" | "type"> & { settings?: BoardColumn["settings"] }> {
  return [
    // Who asked, as a person: the member who booked, or the pending member a public booking made of them.
    { name: "Requester", type: "REQUESTER" },
    { name: "Email", type: "TEXT" },
    // Who the work is for: one of Settings → Departments, checked on every
    // booking, so it can be trusted and filtered on.
    { name: "Department", type: "STAKEHOLDER" },
    // What kind of work it is, as step one of the form asked it. One tag: the
    // sub-services answer a different question and live in the brief.
    { name: "Service", type: "TAGS", settings: { kind: "tags", options: DEFAULT_SERVICE_TAGS.map((o) => ({ ...o })) } },
    { name: "Asset type", type: "TAGS", settings: { kind: "tags", options: BOOKING_ASSET_TYPES.map((o) => ({ ...o })) } },
    // The whole of step two as one document, formatted: headings for the
    // questions, lists for the choices, live links for the links. It opens as a
    // popup on the board and as one collapsible field on the task panel. A brief
    // is read as a whole or not at all, so it is one column and not a dozen
    // holding a sentence each — and it is not repeated in the description.
    { name: "Brief", type: "BRIEF" },
    { name: "Assets & specs", type: "LONG_TEXT" },
    { name: "Status", type: "STATUS" },
    { name: "Priority", type: "PRIORITY" },
    { name: "Due Date", type: "DATE" },
    { name: "Reference", type: "LINK" },
    { name: "Assets recap", type: "ASSETS_RECAP" },
    // When it was booked: the task's own creation time, never stored or edited.
    { name: "Booking time", type: "BOOKED_AT" },
    // The special columns every board holds, here like anywhere else.
    { name: "PIC", type: "PERSON" },
    { name: "Timeline", type: "TIMELINE" },
    { name: "Size", type: "SIZE" },
    { name: "Progress", type: "PROGRESS" },
    { name: "Start day", type: "START_DATE" },
  ];
}

/**
 * The palette the Service column starts with: the services the built-in form
 * offers. A workspace that renames or adds one gets the new word as a plain
 * tag, which is the board's own behaviour for any tag it has not met - the
 * column is a record of what was booked, not a copy of the form.
 */
const DEFAULT_SERVICE_TAGS = defaultBookingFormTemplate().services.map((service) => ({ name: service.name, color: service.color }));

/**
 * A workspace's scheduled forms, or none when they can't be read (the table not
 * there yet, a session that may not read them). Booking never fails over a
 * schedule: the default form is served instead.
 */
async function schedulesOf(repos: Repositories, workspaceId: EntityId): Promise<BookingFormSchedule[]> {
  try {
    return await repos.bookingSchedules.listByWorkspace(workspaceId);
  } catch (error) {
    console.warn("Scheduled forms could not be read; serving the default form", error);
    return [];
  }
}

/** The default form: the one published the ordinary way, served whenever no window runs. */
function defaultForm(workspace: Pick<Workspace, "bookingForm" | "bookingFormName">): { template: BookingFormTemplate; name: string | null } {
  return { template: resolveBookingTemplate(workspace), name: workspace.bookingFormName ?? null };
}

function liveFrom(workspace: Pick<Workspace, "bookingForm" | "bookingFormName">, schedules: readonly BookingFormSchedule[], now: Date): LiveBookingForm {
  const running = activeSchedule(schedules, scheduleToday(now));
  if (running) {
    const template = readBookingTemplate(running.template);
    if (template) return { template, name: running.name, version: running.id, schedule: { ...running, template } };
  }
  return { ...defaultForm(workspace), version: DEFAULT_FORM_VERSION, schedule: null };
}

/** The form a workspace serves right now: a scheduled one while its window runs, else the default form. */
export async function liveBookingForm(repos: Repositories, workspace: Pick<Workspace, "id" | "bookingForm" | "bookingFormName">, now: Date = new Date()): Promise<LiveBookingForm> {
  return liveFrom(workspace, await schedulesOf(repos, workspace.id), now);
}

/** The form to check a booking against: the live one, or, for a little while after a switch, the one the visitor opened. */
export async function bookingFormForSubmission(repos: Repositories, workspace: Pick<Workspace, "id" | "bookingForm" | "bookingFormName">, formVersion: string | null | undefined, now: Date = new Date()): Promise<LiveBookingForm> {
  const schedules = await schedulesOf(repos, workspace.id);
  const live = liveFrom(workspace, schedules, now);
  const readable = schedules.flatMap((s) => {
    const template = readBookingTemplate(s.template);
    return template ? [{ ...s, template }] : [];
  });
  return formForSubmission(live, formVersion, defaultForm(workspace), readable, now);
}
