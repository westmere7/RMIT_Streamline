import type { Activity, Board, BoardColumn, Comment, EntityId, ISODate, Item, ItemAsset, ItemColumnValue, User } from "@/domain";
import {
  type BoardShare,
  type BoardShareGate,
  generateShareToken,
  isPlausibleShareToken,
  type PublicBoardPayload,
  refuseShare,
  shownColumns,
  type ShareAccess,
  type ShareLike,
  type ShareRefusal,
  toPublicUser,
} from "@/domain";
import type { Repositories } from "@/data/repositories";
import { NotFoundError } from "@/data/repositories";
import { hashPassword, newSalt, verifyPassword } from "@/lib/auth/password-hash";
import { todayISO } from "@/lib/dates/dates";

/** How much of the board's history travels with a public payload. */
const PUBLIC_ACTIVITY_LIMIT = 200;

/** What the Share dialog sends back. An absent field is left as it is. */
export interface ShareSettings {
  enabled?: boolean;
  expiresAt?: ISODate | null;
  /** A new password, null to remove the one there is, or undefined to keep it. */
  password?: string | null;
  /** Who the link opens for: anyone, or signed-in members of the workspace. */
  access?: ShareAccess;
}

/**
 * Who is asking, when anyone is. A private link is read by a signed-in member
 * of the workspace, so the caller has to say who they are and the check happens
 * here rather than in a policy — the read itself runs with the service role.
 */
export interface ShareViewer {
  userId: EntityId;
  /** True when they are an active member of the workspace the link belongs to. */
  isWorkspaceMember: boolean;
  /**
   * The workspaces they are active in, when known. With several workspaces a
   * member of one is nobody to another's private link, so the check asks for
   * the link's own workspace among these.
   */
  workspaceIds?: readonly EntityId[] | null;
}

export type ShareFailure = ShareRefusal | "password";

/** Why a visitor is not being shown the board. The message is written for them. */
export class ShareAccessError extends Error {
  constructor(
    readonly reason: ShareFailure,
    message: string,
  ) {
    super(message);
    this.name = "ShareAccessError";
  }
}

export function shareAccessMessage(reason: ShareFailure): string {
  switch (reason) {
    case "unknown":
      return "This link does not open anything. Check you copied all of it, or ask whoever sent it for a new one.";
    case "off":
      return "Sharing has been turned off for this board. Ask whoever sent you the link to turn it back on.";
    case "expired":
      return "This link has expired. Ask whoever sent it for a new one.";
    case "password":
      return "That password is not right.";
    case "signin":
      return "This link is shared inside the workspace. Sign in with your Streamline account to open it.";
  }
}

/** Stops a private link short of anyone who is not a signed-in member. */
export function checkShareAccess(share: ShareLike, viewer: ShareViewer | null, workspaceId?: EntityId | null): void {
  if (share.access !== "PRIVATE") return;
  if (viewer?.isWorkspaceMember && (!viewer.workspaceIds || !workspaceId || viewer.workspaceIds.includes(workspaceId))) return;
  throw new ShareAccessError("signin", shareAccessMessage("signin"));
}

/**
 * How a visitor's browser reaches the board behind a link.
 *
 * Local mode reads its own IndexedDB, so there is nothing to send anywhere. With
 * Supabase there is no session to read with, so both calls go to
 * /api/share/<token>, which does the same work with the service role.
 */
export interface PublicShareTransport {
  gate(token: string): Promise<BoardShareGate>;
  load(token: string, password: string | null): Promise<PublicBoardPayload>;
}

/**
 * Board sharing: the link a board's managers hand out, and the read that link
 * performs.
 *
 * The management half runs as the signed-in person and is guarded by the
 * board_shares policies. The visiting half is deliberately narrow: a token buys
 * one board, the items on it and the people shown on those, all read-only.
 * Nothing here writes on a visitor's behalf, so there is no way back from a
 * public link into the workspace.
 */
export class BoardShareService {
  constructor(
    private readonly repos: Repositories,
    private readonly transport: PublicShareTransport | null = null,
  ) {}

  /** The board's link, or null when it has never been shared. */
  async get(boardId: EntityId): Promise<BoardShare | null> {
    return this.repos.boardShares.getByBoard(boardId);
  }

  /**
   * Creates the link on first use and applies whatever the dialog changed. A
   * board keeps one link, so turning sharing off and on again hands back the
   * same address.
   */
  async save(boardId: EntityId, actorId: EntityId, settings: ShareSettings): Promise<BoardShare> {
    const existing = await this.repos.boardShares.getByBoard(boardId);
    const passwordHash = await this.nextPasswordHash(existing, settings.password);
    if (!existing) {
      return this.repos.boardShares.create({
        boardId,
        token: generateShareToken(),
        enabled: settings.enabled ?? true,
        expiresAt: settings.expiresAt ?? null,
        passwordHash,
        access: settings.access ?? "PRIVATE",
        createdBy: actorId,
      });
    }
    return this.repos.boardShares.update(existing.id, {
      enabled: settings.enabled ?? existing.enabled,
      expiresAt: settings.expiresAt === undefined ? existing.expiresAt : settings.expiresAt,
      passwordHash,
      access: settings.access ?? existing.access,
    });
  }

