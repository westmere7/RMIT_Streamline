import type { Board, EntityId, Item, ItemOpenings, ItemShare, PublicItemPayload } from "@/domain";
import { parseTaskLinkToken, refuseShare, taskLinkPath, taskLinkToken } from "@/domain";
import type { Repositories } from "@/data/repositories";
import { todayISO } from "@/lib/dates/dates";
import { routes } from "@/lib/routes";
import { ShareAccessError, shareAccessMessage } from "./board-share-service";
import { readPublicItem, type ItemShareService } from "./item-share-service";
import type { ItemOpeningsService } from "./item-openings-service";

/** Works out a task's signature. The server's uses a secret only it holds; the local demo's, one of its own. */
export type TaskLinkSigner = (itemId: EntityId) => Promise<string>;

/**
 * What a receipt link answers: the task, or, when the task's share asks for a
 * sign-in or a password, the share's own address, whose page asks for them.
 * Handing that address over gives nobody more than the receipt link already
 * did: the same share, behind the same checks.
 */
export type TaskLinkAnswer = PublicItemPayload | { handover: string };

/** The receipt address's messages, written for the requester. */
export const TASK_LINK_MESSAGES = {
  off: "Sharing is switched off for this request. Ask the team about it.",
  replaced: "This link has been replaced. Ask the team for the new one.",
} as const;

/** A receipt link whose share wants a sign-in or a password: its page asks for them. */
export class TaskLinkHandover extends Error {
  constructor(readonly path: string) {
    super("This request opens at its share link.");
    this.name = "TaskLinkHandover";
  }
}

/** How a visitor's browser asks for a task by its link on Supabase: the server checks the signature. */
export interface TaskLinkTransport {
  open(token: string): Promise<TaskLinkAnswer>;
  /** Where else the task opens for whoever is asking (its board, the portal). */
  openings(token: string): Promise<ItemOpenings>;
}

/**
 * The link a booking's receipt gives to its task (src/domain/booking/task-link.ts).
 *
 * The address is the task id and a signature of it, so it is the same whenever
 * it is worked out. What it opens is the task's share (0165): while that share
 * is on and says the receipt address may open it, by the same rules as the
 * share's own address. The booking made the share (on, for anyone); the task's
 * Share settings decide from then on. Archived is still that task; a task
 * deleted for good has nothing left to show.
 */
export class BookingTaskLinkService {
  private signer: TaskLinkSigner = localSigner;
  private where: ItemOpeningsService | null = null;
  private shares: Pick<ItemShareService, "shareForBooking"> | null = null;

  constructor(
    private readonly repos: Repositories,
    private readonly transport: TaskLinkTransport | null,
  ) {}

  /** The server's own signer, set where services run with the service role. */
  useSigner(signer: TaskLinkSigner): void {
    this.signer = signer;
  }

  useOpenings(openings: ItemOpeningsService): void {
    this.where = openings;
  }

  useShares(shares: Pick<ItemShareService, "shareForBooking">): void {
    this.shares = shares;
  }

  /** The task's link, as a path under the site. */
  async linkFor(itemId: EntityId, workspaceSlug: string): Promise<string> {
    return taskLinkPath(workspaceSlug, taskLinkToken(itemId, await this.signer(itemId)));
  }

  /** The task behind a link, read-only, or where its share asks to be opened. */
  async open(token: string): Promise<TaskLinkAnswer> {
    if (this.transport) return this.transport.open(token);
    try {
      const { item, board, share } = await this.admit(token);
      return await readPublicItem(this.repos, item, board, share.expiresAt);
    } catch (error) {
      if (error instanceof TaskLinkHandover) return { handover: error.path };
      throw error;
    }
  }

  /** Where else the task opens: on the server for the caller; in the local demo, for its one user. */
  async openings(token: string): Promise<ItemOpenings> {
    if (this.transport) return this.transport.openings(token);
    const { item, board } = await this.admit(token);
    if (!this.where) throw new Error("Item openings are not wired.");
    return this.where.for(item, board, async () => true);
  }

  /**
   * The link's checks, in order: the signature; a booked task that still
   * exists (archived is still that task); and its share, which must be on, not
   * past its end date, and still opened by the receipt address (New link
   * retires it). A share that wants a sign-in or a password hands over to its
   * own page. The task, its board and the share when they hold.
   */
  async admit(token: string): Promise<{ item: Item; board: Board; share: ItemShare }> {
    const parsed = parseTaskLinkToken(token);
    const unknown = () => new ShareAccessError("unknown", shareAccessMessage("unknown"));
    if (!parsed || !sameText(parsed.signature, await this.signer(parsed.itemId))) throw unknown();
    const item = await this.repos.items.getById(parsed.itemId);
    // Only a task booked through the form ever had such a link; archived is still that task.
    if (!item || !item.bookedVia || item.parentItemId) throw unknown();
    const board = await this.repos.boards.getById(item.boardId);
    if (!board) throw unknown();
    const share = await this.repos.itemShares.getByItem(item.id);
    // Never shared by its booking (the form gave no link), or stopped for good.
    if (!share) throw new ShareAccessError("off", TASK_LINK_MESSAGES.off);
    if (!share.receiptLink) throw new ShareAccessError("unknown", TASK_LINK_MESSAGES.replaced);
    const refusal = refuseShare(share, todayISO());
    if (refusal === "off") throw new ShareAccessError("off", TASK_LINK_MESSAGES.off);
    if (refusal) throw new ShareAccessError(refusal, shareAccessMessage(refusal));
    if (share.access === "PRIVATE" || share.passwordHash) throw new TaskLinkHandover(routes.itemShare(share.token));
    return { item, board, share };
  }

  /** Shares a booking's task as its receipt link promises (ItemShareService.shareForBooking). */
  async shareForBooking(itemId: EntityId, actorId: EntityId): Promise<void> {
    if (!this.shares) throw new Error("Item shares are not wired.");
    await this.shares.shareForBooking(itemId, actorId);
  }

  /** Whether the receipt address still opens this task's share, for the receipt and the Share dialog. */
  async receiptLinkOpen(itemId: EntityId): Promise<boolean> {
    return (await this.repos.itemShares.getByItem(itemId))?.receiptLink === true;
  }
}

/** Compared in constant time, so the signature cannot be found a character at a time. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** The local demo's signer: data in this browser only, so its secret is only the demo's. */
const LOCAL_SECRET = "streamline-local-demo-task-links";

async function localSigner(itemId: EntityId): Promise<string> {
  return hmacHex(LOCAL_SECRET, itemId);
}

/** HMAC-SHA256 as hex, cut to the link's length, with the platform's Web Crypto (browsers and Node). */
export async function hmacHex(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await globalThis.crypto.subtle.sign("HMAC", key, encoder.encode(message)));
  return [...signature].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
}
