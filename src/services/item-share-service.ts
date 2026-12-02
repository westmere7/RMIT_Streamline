import type { Board, BoardShareGate, EntityId, Item, ItemOpenings, ItemShare, PublicItemPayload } from "@/domain";
import { generateShareToken, isPlausibleShareToken, refuseShare, shownColumns, toPublicUser, type ShareLike } from "@/domain";
import type { Repositories } from "@/data/repositories";
import { NotFoundError } from "@/data/repositories";
import { hashPassword, newSalt } from "@/lib/auth/password-hash";
import { todayISO } from "@/lib/dates/dates";
import type { ItemOpeningsService } from "./item-openings-service";
import { extractMentions } from "./mention-audience";
import {
  checkShareAccess,
  checkSharePassword,
  publicActivities,
  shareAccessMessage,
  ShareAccessError,
  shareGate,
  type ShareRefreshAnswer,
  type ShareRevisionCheck,
  type ShareSettings,
  type ShareViewer,
} from "./board-share-service";

/** How much of the task's history travels with it. */
const ITEM_ACTIVITY_LIMIT = 100;

/**
 * How a visitor's browser reaches the task behind a link. Local mode reads its
 * own IndexedDB; with Supabase both calls go to /api/share/item/<token>.
 */
export interface PublicItemTransport {
  gate(token: string): Promise<BoardShareGate>;
  load(token: string, password: string | null): Promise<PublicItemPayload>;
  /** Where else the task opens for whoever is asking (its board, the portal). */
  openings(token: string, password: string | null): Promise<ItemOpenings>;
}

/** The local demo's visitor: whoever is using this browser, who is in every workspace it holds. */
const LOCAL_VIEWER = { userId: "local", isWorkspaceMember: true };

/**
 * Sharing one task by link.
 *
 * The same door as a board's link — off/on, an expiry, a password, and either
 * the whole internet or signed-in members of the workspace — around a much
 * smaller room: this task, its subitems, the columns that describe it, its
 * assets, its updates and its history. Nothing else from the board travels, so
 * a link to one brief cannot be walked back into the board it came from.
 */
export class ItemShareService {
  private where: ItemOpeningsService | null = null;

  constructor(
    private readonly repos: Repositories,
    private readonly transport: PublicItemTransport | null = null,
  ) {}

  useOpenings(openings: ItemOpeningsService): void {
    this.where = openings;
  }

  /** The task's link, or null when it has never been shared. */
  async get(itemId: EntityId): Promise<ItemShare | null> {
    return this.repos.itemShares.getByItem(itemId);
  }

  /** Creates the link on first use and applies whatever the dialog changed. */
  async save(itemId: EntityId, actorId: EntityId, settings: ShareSettings): Promise<ItemShare> {
    const existing = await this.repos.itemShares.getByItem(itemId);
    const passwordHash = await nextPasswordHash(existing, settings.password);
    if (!existing) {
      return this.repos.itemShares.create({
        itemId,
        token: generateShareToken(),
        enabled: settings.enabled ?? true,
        expiresAt: settings.expiresAt ?? null,
        passwordHash,
        access: settings.access ?? "PRIVATE",
        createdBy: actorId,
      });
    }
    return this.repos.itemShares.update(existing.id, {
      enabled: settings.enabled ?? existing.enabled,
      expiresAt: settings.expiresAt === undefined ? existing.expiresAt : settings.expiresAt,
      passwordHash,
      access: settings.access ?? existing.access,
    });
  }

  /**
   * Issues a new token, which retires every copy of the old link: the booking
   * receipt's address included, which then says it was replaced.
   */
  async regenerate(itemId: EntityId, actorId: EntityId): Promise<ItemShare> {
    const existing = await this.repos.itemShares.getByItem(itemId);
    if (!existing) return this.save(itemId, actorId, { enabled: true });
    return this.repos.itemShares.update(existing.id, { token: generateShareToken(), ...(existing.receiptLink ? { receiptLink: false } : {}) });
  }

  /**
   * Stops sharing. A link of the dialog's own is forgotten, and sharing again
   * starts from a new address. One the booking receipt opens is switched off
   * instead, so switching it back on opens the requester's link again.
   */
  async remove(itemId: EntityId): Promise<ItemShare | null> {
    const existing = await this.repos.itemShares.getByItem(itemId);
    if (!existing) return null;
    if (existing.receiptLink) return this.repos.itemShares.update(existing.id, { enabled: false });
    await this.repos.itemShares.delete(existing.id);
    return null;
  }