  /** Issues a new token, which retires every copy of the old link. */
  async regenerate(boardId: EntityId, actorId: EntityId): Promise<BoardShare> {
    const existing = await this.repos.boardShares.getByBoard(boardId);
    if (!existing) return this.save(boardId, actorId, { enabled: true });
    return this.repos.boardShares.update(existing.id, { token: generateShareToken() });
  }

  /** Forgets the link entirely. Sharing again later starts from a new address. */
  async remove(boardId: EntityId): Promise<void> {
    const existing = await this.repos.boardShares.getByBoard(boardId);
    if (existing) await this.repos.boardShares.delete(existing.id);
  }

  /** What the public page can say before a password is typed. */
  async gate(token: string): Promise<BoardShareGate> {
    if (this.transport) return this.transport.gate(token);
    return gateShare(this.repos, token);
  }

  /** The board behind the link. Throws ShareAccessError when the link, the password or the sign-in does not hold up. */
  async load(token: string, password: string | null): Promise<PublicBoardPayload> {
    if (this.transport) return this.transport.load(token, password);
    // Local mode has one signed-in person and no service role: whoever is
    // reading is by definition inside the workspace.
    return loadSharedBoard(this.repos, token, password, { userId: "local", isWorkspaceMember: true });
  }

  private async nextPasswordHash(existing: ShareLike | null, password: string | null | undefined): Promise<string | null> {
    if (password === undefined) return existing?.passwordHash ?? null;
    if (password === null || password === "") return null;
    const salt = newSalt();
    return `${salt}:${await hashPassword(password, salt)}`;
  }
}

/**
 * Whether a link is live and whether it wants a password. A wrong token and a
 * switched-off one both come back closed, so the page can explain itself
 * without confirming which boards exist.
 */
export async function gateShare(repos: Repositories, token: string): Promise<BoardShareGate> {
  const share = isPlausibleShareToken(token) ? await repos.boardShares.getByToken(token) : null;
  return shareGate(share);
}

/** The same answer for either kind of link: is it live, does it want a password, who may read it. */
export function shareGate(share: ShareLike | null): BoardShareGate {
  const refusal = refuseShare(share, todayISO());
  if (refusal || !share) return { open: false, refusal: refusal ?? "unknown", needsPassword: false, access: "PUBLIC" };
  return { open: true, refusal: null, needsPassword: !!share.passwordHash, access: share.access };
}

/**
 * Everything a shared board needs, in one read.
 *
 * Used by the local provider directly and by the service-role route for
 * Supabase, so a visitor sees the same thing either way. It reads one board: the
 * items on it, their assets and updates, its recent history, and the people
 * those refer to.
 */
export async function loadSharedBoard(repos: Repositories, token: string, password: string | null, viewer: ShareViewer | null): Promise<PublicBoardPayload> {
  const { share, board } = await admitSharedBoard(repos, token, password, viewer);
  return readSharedBoard(repos, share, board);
}

/**
 * How a page that refreshes a shared link asks for it: with the revision of
 * what it holds, and a way to work out the current one. The link is checked in
 * full first (live, not expired, password, sign-in) and only then compared, so
 * a refresh never skips the checks; it only skips reading what has not moved.
 */
export interface ShareRevisionCheck {
  known: string | null;
  current(workspaceId: EntityId, share: Pick<BoardShare, "id" | "updatedAt" | "expiresAt" | "access">): Promise<string | null>;
}

/** The payload and its revision, or word that the one held is still current. */
export type ShareRefreshAnswer<T> = (T & { revision: string | null }) | { unchanged: true; revision: string };

/** The board behind the link, unless the revision the page holds is still the current one. */
export async function loadSharedBoardIfChanged(
  repos: Repositories,
  token: string,
  password: string | null,
  viewer: ShareViewer | null,
  revision: ShareRevisionCheck,
): Promise<ShareRefreshAnswer<PublicBoardPayload>> {
  const { share, board } = await admitSharedBoard(repos, token, password, viewer);
  // Read before the board, so a change committed while it is read is caught next time.
  const current = await revision.current(board.workspaceId, share);
  if (current !== null && current === revision.known) return { unchanged: true, revision: current };
  return { ...(await readSharedBoard(repos, share, board)), revision: current };
}

/** The link's checks, in order; the share and its board when they all hold. */
async function admitSharedBoard(repos: Repositories, token: string, password: string | null, viewer: ShareViewer | null): Promise<{ share: BoardShare; board: Board }> {
  const share = await resolveShare(repos, token);
  const board = await repos.boards.getById(share.boardId);
  checkShareAccess(share, viewer, board?.workspaceId);
  await checkSharePassword(share, password);
  if (!board) throw new NotFoundError("Board", share.boardId);
  // An archived board is out of use, and so is its link.
  if (board.archivedAt) throw new ShareAccessError("off", shareAccessMessage("off"));
  return { share, board };
}

