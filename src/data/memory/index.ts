import type { Activity, ArchivePage, ArchiveQuery, EntityId, Item, ItemColumnValue, PublicBoardPayload, User, Workspace } from "@/domain";
import { compareArchived, matchesArchiveQuery } from "@/domain";
import type { Repositories } from "@/data/repositories";

/**
 * The repositories a shared board is read through.
 *
 * A public link hands the visitor one payload (PublicBoardPayload) and nothing
 * else. Wrapping it in the ordinary repository interface means every view, cell
 * and panel in the app works unchanged on a page with no account behind it: the
 * services above them cannot tell the difference.
 *
 * Reads answer from the payload, and anything outside it comes back empty
 * rather than reaching for a server that would refuse anyway. Writes throw,
 * except the two the app performs by itself when a page opens — marking an item
 * seen and recording a visit — which are quietly dropped.
 *
 * `source` is read on every call rather than captured, so the page can refresh
 * the payload underneath and the next read answers from the newer board.
 */
export function createMemoryRepositories(
  source: PublicBoardPayload | (() => PublicBoardPayload),
  options: {
    /**
     * Where one item's activity comes from when the payload does not carry it.
     * The portal fetches a task's journey only when it is opened.
     */
    activityFor?: (itemId: EntityId) => Promise<Activity[]>;
  } = {},
): Repositories {
  const payload = (): PublicBoardPayload => (typeof source === "function" ? source() : source);
  const board = () => payload().board;
  const usersById = () => new Map(payload().users.map((u) => [u.id, u]));
  const workspace = (): Workspace => ({
    id: board().workspaceId,
    name: payload().workspaceName,
    slug: "",
    logoUrl: null,
    bookingKey: null,
    bookingForm: null,
    createdAt: board().createdAt,
    updatedAt: board().updatedAt,
  });

  const onBoard = (id: string) => id === board().id;
  const items = (boardId: string): Item[] => (onBoard(boardId) ? payload().items : []);
  const values = (boardId: string): ItemColumnValue[] => (onBoard(boardId) ? payload().values : []);

  return {
    users: {
      list: async () => payload().users,
      getById: async (id) => usersById().get(id) ?? null,
      getByEmail: async () => null,
      create: readOnly("adding people"),
      update: readOnly("editing a profile"),
      changeEmail: readOnly("changing an email"),
    },
    workspaces: {
      list: async () => [workspace()],
      getById: async (id) => (id === workspace().id ? workspace() : null),
      getBySlug: async () => null,
      accessTo: async () => "missing",
      listWaiting: async () => [],
      getJoinApproval: async () => true,
      setJoinApproval: readOnly("changing the join link"),
      update: readOnly("editing the workspace"),
      create: readOnly("creating a workspace"),
      delete: readOnly("deleting a workspace"),
      listOwners: async () => [],
      listDirectory: async () => [],
      removePerson: readOnly("removing a person"),
      removeSeat: readOnly("removing a person from a workspace"),
      addOwner: readOnly("making an Owner"),
      removeOwner: readOnly("removing an Owner"),
      allocateTicketNumbers: readOnly("handing out a ticket"),
      allocateBugTicketNumbers: readOnly("handing out a ticket"),
      countFormBooking: readOnly("taking a booking"),
      listMembers: async () => [],
      listMembershipsForUser: async () => [],
      addMember: readOnly("adding a member"),
      updateMember: readOnly("changing a member"),
      removeMember: readOnly("removing a member"),
    },
    onboarding: {
      invite: readOnly("inviting people"),
      listInvitations: async () => [],
      regenerate: readOnly("issuing an invitation"),
      cancel: readOnly("cancelling an invitation"),
      reinitiate: readOnly("re-inviting someone"),
      preview: readOnly("opening an invitation"),
      complete: readOnly("finishing onboarding"),
      previewSelfJoin: async () => ({ valid: false, workspaceName: null }),
      selfJoin: readOnly("joining a workspace"),
    },
    teams: {
      listByWorkspace: async () => [],
      getById: async () => null,
      create: readOnly("creating a team"),
      update: readOnly("editing a team"),
      delete: readOnly("deleting a team"),
      listMembersByWorkspace: async () => [],
      listMembers: async () => [],
      addMember: readOnly("adding someone to a team"),
      removeMember: readOnly("removing someone from a team"),
    },
    boards: {
      listByWorkspace: async () => [board()],
      getById: async (id) => (onBoard(id) ? board() : null),
      getBySlug: async (_workspaceId, slug) => (slug === board().slug ? board() : null),
      create: readOnly("creating a board"),
      update: readOnly("editing this board"),
      delete: readOnly("deleting this board"),
      listMembers: async () => [],
      listMembersByWorkspace: async () => [],
      setMember: readOnly("changing who is on this board"),
      removeMember: readOnly("changing who is on this board"),
      listFavourites: async () => [],
      addFavourite: readOnly("saving a favourite"),
      removeFavourite: readOnly("saving a favourite"),
      listGroups: async (boardId) => (onBoard(boardId) ? payload().groups : []),
      getGroup: async (id) => payload().groups.find((g) => g.id === id) ?? null,
      createGroup: readOnly("adding a group"),
      updateGroup: readOnly("editing a group"),
      deleteGroup: readOnly("deleting a group"),
      reorderGroups: readOnly("reordering groups"),
      listColumns: async (boardId) => (onBoard(boardId) ? payload().columns : []),
      listColumnsForBoards: async (boardIds) => (boardIds.some(onBoard) ? payload().columns : []),
      getColumn: async (id) => payload().columns.find((c) => c.id === id) ?? null,
      createColumn: readOnly("adding a column"),
      updateColumn: readOnly("editing a column"),
      deleteColumn: readOnly("deleting a column"),
      reorderColumns: readOnly("reordering columns"),
    },
    items: {
      listByBoard: async (boardId) => items(boardId),
      // A shared board carries no archive, but the payload behind a dashboard
      // does; answering from it costs nothing and keeps the interface honest.
      listArchivedPage: async (query: ArchiveQuery): Promise<ArchivePage<Item>> => {
        const valuesByItem = new Map(values(query.boardId).map((v) => [`${v.itemId}:${v.columnId}`, v.value]));
        const matched = items(query.boardId)
          .filter((i) => i.archivedAt !== null && i.parentItemId === null)
          .filter((i) => matchesArchiveQuery(i, query, (itemId, columnId) => valuesByItem.get(`${itemId}:${columnId}`)))
          .sort((a, b) => compareArchived(a, b, query.sort));
        return { rows: matched.slice(query.offset, query.offset + query.limit), total: matched.length };
      },
      countArchived: async (boardId) => items(boardId).filter((i) => i.archivedAt !== null && i.parentItemId === null).length,
      countLive: async (boardId) => items(boardId).filter((i) => i.archivedAt === null && i.parentItemId === null).length,
      countLiveMany: async (boardIds) => new Map(boardIds.map((id) => [id, items(id).filter((i) => i.archivedAt === null && i.parentItemId === null).length])),
      listByIds: async (ids) => payload().items.filter((i) => ids.includes(i.id)),
      listByTicket: async (boardIds, ticket) => payload().items.filter((i) => boardIds.includes(i.boardId) && i.ticket === ticket),
      ticketTaken: async () => false,
      canEdit: async () => true,
      listTicketed: async (boardIds) => payload().items.filter((i) => boardIds.includes(i.boardId) && !!i.ticket),
      countTicketed: async (boardIds) => payload().items.filter((i) => boardIds.includes(i.boardId) && !!i.ticket).length,
      rewriteTicketPrefix: readOnly("changing the ticket prefix"),
      getById: async (id) => payload().items.find((i) => i.id === id) ?? null,
      create: readOnly("adding an item"),
      update: readOnly("editing an item"),
      setBookingBrief: readOnly("editing an item"),
      listBookingBriefs: async () => new Map(),
      updateMany: readOnly("editing items"),
      getPicFromAssets: async () => [],
      setPicFromAssets: readOnly("editing an item"),
      moveToBoard: readOnly("moving an item to another board"),
      deleteMany: readOnly("deleting items"),
      listValuesByBoard: async (boardId) => values(boardId),
      listValuesByItem: async (itemId) => payload().values.filter((v) => v.itemId === itemId),
      listValuesByItems: async (itemIds) => payload().values.filter((v) => itemIds.includes(v.itemId)),
      listValuesByColumns: async (columnIds) => payload().values.filter((v) => columnIds.includes(v.columnId)),
      listValuesNamingUser: async (boardIds, userId) =>
        boardIds.some(onBoard)
          ? payload().values.filter((v) => {
              const userIds = (v.value as { userIds?: unknown }).userIds;
              return Array.isArray(userIds) && userIds.includes(userId);
            })
          : [],
      setValue: readOnly("editing a cell"),
      setValues: readOnly("editing cells"),
      setValuesIfAbsent: readOnly("editing cells"),
    },
    links: {
      listByItem: async (itemId) => payload().links.filter((l) => l.itemAId === itemId || l.itemBId === itemId),
      listByItems: async (ids) => payload().links.filter((l) => ids.includes(l.itemAId) || ids.includes(l.itemBId)),
      listByWorkspace: async () => payload().links,
      getById: async (id) => payload().links.find((l) => l.id === id) ?? null,
      create: readOnly("linking items"),
      update: readOnly("editing a link"),
      delete: readOnly("removing a link"),
    },
    // Nobody signed in to search as, and nothing outside the payload to name.
    tags: {
      available: false,
      searchTasks: async () => [],
      tasksByIds: async () => [],
      sheetsInWorkspace: async () => [],
      assetsByIds: async () => [],
      blocksByIds: async () => [],
    },
    trackers: {
      listByWorkspace: async () => [],
      getById: async () => null,
      create: readOnly("creating a spreadsheet"),
      update: readOnly("editing a spreadsheet"),
      delete: readOnly("deleting a spreadsheet"),
      listSheets: async () => [],
      getSheet: async () => null,
      createSheet: readOnly("adding a sheet"),
      updateSheet: readOnly("editing a sheet"),
      updateSheetIfCurrent: readOnly("editing a sheet"),
      getSheetByItem: async () => null,
      deleteSheet: readOnly("deleting a sheet"),
      reorderSheets: readOnly("reordering sheets"),
    },
    docs: {
      listByWorkspace: async () => [],
      getById: async () => null,
      create: readOnly("creating a doc"),
      update: readOnly("editing a doc"),
      delete: readOnly("deleting a doc"),
    },
    comments: {
      listByItem: async (itemId) => payload().comments.filter((c) => c.itemId === itemId),
      listByItems: async (ids) => payload().comments.filter((c) => ids.includes(c.itemId)),
      listBySharedId: async (sharedId) => payload().comments.filter((c) => c.sharedId === sharedId),
      create: readOnly("posting an update"),
      update: readOnly("editing an update"),
      delete: readOnly("deleting an update"),
      setReaction: readOnly("reacting to an update"),
      setCheck: readOnly("ticking a checklist"),
      setPin: readOnly("pinning an update"),
    },
    workspaceLists: {
      // A shared board is read with the built-in lists; nobody is signed in to edit them.
      listByWorkspace: async () => [],
      replace: readOnly("editing a list"),
    },
    // A shared board payload carries no portal, and this adapter must never be
    // able to reach one: a portal's reads are assembled server-side behind their
    // own gate, and every write here refuses.
    stakeholderPortals: {
      listDepartments: async () => [],
      getDepartment: async () => null,
      createDepartment: readOnly("creating a department"),
      updateDepartment: readOnly("editing a department"),
      listPortals: async () => [],
      getUnifiedPortal: async () => null,
      getUnifiedPortalForMember: async () => null,
      getPortalByDepartment: async () => null,
      getPortalByToken: async () => null,
      createPortal: readOnly("creating a portal"),
      updatePortal: readOnly("editing a portal"),
      listRequests: async () => ({ rows: [], nextCursor: null }),
      countRequests: async () => 0,
      getRequestByItem: async () => null,
      listRequestsByItems: async () => [],
      createRequest: readOnly("publishing a request"),
      updateRequest: readOnly("moving a request"),
      deleteRequest: readOnly("unpublishing a request"),
      getSubmission: async () => null,
      createSubmission: readOnly("recording a submission"),
      completeSubmission: readOnly("recording a submission"),
      deleteSubmission: readOnly("recording a submission"),
    },
    itemAssets: {
      getById: async (id) => payload().assets.find((a) => a.id === id) ?? null,
      listByItem: async (itemId) => payload().assets.filter((a) => a.itemId === itemId).sort((a, b) => a.position - b.position),
      // Only what the link carries: a public board's payload holds its own
      // lines, so the far side of a link comes back empty here rather than
      // reaching across to a board this link does not publish.
      listByItems: async (ids) => payload().assets.filter((a) => ids.includes(a.itemId)).sort((a, b) => a.position - b.position),
      listByBoard: async (boardId) => (onBoard(boardId) ? payload().assets : []),
      listAssignedTo: async (boardIds, userId) => (boardIds.some(onBoard) ? payload().assets.filter((a) => a.assigneeIds.includes(userId)) : []),
      create: readOnly("adding an asset"),
      update: readOnly("editing an asset"),
      delete: readOnly("deleting an asset"),
      listBySheet: async (sheetId) => payload().assets.filter((a) => a.trackerSheetId === sheetId),
      detachFromSheet: readOnly("keeping a sheet's assets"),
      attachToSheet: readOnly("moving assets into a sheet"),
      createMany: readOnly("adding assets"),
      deleteMany: readOnly("deleting assets"),
    },
    bookingTemplates: {
      listByWorkspace: async () => [],
      getById: async () => null,
      create: readOnly("saving a form"),
      update: readOnly("saving a form"),
      delete: readOnly("deleting a form"),
    },
    bookingPublications: {
      listByWorkspace: async () => [],
      getById: async () => null,
      create: readOnly("publishing a form"),
      deleteMany: readOnly("deleting a past form"),
    },
    bookingSchedules: {
      listByWorkspace: async () => [],
      create: readOnly("scheduling a form"),
      update: readOnly("scheduling a form"),
      delete: readOnly("unscheduling a form"),
    },
    calendar: {
      listHolidays: async () => [],
      createHoliday: readOnly("adding a holiday"),
      updateHoliday: readOnly("changing a holiday"),
      deleteHoliday: readOnly("removing a holiday"),
      listLeave: async () => [],
      createLeave: readOnly("adding leave"),
      updateLeave: readOnly("changing leave"),
      deleteLeave: readOnly("removing leave"),
      listKeyDates: async () => [],
      createKeyDate: readOnly("adding a key date"),
      updateKeyDate: readOnly("changing a key date"),
      deleteKeyDate: readOnly("removing a key date"),
      listTasks: async () => null,
      getFeed: async () => null,
      createFeed: readOnly("making a calendar feed"),
      revokeFeed: readOnly("stopping a calendar feed"),
    },
    boardTemplates: {
      listByWorkspace: async () => [],
      getById: async () => null,
      create: readOnly("saving a board template"),
      update: readOnly("saving a board template"),
      delete: readOnly("deleting a board template"),
    },
    baselines: {
      listByBoard: async () => [],
      saveForBoard: readOnly("saving a baseline"),
      clearForBoard: readOnly("clearing a baseline"),
    },
    savedViews: {
      listByBoard: async () => [],
      create: readOnly("saving a view"),
      update: readOnly("saving a view"),
      delete: readOnly("deleting a view"),
    },
    itemFavourites: {
      listByUser: async () => [],
      add: readOnly("starring a task"),
      remove: readOnly("unstarring a task"),
    },
    // Nobody follows anything from a shared page.
    subscriptions: {
      listByUser: async () => [],
      listByBoards: async () => [],
      upsert: readOnly("following"),
      delete: readOnly("unfollowing"),
    },
    bookingSavedBlocks: {
      listByWorkspace: async () => [],
      create: readOnly("saving a block"),
      update: readOnly("saving a block"),
      delete: readOnly("deleting a block"),
    },
    bookingSavedServices: {
      listByWorkspace: async () => [],
      create: readOnly("stashing a service"),
      update: readOnly("stashing a service"),
      delete: readOnly("deleting a stashed service"),
    },
    itemShares: {
      getByItem: async () => null,
      getByToken: async () => null,
      listByItems: async () => [],
      create: readOnly("sharing a task"),
      update: readOnly("changing a link"),
      delete: readOnly("removing a link"),
    },
    bookingRequests: {
      get: async () => null,
      put: readOnly("keeping a booking"),
    },
    bookingSendBacks: {
      openFor: async () => null,
      getByToken: async () => null,
      create: readOnly("sending a task back"),
      update: readOnly("changing a send-back"),
      openItemIds: async () => [],
      claimResubmission: readOnly("answering a send-back"),
    },
    boardShares: {
      getByBoard: async () => null,
      getByToken: async () => null,
      create: readOnly("sharing a board"),
      update: readOnly("changing a link"),
      delete: readOnly("removing a link"),
    },
    dashboardShares: {
      getByWorkspace: async () => null,
      getByToken: async () => null,
      create: readOnly("sharing the dashboard"),
      update: readOnly("changing a link"),
      delete: readOnly("removing a link"),
    },
    itemVisits: {
      // A visitor has no Home to list them on.
      record: async () => undefined,
      listRecent: async () => [],
    },
    itemReads: {
      listByUser: async () => ({}),
      // A visitor has nowhere to keep this, and nothing on the page shows it.
      markSeen: async () => undefined,
    },
    messages: {
      listThread: async () => [],
      listForUser: async () => [],
      create: readOnly("sending a message"),
      markThreadRead: async () => undefined,
      delete: readOnly("deleting a message"),
    },
    activities: {
      listByWorkspace: async () => [],
      listByBoard: async (boardId, limit) => (onBoard(boardId) ? payload().activities.slice(0, limit) : []),
      listByActor: async () => [],
      listByItem: async (itemId) => (options.activityFor ? options.activityFor(itemId) : payload().activities.filter((a) => a.itemId === itemId)),
      listStatusChanges: async () => [],
      listLastByBoard: async () => [],
      listStatusSinceByBoard: async () => [],
      create: readOnly("recording activity"),
      createMany: readOnly("recording activity"),
      deleteMany: readOnly("deleting activity"),
    },
    notifications: {
      listByUser: async () => [],
      create: readOnly("notifying someone"),
      createMany: readOnly("notifying someone"),
      markRead: readOnly("reading a notification"),
      // A guest behind a share link has no notifications, so both of these are
      // trivially already done rather than refusals.
      markAllRead: async () => undefined,
      deleteAll: async () => undefined,
    },
    notificationPreferences: {
      get: async () => null,
      save: readOnly("changing notification settings"),
      getMany: async () => new Map(),
    },
    admin: {
      resetToSeed: readOnly("resetting the demo data"),
      // The visit is worth nothing to a visitor and there is no account to hang it on.
      recordBoardVisit: async () => undefined,
      getBoardVisitView: async () => null,
      getBoardViewSettings: async () => ({}),
      saveBoardViewSettings: async () => undefined,
      listRecentBoardIds: async () => [],
      exportAll: readOnly("exporting data"),
      importAll: readOnly("importing data"),
    },
    // A shared link is a photograph of a board. It has no rules of its own, and
    // the runner that would carry them out is on a server this page never
    // talks to — so every read is empty and every write is refused, like the
    // rest of this set.
    automations: {
      listRulesByBoard: async () => [],
      listRulesByWorkspace: async () => [],
      getRule: async () => null,
      createRule: readOnly("adding an automation"),
      updateRule: readOnly("changing an automation"),
      deleteRule: readOnly("removing an automation"),
      recordRuleOutcome: async () => undefined,
      listScheduledRules: async () => [],
      claimEvents: async () => [],
      finishEvent: async () => undefined,
      listRecentEvents: async () => [],
      listPendingBoardIds: async () => [],
      markDepth: async () => undefined,
      clearMark: async () => undefined,
      claimScheduleFire: async () => false,
      listRuns: async () => [],
      listRunsForBoards: async () => [],
      listRunsByRule: async () => [],
      recordRuns: async () => undefined,
      sweep: async () => 0,
      readHeartbeat: async () => null,
      recordHeartbeat: async () => undefined,
    },
  };
}

/** The person a shared board is rendered for: present enough to render, able to do nothing. */
export function shareGuestUser(): User {
  const now = new Date(0).toISOString();
  return {
    id: "00000000-0000-0000-0000-000000000000",
    email: "",
    firstName: "Guest",
    lastName: "",
    displayName: "Guest",
    avatarUrl: null,
    jobTitle: null,
    department: null,
    timezone: "Australia/Melbourne",
    deactivatedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Everything a visitor cannot do says so in the same words. It rejects rather
 * than throwing outright, so a stray call surfaces as a failed mutation with a
 * message rather than tearing down the page.
 */
function readOnly(what: string): () => Promise<never> {
  return async () => {
    throw new Error(`This board was shared as a read-only link, so ${what} is not possible here.`);
  };
}