  /**
   * A booking's task, shared as its receipt link promises: on, for anyone, no
   * end date, no password. A task shared before keeps its settings and takes
   * the receipt's address with it. From here the task's Share settings decide.
   */
  async shareForBooking(itemId: EntityId, actorId: EntityId): Promise<ItemShare> {
    const existing = await this.repos.itemShares.getByItem(itemId);
    if (existing) return existing.receiptLink ? existing : this.repos.itemShares.update(existing.id, { receiptLink: true });
    return this.repos.itemShares.create({ itemId, token: generateShareToken(), enabled: true, expiresAt: null, passwordHash: null, access: "PUBLIC", createdBy: actorId, fromBooking: true, receiptLink: true });
  }

  /**
   * Switches off sharing on these tasks where their booking receipt still opens
   * it, for a form that stops giving task links. Only the shares the reader may
   * change are touched. How many were switched off.
   */
  async switchOffReceiptLinks(itemIds: readonly EntityId[]): Promise<number> {
    const open = (await this.repos.itemShares.listByItems(itemIds)).filter((share) => share.receiptLink && share.enabled);
    for (const share of open) await this.repos.itemShares.update(share.id, { enabled: false });
    return open.length;
  }

  async gate(token: string): Promise<BoardShareGate> {
    if (this.transport) return this.transport.gate(token);
    return gateItemShare(this.repos, token);
  }

  async load(token: string, password: string | null): Promise<PublicItemPayload> {
    if (this.transport) return this.transport.load(token, password);
    return loadSharedItem(this.repos, token, password, LOCAL_VIEWER);
  }

  /** Where else the task opens: on the server for the caller; in the local demo, for its one user. */
  async openings(token: string, password: string | null): Promise<ItemOpenings> {
    if (this.transport) return this.transport.openings(token, password);
    const { item, board } = await admitSharedItem(this.repos, token, password, LOCAL_VIEWER);
    if (!this.where) throw new Error("Item openings are not wired.");
    return this.where.for(item, board, async () => true);
  }
}

async function nextPasswordHash(existing: ShareLike | null, password: string | null | undefined): Promise<string | null> {
  if (password === undefined) return existing?.passwordHash ?? null;
  if (password === null || password === "") return null;
  const salt = newSalt();
  return `${salt}:${await hashPassword(password, salt)}`;
}

/** Whether a task's link is live, and what it wants before it opens. */
export async function gateItemShare(repos: Repositories, token: string): Promise<BoardShareGate> {
  const share = isPlausibleShareToken(token) ? await repos.itemShares.getByToken(token) : null;
  return shareGate(share);
}

/**
 * One task, in the shape the board's own components read.
 *
 * The payload looks like a board's — the shared page renders it with the item
 * panel — but holds only this task and its subitems, so nothing else on the
 * board can be reached from it. The columns come along because they are what
 * the panel shows; the groups, because an item belongs to one.
 */
export async function loadSharedItem(repos: Repositories, token: string, password: string | null, viewer: ShareViewer | null): Promise<PublicItemPayload> {
  const { share, item, board } = await admitSharedItem(repos, token, password, viewer);
  return readPublicItem(repos, item, board, share.expiresAt);
}

/** The task behind the link, unless the revision the page holds is still the current one (see loadSharedBoardIfChanged). */
export async function loadSharedItemIfChanged(
  repos: Repositories,
  token: string,
  password: string | null,
  viewer: ShareViewer | null,
  revision: ShareRevisionCheck,
): Promise<ShareRefreshAnswer<PublicItemPayload>> {
  const { share, item, board } = await admitSharedItem(repos, token, password, viewer);
  const current = await revision.current(board.workspaceId, share);
  if (current !== null && current === revision.known) return { unchanged: true, revision: current };
  return { ...(await readPublicItem(repos, item, board, share.expiresAt)), revision: current };
}

