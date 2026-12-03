import type { Board, DashboardShare, DashboardShareGate, DashboardSnapshot, EntityId, ISODate, PublicDashboardPayload, PublicDashboardResponse, ShareRefusal, User, WorkspaceDashboardResponse } from "@/domain";
import { generateShareToken, isPlausibleShareToken, publicDashboardSnapshot, refuseDashboardShare, viewerDashboardSnapshot } from "@/domain";
import type { Repositories } from "@/data/repositories";
import { NotFoundError } from "@/data/repositories";
import { hashPassword, newSalt, verifyPassword } from "@/lib/auth/password-hash";
import { todayISO } from "@/lib/dates/dates";
import { buildPermissionContext, canViewBoard, type PermissionContext } from "@/lib/permissions/permissions";
import { ShareAccessError } from "./board-share-service";
import { workloadOnly } from "./workload-snapshot";

/** What the Share dialog sends back. An absent field is left as it is. */
export interface DashboardShareSettings {
  enabled?: boolean;
  expiresAt?: ISODate | null;
  /** A new password, null to remove the one there is, or undefined to keep it. */
  password?: string | null;
}

/**
 * How a visitor's browser reaches the dashboard behind a link. Local mode reads
 * its own IndexedDB; with Supabase both calls go to /api/dashboard/<token>,
 * which does the same work with the service role.
 */
export interface PublicDashboardTransport {
  gate(token: string): Promise<DashboardShareGate>;
  /** `revision` is the one the page already holds; the answer may then be "unchanged". */
  load(token: string, password: string | null, revision: string | null): Promise<PublicDashboardResponse>;
  /**
   * The workspace's own dashboard for the signed-in reader, counted over every
   * board (src/server/workspace-dashboard.ts); with a focus, only that
   * person's or that team's tasks (the workload gauge on a profile or a team page).
   * `known` is the tag of the snapshot the page holds; when nothing has changed
   * since, the answer is "unchanged" and nothing is read.
   */
  loadWorkspace(workspaceSlug: string, focus?: SnapshotFocus, known?: string): Promise<WorkspaceDashboardResponse>;
}

/** A read cut down to one person's tasks or one team's, or null for the whole workspace. */
export type SnapshotFocus = { person: EntityId } | { team: EntityId } | null;

/**
 * The workspace dashboard: the read every chart is built from, and the public
 * link that lets people without an account see the same charts.
 *
 * The read is one snapshot across boards. A signed-in reader gets whatever
 * boards their session can see (RLS with Supabase, the caller's board list
 * locally); a visitor gets every active board through the service role, trimmed
 * by publicDashboardSnapshot. Nothing here writes on a visitor's behalf.
 */
export class DashboardService {
  constructor(
    private readonly repos: Repositories,
    private readonly transport: PublicDashboardTransport | null = null,
  ) {}

  /** The figures behind the dashboard for the given boards, read fresh. */
  async loadSnapshot(workspaceId: EntityId, boards: Board[]): Promise<DashboardSnapshot> {
    return loadDashboardSnapshot(this.repos, workspaceId, boards);
  }

  /**
   * The workspace's dashboard for one reader: every board counted, whoever is
   * reading, with nothing to read on the boards they cannot open (see
   * viewerDashboardSnapshot). With Supabase the reader's session cannot see
   * those boards, so the server reads them with the service role.
   */
  async loadForViewer(input: { workspaceId: EntityId; workspaceSlug: string; viewer: PermissionContext; focus?: SnapshotFocus; /** The snapshot this read already holds: handed back as it is when nothing has changed. */ previous?: DashboardSnapshot | null }): Promise<DashboardSnapshot> {
    if (!this.transport) return loadViewerDashboard(this.repos, input.workspaceId, input.viewer, input.focus ?? null);
    const previous = input.previous?.revision ? input.previous : null;
    const response = await this.transport.loadWorkspace(input.workspaceSlug, input.focus ?? null, previous?.revision ?? "");
    if (!("unchanged" in response)) return response;
    // Only an answer to the tag we sent can be "unchanged"; anything else is the server's mistake.
    if (!previous || response.revision !== previous.revision) throw new Error("The dashboard answered unchanged to a revision it was not given.");
    return previous;
  }

  /** The workspace's link, or null when it has never been shared. */
  async getShare(workspaceId: EntityId): Promise<DashboardShare | null> {
    return this.repos.dashboardShares.getByWorkspace(workspaceId);
  }