async function readSharedBoard(repos: Repositories, share: BoardShare, board: Board): Promise<PublicBoardPayload> {
  const [workspace, groups, allColumns, items, allValues, assets, activities, users] = await Promise.all([
    repos.workspaces.getById(board.workspaceId),
    repos.boards.listGroups(board.id),
    repos.boards.listColumns(board.id),
    repos.items.listByBoard(board.id),
    repos.items.listValuesByBoard(board.id),
    repos.itemAssets.listByBoard(board.id),
    repos.activities.listByBoard(board.id, PUBLIC_ACTIVITY_LIMIT),
    repos.users.list(),
  ]);
  // A special column taken off the board does not travel, nor what it holds.
  const columns = shownColumns(allColumns);
  const columnIds = new Set(columns.map((c) => c.id));
  const values = allValues.filter((value) => columnIds.has(value.columnId));
  const itemIds = items.map((i) => i.id);
  const [allLinks, comments] = await Promise.all([repos.links.listByItems(itemIds), repos.comments.listByItems(itemIds)]);
  // A link to a task on another board would name something the visitor has no
  // right to see, so only links that stay inside this board travel.
  const onBoard = new Set(itemIds);
  const links = allLinks.filter((l) => onBoard.has(l.itemAId) && onBoard.has(l.itemBId));
  // The deliverables of archived tasks stay behind with their tasks.
  const shownAssets = assets.filter((asset) => onBoard.has(asset.itemId));
  const shownActivities = publicActivities(activities, onBoard, columns);

  return {
    board,
    groups,
    columns,
    items,
    values,
    links,
    assets: shownAssets,
    comments,
    activities: shownActivities,
    users: peopleOnBoard(users, { board, items, values, assets: shownAssets, comments, activities: shownActivities }),
    workspaceName: workspace?.name ?? "",
    expiresAt: share.expiresAt,
  };
}

/**
 * The people this board actually names, trimmed to what a card shows of them.
 *
 * The workspace's directory is nobody's business at the end of a public link,
 * so only those the board points at travel: its owner, whoever is in a person
 * cell, on an asset line, behind an update or in its history.
 */
export { peopleOnBoard };

function peopleOnBoard(
  users: User[],
  board: { board: Board; items: Item[]; values: ItemColumnValue[]; assets: ItemAsset[]; comments: Comment[]; activities: Activity[] },
): User[] {
  const named = new Set<EntityId>([board.board.ownerId]);
  for (const item of board.items) named.add(item.createdBy);
  for (const value of board.values) if (value.value.type === "PERSON") for (const id of value.value.userIds) named.add(id);
  for (const asset of board.assets) {
    named.add(asset.createdBy);
    for (const id of asset.assigneeIds) named.add(id);
  }
  for (const comment of board.comments) {
    named.add(comment.authorId);
    for (const id of comment.mentionUserIds) named.add(id);
  }
  for (const activity of board.activities) named.add(activity.actorId);
  return users.filter((u) => named.has(u.id)).map(toPublicUser);
}

/**
 * The history a link may show: about the tasks it serves, on columns it shows,
 * and naming nothing beyond the board. Archived and deleted tasks, links (which
 * name a task elsewhere), seat changes and changes to a column taken off the
 * board stay behind. Arrivals from and departures to another board stay behind
 * on a board's link; a task's own link keeps them (`boardMoves`), since where
 * the task has been (booked, allocated, moved on) is its story.
 */
export function publicActivities(activities: readonly Activity[], servedItemIds: ReadonlySet<EntityId>, columns: readonly Pick<BoardColumn, "name">[], options: { boardMoves?: boolean } = {}): Activity[] {
  const columnNames = new Set(columns.map((c) => c.name));
  return activities.filter((entry) => {
    if (entry.itemId && !servedItemIds.has(entry.itemId)) return false;
    switch (entry.eventType) {
      case "ITEM_LINKED":
      case "ITEM_UNLINKED":
      case "MEMBER_ADDED":
      case "MEMBER_REMOVED":
      case "ITEM_DELETED":
        return false;
      case "ITEM_MOVED":
        // A move between groups names groups of this board; any other names a board.
        return !!entry.metadata.toGroupName || !!options.boardMoves;
      case "ITEM_COLUMN_VALUE_UPDATED":
        return !entry.metadata.columnName || columnNames.has(entry.metadata.columnName);
      default:
        return true;
    }
  });
}

/** Finds the share a token names, if it is still serving. */
async function resolveShare(repos: Repositories, token: string): Promise<BoardShare> {
  const share = isPlausibleShareToken(token) ? await repos.boardShares.getByToken(token) : null;
  const refusal = refuseShare(share, todayISO());
  if (refusal || !share) throw new ShareAccessError(refusal ?? "unknown", shareAccessMessage(refusal ?? "unknown"));
  return share;
}

/** Throws unless the visitor typed the password the link was given, if it has one. */
export async function checkSharePassword(share: ShareLike, password: string | null): Promise<void> {
  if (!share.passwordHash) return;
  const [salt, expected] = share.passwordHash.split(":");
  const ok = !!salt && !!expected && !!password && (await verifyPassword(password, salt, expected));
  if (!ok) throw new ShareAccessError("password", shareAccessMessage("password"));
}
