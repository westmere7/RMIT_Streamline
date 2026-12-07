import type { Repositories } from "@/data/repositories";
import { AutomationEngine } from "./automation-engine";
import { AutomationService, type AutomationRunTransport } from "./automation-service";
import { BoardService } from "./board-service";
import { BoardTemplateService } from "./board-template-service";
import { BoardShareService, type PublicShareTransport } from "./board-share-service";
import { BookingService, type BookingTransport } from "./booking-service";
import { BookingSendBackService, type SendBackTransport } from "./booking-send-back-service";
import { CalendarService } from "./calendar-service";
import { BookingTaskLinkService, type TaskLinkTransport } from "./booking-task-link-service";
import { BugReportService, type BugReportTransport } from "./bug-report-service";
import { CommentService } from "./comment-service";
import { DashboardService, type PublicDashboardTransport } from "./dashboard-service";
import { ItemMoveService } from "./item-move-service";
import { ItemOpeningsService } from "./item-openings-service";
import { ReallocationService, type ReallocationTransport } from "./reallocation-service";
import { ItemAssetService } from "./item-asset-service";
import { ItemLinkService } from "./item-link-service";
import { ItemService } from "./item-service";
import { ItemShareService, type PublicItemTransport } from "./item-share-service";
import { MessageService } from "./message-service";
import { MyWorkService } from "./my-work-service";
import { NotificationService } from "./notification-service";
import { ProfileService } from "./profile-service";
import { SearchService } from "./search-service";
import { TrackerService } from "./tracker-service";
import { DocService } from "./doc-service";
import { StakeholderPortalService, type PortalTransport } from "./stakeholder-portal-service";
import { SubscriptionService, withFollowers } from "./subscription-service";
import { TicketService } from "./ticket-service";
import { WorkspaceListService, type SharedListTransport } from "./workspace-list-service";
import { WorkspaceService } from "./workspace-service";

export interface Services {
  repos: Repositories;
  /** Rules, from the side that writes them. */
  automations: AutomationService;
  /** The side that carries them out. Server only. */
  automationEngine: AutomationEngine;
  notifications: NotificationService;
  /** Following boards and tasks. */
  subscriptions: SubscriptionService;
  workspace: WorkspaceService;
  lists: WorkspaceListService;
  boards: BoardService;
  /** Board layouts saved under a name, for new boards to start from. */
  boardTemplates: BoardTemplateService;
  shares: BoardShareService;
  itemShares: ItemShareService;
  dashboard: DashboardService;
  items: ItemService;
  links: ItemLinkService;
  assets: ItemAssetService;
  itemMoves: ItemMoveService;
  reallocation: ReallocationService;
  comments: CommentService;
  messages: MessageService;
  profiles: ProfileService;
  myWork: MyWorkService;
  search: SearchService;
  trackers: TrackerService;
  docs: DocService;
  booking: BookingService;
  /** Booked tasks sent back to their requester for missing information. */
  bookingSendBacks: BookingSendBackService;
  calendar: CalendarService;
  /** The link a booking's receipt gives to its task. */
  taskLinks: BookingTaskLinkService;
  /** Where a task behind a shared link may also be opened: its board, the portal. */
  itemOpenings: ItemOpeningsService;
  /** Bug reports, onto the App development board. */
  bugReports: BugReportService;
  portals: StakeholderPortalService;
  tickets: TicketService;
}

export interface ServiceOptions {
  /** How bookings reach the server when the browser cannot write them itself (Supabase). */
  bookingTransport?: BookingTransport | null;
  /** How sending a task back, and the requester's answer, reach the server (Supabase). */
  sendBackTransport?: SendBackTransport | null;
  /** How a booking's task link is opened (Supabase): the server checks its signature. */
  taskLinkTransport?: TaskLinkTransport | null;
  /** How re-allocating reaches the server, which alone may clear a task's history (Supabase). */
  reallocationTransport?: ReallocationTransport | null;
  /** How a bug report reaches the board its reporter cannot see (Supabase). */
  bugReportTransport?: BugReportTransport | null;
  /** How a visitor without an account reads a shared board (Supabase). */
  shareTransport?: PublicShareTransport | null;
  /** The same for a single shared task. */
  itemShareTransport?: PublicItemTransport | null;
  /** How a visitor without an account reads the shared dashboard (Supabase). */
  dashboardTransport?: PublicDashboardTransport | null;
  /** How a stakeholder reads their department's portal (Supabase). */
  portalTransport?: PortalTransport | null;
  /** The zone every "at 9am" in an automation is read in. The runner sets it; a browser has no use for it. */
  automationTimezone?: string;
  /** How a department change reaches every workspace (Supabase). Null makes it in place (local, and the server itself). */
  sharedListTransport?: SharedListTransport | null;
  /** How a quick run reaches the server (Supabase). Null runs the engine in place (local). */
  automationTransport?: AutomationRunTransport | null;
}