  /** Creates the link on first use and applies whatever the dialog changed. */
  async saveShare(workspaceId: EntityId, actorId: EntityId, settings: DashboardShareSettings): Promise<DashboardShare> {
    const existing = await this.repos.dashboardShares.getByWorkspace(workspaceId);
    const passwordHash = await this.nextPasswordHash(existing, settings.password);
    if (!existing) {
      return this.repos.dashboardShares.create({
        workspaceId,
        token: generateShareToken(),
        enabled: settings.enabled ?? true,
        expiresAt: settings.expiresAt ?? null,
        passwordHash,
        createdBy: actorId,
      });
    }
    return this.repos.dashboardShares.update(existing.id, {
      enabled: settings.enabled ?? existing.enabled,
      expiresAt: settings.expiresAt === undefined ? existing.expiresAt : settings.expiresAt,
      passwordHash,
    });
  }

  /** Issues a new token, which retires every copy of the old link. */
  async regenerateShare(workspaceId: EntityId, actorId: EntityId): Promise<DashboardShare> {
    const existing = await this.repos.dashboardShares.getByWorkspace(workspaceId);
    if (!existing) return this.saveShare(workspaceId, actorId, { enabled: true });
    return this.repos.dashboardShares.update(existing.id, { token: generateShareToken() });
  }

  /** Forgets the link entirely. Sharing again later starts from a new address. */
  async removeShare(workspaceId: EntityId): Promise<void> {
    const existing = await this.repos.dashboardShares.getByWorkspace(workspaceId);
    if (existing) await this.repos.dashboardShares.delete(existing.id);
  }

  /** What the public page can say before a password is typed. */
  async gate(token: string): Promise<DashboardShareGate> {
    if (this.transport) return this.transport.gate(token);
    return gateDashboardShare(this.repos, token);
  }

  /**
   * The dashboard behind the link. Throws ShareAccessError when the link or the
   * password does not hold up.
   *
   * Given the payload the page already shows, the server is asked whether the
   * workspace has changed since, and when it has not, that payload comes back
   * with only the link's expiry and the snapshot's time renewed. The snapshot
   * is still a new object, so figures that turn on the date (overdue, due this
   * week) are worked out again, as they were when every poll read everything.
   */
  async loadPublic(token: string, password: string | null, previous: PublicDashboardPayload | null = null): Promise<PublicDashboardPayload> {
    const known = previous?.revision ?? null;
    const response = this.transport ? await this.transport.load(token, password, known) : await loadSharedDashboard(this.repos, token, password);
    if (!("unchanged" in response)) return response;
    // Only an answer to the revision we sent can be "unchanged"; anything else is the server's mistake.
    if (!previous || response.revision !== known) throw new Error("The dashboard answered unchanged to a revision it was not given.");
    return { ...previous, expiresAt: response.expiresAt, revision: response.revision, snapshot: { ...previous.snapshot, generatedAt: new Date().toISOString() } };
  }

  private async nextPasswordHash(existing: DashboardShare | null, password: string | null | undefined): Promise<string | null> {
    if (password === undefined) return existing?.passwordHash ?? null;
    if (password === null || password === "") return null;
    const salt = newSalt();
    return `${salt}:${await hashPassword(password, salt)}`;
  }
}

/** Every board read, then trimmed for the reader. Where the server does the same, it passes a context built from the database. */
export async function loadViewerDashboard(repos: Repositories, workspaceId: EntityId, viewer: PermissionContext, focus: SnapshotFocus = null): Promise<DashboardSnapshot> {
  const boards = await repos.boards.listByWorkspace(workspaceId);
  const snapshot =
    focus && "person" in focus
      ? await loadPersonDashboardSnapshot(repos, workspaceId, boards, focus.person)
      : focus && "team" in focus
        ? await loadTeamDashboardSnapshot(repos, workspaceId, boards, focus.team)
        : await loadDashboardSnapshot(repos, workspaceId, boards);
  return viewerDashboardSnapshot(snapshot, new Set(snapshot.boards.filter((board) => canViewBoard(viewer, board)).map((board) => board.id)));
}

/**
 * Reads the boards' groups, columns, items, values and asset lines in parallel,
 * plus the links between those items and the people they name. One round of
 * requests per board; the boards a workspace has are few and the reads are
 * independent, so they all go at once.
 */
