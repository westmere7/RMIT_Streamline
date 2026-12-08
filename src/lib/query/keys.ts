/**
 * Central TanStack Query keys. Keep every key here so invalidation stays
 * consistent and future realtime subscriptions know what to refresh.
 */
export const queryKeys = {
  session: ["session"] as const,
  currentUser: (userId: string | null) => ["current-user", userId] as const,

  workspace: (slug: string) => ["workspace", slug] as const,
  workspaceContext: (workspaceId: string) => ["workspace-context", workspaceId] as const,
  workspaceMembers: (workspaceId: string) => ["workspace-members", workspaceId] as const,
  /** Live onboarding links of a workspace, for the members page (admins only). */
  workspaceInvitations: (workspaceId: string) => ["workspace-invitations", workspaceId] as const,
  /** What a join link resolves to, before anyone is signed in. */
  invitationPreview: (token: string) => ["invitation-preview", token] as const,
  /** Accounts the local sign-in screen offers. */
  signInAccounts: ["sign-in-accounts"] as const,
  teams: (workspaceId: string) => ["teams", workspaceId] as const,

  boards: (workspaceId: string) => ["boards", workspaceId] as const,
  boardMembersAll: (workspaceId: string) => ["board-members", workspaceId] as const,
  boardMembers: (boardId: string) => ["board-members", "board", boardId] as const,
  favourites: (userId: string) => ["favourites", userId] as const,
  recentBoards: (userId: string) => ["recent-boards", userId] as const,

  board: (boardId: string) => ["board", boardId] as const,
  /** The public link of a board, for the Share dialog. */
  boardShare: (boardId: string) => ["board-share", boardId] as const,
  /** The public link of one task. */
  itemShare: (itemId: string) => ["item-share", itemId] as const,
  /** Every board's groups, columns, items, values and assets in one snapshot, for the dashboard. */
  dashboard: (workspaceId: string) => ["dashboard", workspaceId] as const,
  /** The public link of the workspace dashboard, for its Share dialog. */
  dashboardShare: (workspaceId: string) => ["dashboard-share", workspaceId] as const,
  /** Groups, columns, items and values of a board in one snapshot. */
  boardSnapshot: (boardId: string) => ["board-snapshot", boardId] as const,
  /** The rules a board runs on its own, and the log of what they did. */
  automations: (boardId: string) => ["automations", boardId] as const,
  workspaceAutomations: (workspaceId: string) => ["workspace-automations", workspaceId] as const,
  automationRuns: (boardId: string) => ["automation-runs", boardId] as const,
  /** Boards with an unprocessed row in the automation queue. One key: the answer is already scoped to the reader. */
  automationPending: ["automation-pending"] as const,
  /** How many tasks in a workspace hold a ticket. Only read when a prefix change is being weighed up. */
  ticketCount: (workspaceId: string) => ["ticket-count", workspaceId] as const,
  /** One page of a board's archive. The request is part of the key: a different page is a different read. */
  boardArchive: (boardId: string, request: string) => ["board-archive", boardId, request] as const,
  /** How many items a board has in its archive, for the count beside its Archive entry. */
  boardArchiveCount: (boardId: string) => ["board-archive-count", boardId] as const,
  /** Tasks on a board now, for the sidebar's badge. */
  boardItemCount: (boardId: string) => ["board-item-count", boardId] as const,
  boardGroups: (boardId: string) => ["board-groups", boardId] as const,
  boardColumns: (boardId: string) => ["board-columns", boardId] as const,
  boardItems: (boardId: string) => ["board-items", boardId] as const,

  item: (itemId: string) => ["item", itemId] as const,
  /** Linked items shown in the item panel. */
  itemLinks: (itemId: string) => ["item-links", itemId] as const,
  linkCandidates: (workspaceId: string, itemId: string, query: string, boardId: string | null) => ["link-candidates", workspaceId, itemId, query, boardId] as const,
  linkMapping: (boardId: string, otherBoardId: string) => ["link-mapping", boardId, otherBoardId] as const,
  /** An item's asset lines; the board-wide list shares the prefix so both refresh together. */
  itemAssets: (itemId: string) => ["item-assets", itemId] as const,
  boardAssets: (boardId: string) => ["item-assets", "board", boardId] as const,
  comments: (itemId: string) => ["comments", itemId] as const,
  /** Every update on a board's items, for the per-item badges. Shares the "comments" prefix so comment changes refresh it. */
  boardComments: (boardId: string) => ["comments", "board", boardId] as const,
  /** Which items the person has caught up on. */
  itemReads: (userId: string) => ["item-reads", userId] as const,
  itemActivity: (itemId: string) => ["activity", "item", itemId] as const,
  /** The brief as the booking wrote it (items.booking_brief); written once, so read rarely. */
  bookingBrief: (itemId: string) => ["booking-brief", itemId] as const,
  boardActivity: (boardId: string) => ["activity", "board", boardId] as const,
  workspaceActivity: (workspaceId: string) => ["activity", "workspace", workspaceId] as const,
  /** The workspace's shared option lists (asset types, stakeholder groups). */
  workspaceLists: (workspaceId: string) => ["workspace-lists", workspaceId] as const,

  trackers: (workspaceId: string) => ["trackers", workspaceId] as const,
  tracker: (trackerId: string) => ["tracker", trackerId] as const,
  trackerSheets: (trackerId: string) => ["tracker-sheets", trackerId] as const,
  docs: (workspaceId: string) => ["docs", workspaceId] as const,
  doc: (docId: string) => ["doc", docId] as const,

  notifications: (userId: string) => ["notifications", userId] as const,
  notificationPreferences: (userId: string) => ["notification-preferences", userId] as const,
  subscriptions: (workspaceId: string, userId: string) => ["subscriptions", workspaceId, userId] as const,

  profile: (workspaceId: string, userId: string) => ["profile", workspaceId, userId] as const,
  /** Under profile(), so invalidating a profile reaches its work as well. */
  profileWork: (workspaceId: string, userId: string) => ["profile", workspaceId, userId, "work"] as const,
  messageThreads: (workspaceId: string, userId: string) => ["message-threads", workspaceId, userId] as const,
  messageThread: (workspaceId: string, userId: string, otherUserId: string) => ["message-thread", workspaceId, userId, otherUserId] as const,
  unreadMessages: (workspaceId: string, userId: string) => ["unread-messages", workspaceId, userId] as const,
  myWork: (workspaceId: string, userId: string) => ["my-work", workspaceId, userId] as const,
  myAssets: (workspaceId: string, userId: string) => ["my-assets", workspaceId, userId] as const,
  myStarred: (workspaceId: string, userId: string) => ["my-starred", workspaceId, userId] as const,
  itemFavourites: (userId: string) => ["item-favourites", userId] as const,
  search: (workspaceId: string, query: string) => ["search", workspaceId, query] as const,
  /** The booking form's options: null key from inside the app, the link's key on the public page. */
  bookingForm: (workspaceSlug: string, key: string | null) => ["booking-form", workspaceSlug, key] as const,
  /** Every form of the workspace's saved by name, for the editor's Templates menu. */
  bookingTemplates: (workspaceId: string) => ["booking-templates", workspaceId] as const,
  bookingSchedules: (workspaceId: string) => ["booking-schedules", workspaceId] as const,
  boardTemplates: (workspaceId: string) => ["board-templates", workspaceId] as const,
  savedViews: (boardId: string, userId: string) => ["saved-views", boardId, userId] as const,
  /** The form an admin is part-way through building; never what a stakeholder is served. */
  bookingDraft: (workspaceId: string) => ["booking-draft", workspaceId] as const,
  /** Blocks of a brief the workspace keeps by name, for the editor to insert. */
  bookingSavedBlocks: (workspaceId: string) => ["booking-saved-blocks", workspaceId] as const,
  bookingSavedServices: (workspaceId: string) => ["booking-saved-services", workspaceId] as const,
};