/** The link's checks, in order, and the task still being on its board; the share, task and board when they hold. */
export async function admitSharedItem(repos: Repositories, token: string, password: string | null, viewer: ShareViewer | null): Promise<{ share: ItemShare; item: Item; board: Board }> {
  const share = isPlausibleShareToken(token) ? await repos.itemShares.getByToken(token) : null;
  const refusal = refuseShare(share, todayISO());
  if (refusal || !share) throw new ShareAccessError(refusal ?? "unknown", shareAccessMessage(refusal ?? "unknown"));
  const item = await repos.items.getById(share.itemId);
  const board = item ? await repos.boards.getById(item.boardId) : null;
  checkShareAccess(share, viewer, board?.workspaceId);
  await checkSharePassword(share, password);

  if (!item || item.archivedAt !== null) throw new ShareAccessError("unknown", shareAccessMessage("unknown"));
  if (!board) throw new NotFoundError("Board", item.boardId);
  // A subitem goes where its task goes: archived with it, and out of use on an archived board.
  const parent = item.parentItemId ? await repos.items.getById(item.parentItemId) : null;
  if (board.archivedAt || (item.parentItemId && (!parent || parent.archivedAt !== null))) throw new ShareAccessError("off", shareAccessMessage("off"));
  return { share, item, board };
}

/**
 * One task as a visitor reads it: the task, its subitems, values, deliverables,
 * updates and a trimmed history, and nothing else on its board. Shared by a
 * task's share link and a booking's own task link (booking-task-link-service).
 */
export async function readPublicItem(repos: Repositories, item: Item, board: Board, expiresAt: string | null): Promise<PublicItemPayload> {
  const [workspace, groups, allColumns, boardItems, assets, activities, users] = await Promise.all([
    repos.workspaces.getById(board.workspaceId),
    repos.boards.listGroups(board.id),
    repos.boards.listColumns(board.id),
    repos.items.listByBoard(board.id),
    repos.itemAssets.listByBoard(board.id),
    repos.activities.listByItem(item.id),
    repos.users.list(),
  ]);
  // A special column taken off the board does not travel, nor what it holds.
  const columns = shownColumns(allColumns);
  const columnIds = new Set(columns.map((c) => c.id));

  // The task and whatever hangs off it; nothing beside it on the board.
  // The task itself as it was handed in: a board's list leaves archived tasks
  // out, and a booking's task link opens one that has been archived.
  const items = [item, ...boardItems.filter((candidate) => candidate.id !== item.id && candidate.parentItemId === item.id)];
  const itemIds = new Set(items.map((i) => i.id));
  const [values, comments] = await Promise.all([repos.items.listValuesByBoard(board.id), repos.comments.listByItems([...itemIds])]);

  const shownAssets = assets.filter((asset) => itemIds.has(asset.itemId));
  const named = new Set<EntityId>([board.ownerId, item.createdBy]);
  for (const one of items) named.add(one.createdBy);
  for (const value of values) if (itemIds.has(value.itemId) && value.value.type === "PERSON") for (const id of value.value.userIds) named.add(id);
  for (const asset of shownAssets) {
    named.add(asset.createdBy);
    for (const id of asset.assigneeIds) named.add(id);
  }
  // Only the people an update names by name. A stored audience also holds
  // everyone "@all" or "@board" reached, and handing those to a link holder
  // would hand over the workspace's directory.
  const shownComments = comments.map((comment) => {
    const named_ = new Set(extractMentions(comment.body, users));
    return { ...comment, mentionUserIds: comment.mentionUserIds.filter((id) => named_.has(id)) };
  });
  for (const comment of shownComments) {
    named.add(comment.authorId);
    for (const id of comment.mentionUserIds) named.add(id);
  }
  // Every step of the task's own story, moves between boards included (its journey reads them).
  const shownActivities = publicActivities(activities, itemIds, columns, { boardMoves: true }).slice(0, ITEM_ACTIVITY_LIMIT);
  for (const entry of shownActivities) named.add(entry.actorId);

  return {
    itemId: item.id,
    board,
    groups,
    columns,
    items,
    values: values.filter((value) => itemIds.has(value.itemId) && columnIds.has(value.columnId)),
    // A link to another task would name something the visitor cannot see.
    links: [],
    assets: shownAssets,
    comments: shownComments,
    activities: shownActivities,
    users: users.filter((u) => named.has(u.id)).map(toPublicUser),
    workspaceName: workspace?.name ?? "",
    expiresAt,
  };
}