export async function loadDashboardSnapshot(repos: Repositories, workspaceId: EntityId, boards: Board[]): Promise<DashboardSnapshot> {
  // Bug reports are not the team's output, and the App development board is its members' alone.
  const active = boards.filter((b) => b.workspaceId === workspaceId && b.archivedAt === null && b.system !== "APP_DEVELOPMENT");
  const [workspace, teams, users, departments, perBoard] = await Promise.all([
    repos.workspaces.getById(workspaceId),
    repos.teams.listByWorkspace(workspaceId),
    repos.users.list(),
    // One row per department, and they are few. Worth a read of its own: it is
    // what lets a renamed department keep one line in a year comparison.
    repos.stakeholderPortals.listDepartments(workspaceId, { includeDisabled: true }),
    Promise.all(
      active.map(async (board) => {
        const [groups, columns, items, values, assets] = await Promise.all([
          repos.boards.listGroups(board.id),
          repos.boards.listColumns(board.id),
          // Archived work still happened: it is counted, and the archive is
          // where it is read back from. Values come by column, so they already
          // include the archived rows.
          repos.items.listByBoard(board.id, { includeArchived: true }),
          repos.items.listValuesByBoard(board.id),
          repos.itemAssets.listByBoard(board.id),
        ]);
        return { groups, columns, items, values, assets };
      }),
    ),
  ]);
  if (!workspace) throw new NotFoundError("Workspace", workspaceId);
  const items = perBoard.flatMap((b) => b.items);
  // One read for the workspace's links rather than a query per two hundred item ids: a
  // whole workspace's ids do not fit in a request URL.
  const onBoards = new Set(items.map((i) => i.id));
  const [allLinks, allChanges] = await Promise.all([repos.links.listByWorkspace(workspaceId), repos.activities.listStatusChanges(workspaceId)]);
  const links = allLinks.filter((l) => onBoards.has(l.itemAId) && onBoards.has(l.itemBId));
  // Only the tasks on these boards: the App development board's bug tickets change status too.
  const statusChanges = allChanges.filter((c) => onBoards.has(c.itemId));
  return {
    workspace: { id: workspace.id, name: workspace.name, slug: workspace.slug, assetRates: workspace.assetRates ?? null, workTypes: workspace.workTypes ?? null },
    teams: teams.filter((t) => t.archivedAt === null),
    departments,
    boards: active,
    groups: perBoard.flatMap((b) => b.groups),
    columns: perBoard.flatMap((b) => b.columns),
    items,
    values: perBoard.flatMap((b) => b.values),
    assets: perBoard.flatMap((b) => b.assets),
    links,
    statusChanges,
    users: peopleInSnapshot(users, { boards: active, items, values: perBoard.flatMap((b) => b.values), assets: perBoard.flatMap((b) => b.assets) }),
    generatedAt: new Date().toISOString(),
  };
}

/**
 * The snapshot cut down to one person's tasks: the items any person cell, or
 * any asset line, names them on, with those items' cells and deliverables and the boards' columns.
 * Read the same way as the whole one and fed to the same analytics, so the
 * profile's and the hover card's workload gauge match the dashboard's for that
 * person, at a fraction of the read (the whole workspace runs to megabytes).
 * Status history and departments are left out: the gauge reads neither.
 */
export async function loadPersonDashboardSnapshot(repos: Repositories, workspaceId: EntityId, boards: Board[], userId: EntityId): Promise<DashboardSnapshot> {
  const active = boards.filter((b) => b.workspaceId === workspaceId && b.archivedAt === null && b.system !== "APP_DEVELOPMENT");
  const ids = active.map((b) => b.id);
  // Their tasks, and the tasks where only an asset line is theirs: the gauge counts each line for its own people.
  const [named, lines] = active.length ? await Promise.all([repos.items.listValuesNamingUser(ids, userId, { direct: true }), repos.itemAssets.listAssignedTo(ids, userId)]) : [[], []];
  return loadItemsDashboardSnapshot(repos, workspaceId, active, [...named.map((v) => v.itemId), ...lines.map((l) => l.itemId)]);
}

/**
 * The snapshot cut down to one team: every task on its boards and every task
 * its people are on anywhere, read the same way as the whole one, so the team page's workload gauge matches the
 * dashboard's card for that team.
 */