export function createServices(base: Repositories, options: ServiceOptions = {}): Services {
  const notifications = new NotificationService(base);
  const subscriptions = new SubscriptionService(base, notifications);
  // Everything below writes the feed through this, so followers hear of it.
  const repos = withFollowers(base, subscriptions);
  const links = new ItemLinkService(repos, notifications);
  const myWork = new MyWorkService(repos);
  const workspace = new WorkspaceService(repos);
  const items = new ItemService(repos, links, notifications);
  const assets = new ItemAssetService(repos, items);
  const tickets = new TicketService(repos, links);
  const booking = new BookingService(repos, workspace, items, assets, notifications, tickets, options.bookingTransport ?? null);
  const taskLinks = new BookingTaskLinkService(repos, options.taskLinkTransport ?? null);
  booking.useTaskLinks(taskLinks);
  const portals = new StakeholderPortalService(repos, options.portalTransport ?? null, (workspaceId, options) => booking.buildForm(workspaceId, options));
  booking.useDepartments((workspaceId) => portals.ensureDepartments(workspaceId));
  const comments = new CommentService(repos, notifications, links);
  const itemShares = new ItemShareService(repos, options.itemShareTransport ?? null);
  const itemOpenings = new ItemOpeningsService(repos, portals);
  itemShares.useOpenings(itemOpenings);
  taskLinks.useOpenings(itemOpenings);
  taskLinks.useShares(itemShares);
  // Constructed in every set so the local provider can drive it from a test and
  // run a quick run without a server. The unattended passes are only ever
  // started from a server: see src/server/automations.ts.
  const automationEngine = new AutomationEngine(repos, items, comments, notifications, { timezone: options.automationTimezone });
  const boards = new BoardService(repos, notifications);
  const lists = new WorkspaceListService(repos, portals, options.sharedListTransport ?? null);
  // A new workspace starts with the departments every workspace shares.
  workspace.whenCreated((workspaceId, fromWorkspaceId) => lists.adoptShared(workspaceId, fromWorkspaceId));
  return {
    repos,
    notifications,
    subscriptions,
    workspace,
    lists,
    portals,
    boards,
    boardTemplates: new BoardTemplateService(repos, boards, items),
    shares: new BoardShareService(repos, options.shareTransport ?? null),
    itemShares,
    dashboard: new DashboardService(repos, options.dashboardTransport ?? null),
    items,
    links,
    assets,
    booking,
    bookingSendBacks: new BookingSendBackService(repos, booking, items, assets, comments, options.sendBackTransport ?? null),
    calendar: new CalendarService(repos),
    taskLinks,
    itemOpenings,
    /** Moving a task to another board, columns mapped and losses reported first. */
    itemMoves: new ItemMoveService(repos, assets),
    /** Sending a task back to Task Allocation, reset as if just booked. */
    reallocation: new ReallocationService(repos, assets, links, notifications, options.reallocationTransport ?? null),
    bugReports: new BugReportService(repos, boards, items, notifications, tickets, options.bugReportTransport ?? null),
    tickets,
    comments,
    automations: new AutomationService(repos, automationEngine, options.automationTransport ?? null),
    automationEngine,
    messages: new MessageService(repos),
    profiles: new ProfileService(repos, myWork),
    myWork,
    search: new SearchService(repos),
    trackers: new TrackerService(repos, assets),
    docs: new DocService(repos),
  };
}

export type { ArchiveSnapshot, BoardSnapshot, CreateItemInput, MoveItemInput, SetValueContext } from "./item-service";
export { resolveArchiveFilters } from "./item-service";
export { AutomationError, TEXTUAL_COLUMNS, describeAction as describeAutomationAction, describeCondition as describeAutomationCondition, describeRule, describeTrigger } from "./automation-service";
export type { AutomationRunTransport, RuleVocabulary } from "./automation-service";
export type { DrainReport } from "./automation-engine";
export type { CreateBoardInput } from "./board-service";
export { TicketError } from "./ticket-service";
export type { PrefixChange } from "./ticket-service";
export type { LinkCandidate, LinkChange, LinkedItemView, LinkOptions, LinkSearch, LinkValidation } from "./item-link-service";
export type { ColumnMapping, ColumnMappingReport } from "./item-link-sync";
export type { CellEdit, CreateTrackerInput } from "./tracker-service";
export type { CreateDocInput } from "./doc-service";
export type { ImportedWorkbook } from "./tracker-xlsx";
export type { MyWorkItem, MyWorkSection } from "./my-work-service";
export type { DirectThreadView } from "./message-service";
export type { BoardRelation, ProfileBoard, ProfileSummary, ProfileView, ProfileWork } from "./profile-service";
export type { SearchResults } from "./search-service";
export type { SystemEntities, WorkspaceContext } from "./workspace-service";
export type { ListOptionUsage, RemoveListOption } from "./workspace-list-service";
export { PortalAccessError, portalAccessMessage, PortalSubmissionError } from "./stakeholder-portal-service";
export type { DepartmentOverview, InternalPortalPayload, PortalGrant, PortalTransport, PortalViewer, ResolvedPortal } from "./stakeholder-portal-service";
export type { BookingSubmission, BookingTransport } from "./booking-service";
export type { ResubmitForm, SendBackTransport } from "./booking-send-back-service";
export { SendBackLinkError } from "./booking-send-back-service";
export type { TaskLinkAnswer, TaskLinkSigner, TaskLinkTransport } from "./booking-task-link-service";
export { TASK_LINK_MESSAGES, TaskLinkHandover } from "./booking-task-link-service";
export { hmacHex } from "./booking-task-link-service";
export type { BoardSight } from "./item-openings-service";
export type { PublicShareTransport, ShareFailure, ShareSettings, ShareViewer } from "./board-share-service";
export type { PublicItemTransport } from "./item-share-service";
export type { DashboardShareSettings, PublicDashboardTransport } from "./dashboard-service";
export { ShareAccessError, shareAccessMessage } from "./board-share-service";
export { BookingAccessError, BookingValidationError } from "./booking-service";