export async function loadTeamDashboardSnapshot(repos: Repositories, workspaceId: EntityId, boards: Board[], teamId: EntityId): Promise<DashboardSnapshot> {
  const active = boards.filter((b) => b.workspaceId === workspaceId && b.archivedAt === null && b.system !== "APP_DEVELOPMENT");
  const theirs = active.filter((b) => b.teamId === teamId);
  const ids = active.map((b) => b.id);
  // The team's boards, and wherever its people have work: a team's gauge counts work by the people doing it.
  const people = (await repos.teams.listMembersByWorkspace(workspaceId)).filter((m) => m.teamId === teamId).map((m) => m.userId);
  const [items, named, lines] = await Promise.all([
    Promise.all(theirs.map((b) => repos.items.listByBoard(b.id, { includeArchived: true }))).then((all) => all.flat()),
    Promise.all(people.map((userId) => repos.items.listValuesNamingUser(ids, userId, { direct: true }))).then((all) => all.flat()),
    Promise.all(people.map((userId) => repos.itemAssets.listAssignedTo(ids, userId))).then((all) => all.flat()),
  ]);
  return loadItemsDashboardSnapshot(repos, workspaceId, active, [...items.map((i) => i.id), ...named.map((v) => v.itemId), ...lines.map((l) => l.itemId)]);
}

/**
 * These items, and every copy linked to one, with their cells, deliverables
 * and boards: the whole read folds a linked set into one task (its earliest
 * live team copy, with every copy's deliverables and people), and a cut-down
 * read has to fold it the same way to give the same figures.
 */
async function loadItemsDashboardSnapshot(repos: Repositories, workspaceId: EntityId, active: Board[], seed: EntityId[]): Promise<DashboardSnapshot> {
  const [workspace, teams, allLinks] = await Promise.all([repos.workspaces.getById(workspaceId), repos.teams.listByWorkspace(workspaceId), seed.length ? repos.links.listByWorkspace(workspaceId) : Promise.resolve([])]);
  if (!workspace) throw new NotFoundError("Workspace", workspaceId);
  const itemIds = linkedClosure(new Set(seed), allLinks);
  const [items, values, assets] = itemIds.length
    ? await Promise.all([repos.items.listByIds(itemIds), repos.items.listValuesByItems(itemIds), repos.itemAssets.listByItems(itemIds)])
    : [[], [], []];
  const onBoards = new Set(active.map((b) => b.id));
  const mine = items.filter((i) => onBoards.has(i.boardId));
  const touched = active.filter((b) => mine.some((i) => i.boardId === b.id));
  const perBoard = await Promise.all(touched.map(async (board) => ({ groups: await repos.boards.listGroups(board.id), columns: await repos.boards.listColumns(board.id) })));
  const ids = new Set(mine.map((i) => i.id));
  const links = allLinks.filter((l) => ids.has(l.itemAId) && ids.has(l.itemBId));
  // Read only for the workload: what it doesn't read stays on the server (workloadOnly).
  return workloadOnly({
    workspace: { id: workspace.id, name: workspace.name, slug: workspace.slug, assetRates: workspace.assetRates ?? null, workTypes: workspace.workTypes ?? null },
    teams: teams.filter((t) => t.archivedAt === null),
    departments: [],
    boards: touched,
    groups: perBoard.flatMap((b) => b.groups),
    columns: perBoard.flatMap((b) => b.columns),
    items: mine,
    values: values.filter((v) => ids.has(v.itemId)),
    assets: assets.filter((a) => ids.has(a.itemId)),
    links,
    statusChanges: [],
    users: [],
    generatedAt: new Date().toISOString(),
  }, todayISO());
}

/** These items and every item linked to them, directly or through another. */
function linkedClosure(start: ReadonlySet<EntityId>, links: readonly { itemAId: EntityId; itemBId: EntityId }[]): EntityId[] {
  const next = new Map<EntityId, EntityId[]>();
  for (const l of links) {
    next.set(l.itemAId, [...(next.get(l.itemAId) ?? []), l.itemBId]);
    next.set(l.itemBId, [...(next.get(l.itemBId) ?? []), l.itemAId]);
  }
  const seen = new Set(start);
  const queue = [...start];
  while (queue.length) {
    for (const id of next.get(queue.pop()!) ?? []) {
      if (seen.has(id)) continue;
      seen.add(id);
      queue.push(id);
    }
  }
  return [...seen];
}

/** Only the people the boards actually name travel with the snapshot. */
function peopleInSnapshot(users: User[], scope: Pick<DashboardSnapshot, "boards" | "items" | "values" | "assets">): User[] {
  const named = new Set<string>();
  for (const board of scope.boards) named.add(board.ownerId);
  for (const item of scope.items) named.add(item.createdBy);
  for (const value of scope.values) if (value.value.type === "PERSON") for (const id of value.value.userIds) named.add(id);
  for (const asset of scope.assets) for (const id of asset.assigneeIds) named.add(id);
  return users.filter((u) => named.has(u.id));
}

/** Whether a link is live and whether it wants a password. Says nothing about the workspace. */
export async function gateDashboardShare(repos: Repositories, token: string): Promise<DashboardShareGate> {
  const share = isPlausibleShareToken(token) ? await repos.dashboardShares.getByToken(token) : null;
  const refusal = refuseDashboardShare(share, todayISO());
  if (refusal || !share) return { open: false, refusal: refusal ?? "unknown", needsPassword: false, access: "PUBLIC" };
  // The dashboard's link is only ever handed outside; there is no private mode to choose.
  return { open: true, refusal: null, needsPassword: !!share.passwordHash, access: "PUBLIC" };
}

/**
 * How the server knows whether a page's copy is current: the workspace's
 * revision (migration 0109) and the one the page sent. The local provider has
 * neither, and always reads everything.
 */
export interface DashboardRevisionCheck {
  /** The revision the page holds, if any. */
  known: string | null;
  /** The workspace's current revision, or null when it cannot be read (then everything is read). */
  current: (workspaceId: EntityId) => Promise<string | null>;
}

/**
 * Everything the public dashboard needs, in one read: the snapshot over every
 * active board of the workspace, trimmed of anything personal. Used by the local
 * provider directly and by the service-role route for Supabase.
 *
 * With a revision check, the link and the password are checked as always, then
 * the revision is read *before* the data: a change committed after it is read
 * shows up as a newer revision on the next poll, never as a missed one. When
 * the page already holds that revision, nothing else is read.
 */
export async function loadSharedDashboard(repos: Repositories, token: string, password: string | null): Promise<PublicDashboardPayload>;
export async function loadSharedDashboard(repos: Repositories, token: string, password: string | null, check: DashboardRevisionCheck): Promise<PublicDashboardResponse>;
export async function loadSharedDashboard(repos: Repositories, token: string, password: string | null, check?: DashboardRevisionCheck): Promise<PublicDashboardResponse> {
  const share = isPlausibleShareToken(token) ? await repos.dashboardShares.getByToken(token) : null;
  const refusal = refuseDashboardShare(share, todayISO());
  if (refusal || !share) throw new ShareAccessError(refusal ?? "unknown", refusalMessage(refusal ?? "unknown"));
  if (share.passwordHash) {
    const [salt, hash] = share.passwordHash.split(":");
    const ok = password !== null && !!salt && !!hash && (await verifyPassword(password, salt, hash));
    if (!ok) throw new ShareAccessError("password", "That password is not right.");
  }
  const revision = check ? await check.current(share.workspaceId) : null;
  if (revision !== null && revision === check?.known) return { unchanged: true, revision, expiresAt: share.expiresAt };
  const boards = await repos.boards.listByWorkspace(share.workspaceId);
  const snapshot = await loadDashboardSnapshot(repos, share.workspaceId, boards);
  return { snapshot: publicDashboardSnapshot(viewerDashboardSnapshot(snapshot, boardsOpenToEveryone(snapshot))), expiresAt: share.expiresAt, revision };
}

/**
 * The boards any member of the workspace can open, with no team and no seat.
 * A visitor on the public link reads those by name; private boards, boards a
 * team keeps to itself and Task Allocation are counted without naming a thing.
 */
function boardsOpenToEveryone(snapshot: DashboardSnapshot): Set<EntityId> {
  const anyMember = buildPermissionContext({ userId: "public", workspaceMembers: [], teamMembers: [], boardMembers: [], teams: snapshot.teams });
  const ctx = { ...anyMember, workspaceRole: "MEMBER" as const };
  return new Set(snapshot.boards.filter((board) => !board.system && canViewBoard(ctx, board)).map((board) => board.id));
}

/** The dashboard link is public-only, so "signin" never reaches here. */
function refusalMessage(reason: ShareRefusal): string {
  switch (reason) {
    case "off":
      return "Sharing has been turned off for this dashboard. Ask whoever sent you the link to turn it back on.";
    case "expired":
      return "This link has expired. Ask whoever sent it for a new one.";
    default:
      return "This link does not open anything. Check you copied all of it, or ask whoever sent it for a new one.";
  }
}
