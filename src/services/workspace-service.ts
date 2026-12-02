import type {
  Board,
  BoardColumn,
  ColumnType,
  CompleteOnboardingInput,
  EntityId,
  InvitationPreview,
  InviteMemberInput,
  SelfJoinInput,
  SelfJoinPreview,
  Team,
  TeamInput,
  TeamMember,
  TeamRole,
  User,
  Workspace,
  WorkspaceInvitation,
  WorkspaceMember,
  WorkspaceRole,
} from "@/domain";
import { INTAKE_GROUP_NAME, MAX_WORKSPACE_DESCRIPTION, defaultSettingsFor, generateBookingKey, generateInvitationToken, invitationStatus, isSystemColumnType, roundToHalfHour, suggestTicketPrefix, workHoursProblem } from "@/domain";
import type { InviteResult, Repositories } from "@/data/repositories";
import { NotFoundError } from "@/data/repositories";
import { slugify, uniqueSlug } from "@/lib/slug";
import { taskAllocationColumns } from "./booking-service";
import { backfillAssetsRecap, isAssetColumn } from "./item-asset-service";

/** The Admin team and its Task Allocation board, as the app creates them. */
export const SYSTEM_TEAM = { name: "Admin", description: "Task allocation and workspace administration.", color: "navy", icon: "shield-check" } as const;
export const SYSTEM_BOARD = { name: "Task Allocation", description: "Every task booked through the form lands here until a manager places it with a team.", color: "red", icon: "inbox" } as const;
export const SYSTEM_BOARD_GROUPS = [
  { name: INTAKE_GROUP_NAME, color: "red" },
  { name: "Allocated", color: "blue" },
  { name: "Closed", color: "gray" },
] as const;

export interface SystemEntities {
  workspace: Workspace;
  team: Team;
  board: Board;
}

export interface WorkspaceContext {
  workspace: Workspace;
  members: WorkspaceMember[];
  users: User[];
  teams: Team[];
  teamMembers: TeamMember[];
}

/** What a workspace address may be: lower-case letters, digits and dashes, 2 to 40 of them. */
export const WORKSPACE_SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])$/;

/**
 * Addresses no workspace may take: the workspace's portal and booking form live
 * at /<address>/portal and /<address>/booking, so an address must never be one
 * of the app's own top-level paths.
 */
export const RESERVED_WORKSPACE_SLUGS: ReadonlySet<string> = new Set([
  "api", "app", "admin", "book", "booking", "dashboard", "design-kit", "invite", "join", "login", "logout", "portal", "settings", "share", "static", "workspace", "workspaces",
]);

export interface NewWorkspaceInput {
  name: string;
  /** The address (/workspace/<slug>). Made from the name when left out. */
  slug?: string | null;
}

export class WorkspaceService {
  /**
   * What else a new workspace is given, set by `createServices`: the shared
   * departments, which live with the lists. Kept as a hook so this service
   * does not have to know about lists or portals.
   */
  private onCreated: ((workspaceId: EntityId, fromWorkspaceId: EntityId | null) => Promise<void>) | null = null;

  constructor(private readonly repos: Repositories) {}

  whenCreated(hook: (workspaceId: EntityId, fromWorkspaceId: EntityId | null) => Promise<void>): void {
    this.onCreated = hook;
  }

  async getWorkspaceBySlug(slug: string, options?: { keys?: boolean }): Promise<Workspace | null> {
    return this.repos.workspaces.getBySlug(slug, options);
  }

  /**
   * The workspaces this person can open: where their seat is active, by name.
   * A workspace they were deactivated in, or have not finished joining, is not
   * one they can go to.
   */
  async listWorkspacesForUser(userId: EntityId): Promise<Workspace[]> {
    const memberships = (await this.repos.workspaces.listMembershipsForUser(userId)).filter((m) => m.status === "ACTIVE");
    const workspaces = await Promise.all(memberships.map((m) => this.repos.workspaces.getById(m.workspaceId)));
    return workspaces.filter((w): w is Workspace => w !== null).sort((a, b) => a.name.localeCompare(b.name));
  }

  // ---- Workspaces and Owners -------------------------------------------------

  /** The Owners' user ids. */
  async listOwners(): Promise<EntityId[]> {
    return this.repos.workspaces.listOwners();
  }

  private async requireOwner(actorId: EntityId, doing: string): Promise<void> {
    if (!(await this.repos.workspaces.listOwners()).includes(actorId)) throw new Error(`Only Owners can ${doing}.`);
  }

  /**
   * A new workspace, with everything a workspace starts with: every Owner in
   * it, the shared departments, its Admin team and Task Allocation board, and
   * a booking link. Everything else in it starts empty and is its own.
   */
  async createWorkspace(input: NewWorkspaceInput, actorId: EntityId, fromWorkspaceId: EntityId | null = null): Promise<Workspace> {
    await this.requireOwner(actorId, "create workspaces");
    const name = input.name.trim();
    if (!name) throw new Error("Name the workspace");
    if (name.length > 60) throw new Error("Keep the name to 60 characters");
    const existing = await this.repos.workspaces.list();
    const taken = new Set([...existing.map((w) => w.slug), ...RESERVED_WORKSPACE_SLUGS]);
    let slug: string;
    if (input.slug?.trim()) {
      slug = input.slug.trim().toLowerCase();
      if (!WORKSPACE_SLUG_PATTERN.test(slug)) throw new Error("The address takes 2 to 40 lower-case letters, digits and dashes");
      if (RESERVED_WORKSPACE_SLUGS.has(slug)) throw new Error(`"${slug}" is one of the app's own addresses. Pick another.`);
      if (taken.has(slug) || (await this.repos.workspaces.getBySlug(slug))) throw new Error(`A workspace already uses the address "${slug}"`);
    } else {
      // Room for the "-2" a taken address gets, inside the 40 the address allows.
      slug = uniqueSlug(slugify(name).slice(0, 36).replace(/-+$/, "") || "workspace", taken);
      if (slug.length < 2) slug = `${slug}-ws`;
    }
    const workspace = await this.repos.workspaces.create({ name, slug });
    // Its own ticket series, under a prefix no other workspace wears.
    await this.repos.workspaces.update(workspace.id, { ticketPrefix: suggestTicketPrefix(name, existing.map((w) => w.ticketPrefix)) });
    await this.onCreated?.(workspace.id, fromWorkspaceId);
    await this.ensureSystemEntities(workspace.id, actorId);
    return (await this.repos.workspaces.getById(workspace.id)) ?? workspace;
  }

  /**
   * Deletes a workspace and everything in it, for good. The name has to be
   * typed back, and the last workspace cannot go.
   */
  async deleteWorkspace(workspaceId: EntityId, actorId: EntityId, typedName: string): Promise<void> {
    await this.requireOwner(actorId, "delete workspaces");
    const workspace = await this.repos.workspaces.getById(workspaceId);
    if (!workspace) throw new NotFoundError("Workspace", workspaceId);
    if (typedName.trim() !== workspace.name.trim()) throw new Error("Type the workspace's name exactly to delete it");
    await this.repos.workspaces.delete(workspaceId, typedName);
  }

  /**
   * Removes a person completely: their account, in every workspace. Their
   * history goes (updates, reactions, activity, messages, notifications, seats);
   * their work stays, handed to `actorId` (tasks, boards, deliverables and the
   * rest). An Owner removes anyone but an Owner; an admin only somebody whose
   * every seat is in this workspace. Their name has to be typed back. With
   * Supabase the server does it, after a snapshot, and checks all of this again.
   */
  async removePerson(workspaceId: EntityId, userId: EntityId, actorId: EntityId, typedName: string): Promise<void> {
    if (userId === actorId) throw new Error("You cannot remove yourself.");
    const owners = await this.repos.workspaces.listOwners();
    if (owners.includes(userId)) throw new Error("This person is an Owner. Remove them as an Owner first.");
    const actorSeat = (await this.repos.workspaces.listMembers(workspaceId)).find((m) => m.userId === actorId && m.status === "ACTIVE");
    if (!owners.includes(actorId) && actorSeat?.role !== "ADMIN") throw new Error("Only admins and Owners can remove people.");
    await this.repos.workspaces.removePerson({ workspaceId, userId, handTo: actorId, confirmName: typedName });
  }

  /**
   * Takes somebody out of this workspace only: their seat, teams and board
   * places here go, boards they own here pass to `actorId`, and their other
   * workspaces are untouched. Their tasks and history here stay, so adding them
   * back shows them on their tasks again. Only for someone active in another
   * workspace; otherwise it is Deactivate or Remove completely.
   */
  async removeFromWorkspace(workspaceId: EntityId, userId: EntityId, actorId: EntityId): Promise<void> {
    if (userId === actorId) throw new Error("You cannot remove yourself.");
    await this.repos.workspaces.removeSeat({ workspaceId, userId, handTo: actorId });
  }

  /** Makes someone an Owner. They must have finished joining, and they are seated as OWNER in every workspace. */
  async grantOwner(userId: EntityId, actorId: EntityId): Promise<void> {
    await this.requireOwner(actorId, "make Owners");
    await this.repos.workspaces.addOwner(userId, actorId);
  }

  /** Unmakes an Owner. They stay in every workspace as a member, and each workspace's admins go on from there. */
  async revokeOwner(userId: EntityId, actorId: EntityId): Promise<void> {
    await this.requireOwner(actorId, "remove Owners");
    await this.repos.workspaces.removeOwner(userId);
  }

  /**
   * Gives somebody who already has an account access to this workspace: one
   * person, one account, across every workspace. They must have finished
   * joining somewhere; somebody still pending finishes first.
   */
  async addExistingMember(input: { workspaceId: EntityId; userId: EntityId; role: Exclude<WorkspaceRole, "OWNER">; teamIds?: EntityId[] }): Promise<WorkspaceMember> {
    const user = await this.repos.users.getById(input.userId);
    if (!user) throw new NotFoundError("User", input.userId);
    const memberships = await this.repos.workspaces.listMembershipsForUser(input.userId);
    const directory = new Set(await this.repos.workspaces.listDirectory());
    const here = memberships.find((m) => m.workspaceId === input.workspaceId);
    if (here?.status === "ACTIVE") throw new Error(`${user.displayName} is already a member of this workspace`);
    // Joined somewhere else (active there now), or joined once and switched off since.
    const joined = directory.has(input.userId) || memberships.some((m) => m.workspaceId !== input.workspaceId && m.status === "DEACTIVATED");
    if (here?.status === "INVITED" && !joined) throw new Error(`${user.displayName} has been added here already and has not finished joining`);
    if (!here && !joined) throw new Error(`${user.displayName} has not finished joining yet. Add them here once they have.`);
    if (user.deactivatedAt) await this.repos.users.update(input.userId, { deactivatedAt: null });
    const member = here
      ? await this.repos.workspaces.updateMember(here.id, { role: input.role, status: "ACTIVE" })
      : await this.repos.workspaces.addMember({ workspaceId: input.workspaceId, userId: input.userId, role: input.role, status: "ACTIVE", joinedAt: new Date().toISOString() });
    const teams = new Set((await this.repos.teams.listByWorkspace(input.workspaceId)).map((t) => t.id));
    const already = new Set((await this.repos.teams.listMembersByWorkspace(input.workspaceId)).filter((m) => m.userId === input.userId).map((m) => m.teamId));
    for (const teamId of new Set(input.teamIds ?? [])) {
      if (teams.has(teamId) && !already.has(teamId)) await this.repos.teams.addMember(teamId, input.userId, "MEMBER");
    }
    return member;
  }

  /** Everything the shell needs about people and teams, loaded once. */
  async loadContext(workspaceId: EntityId): Promise<WorkspaceContext> {
    // All at once: the workspace row first was a round trip of its own before everything else.
    const [workspace, members, users, teams, teamMembers] = await Promise.all([
      this.repos.workspaces.getById(workspaceId),
      this.repos.workspaces.listMembers(workspaceId),
      this.repos.users.list(),
      this.repos.teams.listByWorkspace(workspaceId),
      this.repos.teams.listMembersByWorkspace(workspaceId),
    ]);
    if (!workspace) throw new NotFoundError("Workspace", workspaceId);
    const memberUserIds = new Set(members.map((m) => m.userId));
    return { workspace, members, users: users.filter((u) => memberUserIds.has(u.id)), teams, teamMembers };
  }

  /** Puts Portal and Booking in this workspace's menu, or takes it out. The page stays where it is. */
  async setPortalMenu(workspaceId: EntityId, on: boolean): Promise<Workspace> {
    return this.repos.workspaces.update(workspaceId, { showPortalMenu: on });
  }

  async updateWorkspace(workspaceId: EntityId, patch: Partial<Pick<Workspace, "name" | "description">>): Promise<Workspace> {
    if (patch.name !== undefined && !patch.name.trim()) throw new Error("Workspace name cannot be empty");
    const next: Partial<Pick<Workspace, "name" | "description">> = {};
    if (patch.name !== undefined) next.name = patch.name.trim();
    if (patch.description !== undefined) {
      const line = patch.description?.trim().replace(/\s+/g, " ") ?? "";
      if (line.length > MAX_WORKSPACE_DESCRIPTION) throw new Error(`Keep the description to ${MAX_WORKSPACE_DESCRIPTION} characters`);
      next.description = line || null;
    }
    return this.repos.workspaces.update(workspaceId, next);
  }

  // ---- Members -------------------------------------------------------------

  /**
   * Adds someone to the workspace. They appear in the member list at once as
   * "pending onboarding" and can do nothing until they open the returned link,
   * set a password and finish their profile. Nothing is emailed: the admin
   * passes the link on themselves.
   */
  async inviteMember(input: InviteMemberInput): Promise<InviteResult> {
    const email = input.email.trim().toLowerCase();
    if (!email) throw new Error("An email address is required");
    if (!input.firstName.trim() || !input.lastName.trim()) throw new Error("First and last name are required");
    return this.repos.onboarding.invite({ ...input, email, jobTitle: input.jobTitle?.trim() || null, teamIds: Array.from(new Set(input.teamIds)) });
  }

  /** The live (unused, unexpired, unrevoked) invitation per pending member, keyed by user id. */
  async listLiveInvitations(workspaceId: EntityId): Promise<Map<EntityId, WorkspaceInvitation>> {
    const live = new Map<EntityId, WorkspaceInvitation>();
    for (const invitation of await this.repos.onboarding.listInvitations(workspaceId)) {
      if (invitationStatus(invitation) === "PENDING" && !live.has(invitation.userId)) live.set(invitation.userId, invitation);
    }
    return live;
  }

  /** Issues a fresh link for a pending member; the previous one stops working. */
  async regenerateInvitation(workspaceId: EntityId, userId: EntityId): Promise<WorkspaceInvitation> {
    return this.repos.onboarding.regenerate(workspaceId, userId);
  }

  /** Puts an existing member back through onboarding with a fresh link; they set a new password when they open it. */
  async reinitiateMember(workspaceId: EntityId, userId: EntityId, actorId?: EntityId): Promise<WorkspaceInvitation> {
    return this.repos.onboarding.reinitiate(workspaceId, userId, actorId);
  }

  /** Takes a pending member out of the workspace again, before they ever signed in. */
  async cancelInvitation(workspaceId: EntityId, userId: EntityId): Promise<void> {
    return this.repos.onboarding.cancel(workspaceId, userId);
  }

  /** What the join page shows for a link. Safe while signed out. */
  async previewInvitation(token: string): Promise<InvitationPreview> {
    return this.repos.onboarding.preview(token);
  }

  /** What the workspace's join link shows before anybody types. Safe while signed out. */
  async previewSelfJoin(key: string): Promise<SelfJoinPreview> {
    return this.repos.onboarding.previewSelfJoin(key.trim());
  }

  /** Someone who opened the join link adds themselves; they finish on their own personal link. */
  async selfJoin(input: SelfJoinInput): Promise<{ token: string }> {
    return this.repos.onboarding.selfJoin({ ...input, key: input.key.trim(), email: input.email.trim().toLowerCase(), firstName: input.firstName.trim(), lastName: input.lastName.trim() });
  }

  /** Turns the join link on with a new key, or off. Off forgets the key, so turning it on again makes a new link. */
  async setJoinLink(workspaceId: EntityId, on: boolean): Promise<Workspace> {
    return this.repos.workspaces.update(workspaceId, { joinKey: on ? generateInvitationToken() : null });
  }

  /** Whether join-link sign-ups wait for an admin's approval (on unless switched off). */
  async getJoinApproval(workspaceId: EntityId): Promise<boolean> {
    return this.repos.workspaces.getJoinApproval(workspaceId);
  }

  async setJoinApproval(workspaceId: EntityId, on: boolean): Promise<void> {
    await this.repos.workspaces.setJoinApproval(workspaceId, on);
  }

  /** The invited person sets their password and details; their membership becomes ACTIVE. */
  async completeOnboarding(input: CompleteOnboardingInput): Promise<{ email: string; userId: EntityId; waiting?: boolean }> {
    if (input.workHoursStart !== undefined || input.workHoursEnd !== undefined) {
      const problem = workHoursProblem(input.workHoursStart, input.workHoursEnd);
      if (problem) throw new Error(problem);
    }
    return this.repos.onboarding.complete(input);
  }

  /** Accounts the local sign-in screen offers: active people who have finished onboarding somewhere. */
  async listSignInAccounts(): Promise<User[]> {
    const users = await this.repos.users.list();
    const results = await Promise.all(
      users
        .filter((u) => u.deactivatedAt === null)
        .map(async (u) => {
          const memberships = await this.repos.workspaces.listMembershipsForUser(u.id);
          return memberships.some((m) => m.status === "ACTIVE") ? u : null;
        }),
    );
    return results.filter((u): u is User => u !== null);
  }

  /** A role inside one workspace. Owner is not one of them: that is `grantOwner`, and an Owner's seat does not change here. */
  async changeMemberRole(memberId: EntityId, role: WorkspaceRole): Promise<WorkspaceMember> {
    if (role === "OWNER") throw new Error("Only Owners hold the Owner role. Make them an Owner from Members instead.");
    const updated = await this.repos.workspaces.updateMember(memberId, { role });
    // Below admin, they leave the Admin team. The database does this itself
    // (policies/0031); the local store has no trigger, so it is done here too.
    if (role !== "ADMIN") {
      const adminTeam = (await this.repos.teams.listByWorkspace(updated.workspaceId)).find((t) => t.system === "ADMIN");
      if (adminTeam && (await this.repos.teams.listMembers(adminTeam.id)).some((m) => m.userId === updated.userId)) await this.repos.teams.removeMember(adminTeam.id, updated.userId);
    }
    return updated;
  }

  /**
   * The hours a week someone works here, for capacity; null puts them back on
   * the usual week. Kept to half hours: 37.7 is saved as 37.5. Only what is
   * saved from now on; a figure stored before stays as it is until edited.
   */
  async setMemberWeeklyHours(memberId: EntityId, hours: number | null): Promise<WorkspaceMember> {
    if (hours !== null && (!Number.isFinite(hours) || hours < 0 || hours > 80)) throw new Error("Hours a week must be between 0 and 80.");
    return this.repos.workspaces.updateMember(memberId, { weeklyHours: hours === null ? null : roundToHalfHour(hours) });
  }

  /**
   * Turns someone's access to this workspace off or on again.
   *
   * Access is per workspace, so deactivating here leaves their other
   * workspaces alone. Only when this was the last workspace they could open is
   * the account itself switched off, so that they cannot sign in to nothing;
   * reactivating anywhere switches it back on.
   */
  async setMemberActive(memberId: EntityId, userId: EntityId, active: boolean): Promise<WorkspaceMember> {
    // The seat has to be this person's: the two ids arrive separately.
    if (!(await this.repos.workspaces.listMembershipsForUser(userId)).some((m) => m.id === memberId)) throw new NotFoundError("WorkspaceMember", memberId);
    const member = await this.repos.workspaces.updateMember(memberId, { status: active ? "ACTIVE" : "DEACTIVATED" });
    if (active) {
      const user = await this.repos.users.getById(userId);
      if (user?.deactivatedAt) await this.repos.users.update(userId, { deactivatedAt: null });
      return member;
    }
    // The directory, not this person's memberships: an admin reads only the
    // workspaces they are in themselves, and would miss the others.
    if (!(await this.repos.workspaces.listDirectory()).includes(userId)) await this.repos.users.update(userId, { deactivatedAt: new Date().toISOString() });
    return member;
  }

  /**
   * Lets in someone who joined through the join link (AWAITING_APPROVAL), or
   * turns them away: declined, they are deactivated like anyone else, and can
   * be reactivated from Members later.
   */
  async decideJoiner(memberId: EntityId, userId: EntityId, approve: boolean): Promise<WorkspaceMember> {
    const seat = (await this.repos.workspaces.listMembershipsForUser(userId)).find((m) => m.id === memberId);
    if (!seat) throw new NotFoundError("WorkspaceMember", memberId);
    if (seat.status !== "AWAITING_APPROVAL") throw new Error("They are not waiting for approval.");
    if (!approve) return this.setMemberActive(memberId, userId, false);
    return this.repos.workspaces.updateMember(memberId, { status: "ACTIVE", joinedAt: new Date().toISOString() });
  }

  // ---- Teams ---------------------------------------------------------------

  async createTeam(input: TeamInput, creatorId: EntityId): Promise<Team> {
    if (!input.name.trim()) throw new Error("Team name cannot be empty");
    const team = await this.repos.teams.create({ ...input, name: input.name.trim() });
    await this.repos.teams.addMember(team.id, creatorId, "LEAD");
    return team;
  }

  async updateTeam(teamId: EntityId, patch: Partial<Pick<Team, "name" | "description" | "color" | "icon" | "bookingBoardId" | "boardVisibility" | "membersCanEdit" | "boardEdit">>): Promise<Team> {
    if (patch.name !== undefined && !patch.name.trim()) throw new Error("Team name cannot be empty");
    if (patch.bookingBoardId) {
      const [team, board] = await Promise.all([this.repos.teams.getById(teamId), this.repos.boards.getById(patch.bookingBoardId)]);
      if (!team) throw new NotFoundError("Team", teamId);
      if (!board || board.workspaceId !== team.workspaceId || board.system || board.archivedAt) throw new Error("Bookings can only land on an active board of this workspace.");
    }
    return this.repos.teams.update(teamId, patch.name !== undefined ? { ...patch, name: patch.name.trim() } : patch);
  }

  async archiveTeam(teamId: EntityId, archived: boolean): Promise<Team> {
    const team = await this.repos.teams.getById(teamId);
    if (!team) throw new NotFoundError("Team", teamId);
    if (team.system && archived) throw new Error(`${team.name} is built in and cannot be archived. You can rename it instead.`);
    return this.repos.teams.update(teamId, { archivedAt: archived ? new Date().toISOString() : null });
  }

  /**
   * Removes a team for good. Its boards, trackers and docs either go with it — items,
   * updates, the lot — or stay in the workspace with no team, which is what the
   * database does on its own when a team disappears. Built-in teams cannot be
   * removed, and a built-in board is never deleted along with one.
   */
  async deleteTeam(teamId: EntityId, options: { deleteBoards?: boolean } = {}): Promise<{ deletedBoards: number; deletedTrackers: number }> {
    const team = await this.repos.teams.getById(teamId);
    if (!team) throw new NotFoundError("Team", teamId);
    if (team.system) throw new Error(`${team.name} is built in and cannot be deleted. You can rename it instead.`);

    // What goes with it is noted first and removed after the team itself: the
    // team's delete is the one only an admin may make, so a refusal stops here
    // with all its work still in place.
    const [boards, trackers, docs] = options.deleteBoards
      ? await Promise.all([
          this.repos.boards.listByWorkspace(team.workspaceId).then((all) => all.filter((b) => b.teamId === teamId && !b.system)),
          this.repos.trackers.listByWorkspace(team.workspaceId).then((all) => all.filter((t) => t.teamId === teamId)),
          // Its docs too: the team's writing goes with its work. Kept, they would
          // be in no team and so in no sidebar, only on the Docs page.
          this.repos.docs.listByWorkspace(team.workspaceId).then((all) => all.filter((d) => d.teamId === teamId)),
        ])
      : [[], [], []];
    await this.repos.teams.delete(teamId);

    for (const board of boards) await this.repos.boards.delete(board.id);
    for (const tracker of trackers) await this.repos.trackers.delete(tracker.id);
    for (const doc of docs) await this.repos.docs.delete(doc.id);
    return { deletedBoards: boards.length, deletedTrackers: trackers.length };
  }

  // ---- Built-in team and board -----------------------------------------------

  /**
   * Makes sure the workspace has its "Admin" team, its "Task Allocation" board
   * and a booking key, creating whatever is missing. Safe to call as often as
   * needed: it is run when an admin opens the workspace and before every
   * booking. The board's "Requested team" palette is topped up with any team
   * created since, and an archived system row is brought back.
   */
  /**
   * The system entities as they are, plus the workspace's teams and boards, in
   * one parallel round of reads and with no repair work. Null when anything is
   * missing, in which case the caller falls back to `ensureSystemEntities`. The
   * booking form and every booking take this path: they are read many times a
   * day, often by people outside the team, and the maintenance the full path
   * does (palette refresh, column top-up, un-archiving) only needs to happen when
   * an admin opens the workspace.
   */
  async findSystemEntities(workspaceId: EntityId): Promise<(SystemEntities & { teams: Team[]; boards: Board[] }) | null> {
    const [workspace, teams, boards] = await Promise.all([
      this.repos.workspaces.getById(workspaceId),
      this.repos.teams.listByWorkspace(workspaceId),
      this.repos.boards.listByWorkspace(workspaceId),
    ]);
    const team = teams.find((t) => t.system === "ADMIN");
    const board = boards.find((b) => b.system === "TASK_ALLOCATION");
    if (!workspace || !workspace.bookingKey || !team || team.archivedAt || !board || board.archivedAt || board.teamId !== team.id) return null;
    return { workspace, team, board, teams, boards };
  }

  async ensureSystemEntities(workspaceId: EntityId, actorId?: EntityId): Promise<SystemEntities> {
    let workspace = await this.repos.workspaces.getById(workspaceId);
    if (!workspace) throw new NotFoundError("Workspace", workspaceId);
    const owner = actorId ?? (await this.defaultActor(workspaceId));

    let teams = await this.repos.teams.listByWorkspace(workspaceId);
    let team = teams.find((t) => t.system === "ADMIN");
    if (!team) {
      try {
        team = await this.repos.teams.create({ workspaceId, ...SYSTEM_TEAM, system: "ADMIN" });
      } catch (error) {
        // Two admins opening the workspace at once: the unique index let one through; read theirs.
        teams = await this.repos.teams.listByWorkspace(workspaceId);
        team = teams.find((t) => t.system === "ADMIN");
        if (!team) throw error;
      }
    }
    if (team.archivedAt) team = await this.repos.teams.update(team.id, { archivedAt: null });
    const members = await this.repos.teams.listMembers(team.id);
    if (actorId && !members.some((m) => m.userId === actorId)) await this.repos.teams.addMember(team.id, actorId, members.length ? "MEMBER" : "LEAD");

    const teamNames = teams
      .filter((t) => t.archivedAt === null && !t.system)
      .map((t) => t.name)
      .sort((a, b) => a.localeCompare(b));
    let boards = await this.repos.boards.listByWorkspace(workspaceId);
    let board = boards.find((b) => b.system === "TASK_ALLOCATION");
    if (!board) {
      try {
        board = await this.createSystemBoard(workspaceId, team.id, owner, boards, teamNames);
      } catch (error) {
        boards = await this.repos.boards.listByWorkspace(workspaceId);
        board = boards.find((b) => b.system === "TASK_ALLOCATION");
        if (!board) throw error;
      }
    } else {
      if (board.archivedAt || board.teamId !== team.id) board = await this.repos.boards.update(board.id, { archivedAt: null, teamId: team.id });
      await this.refreshTeamPalette(board, teamNames);
      await this.topUpColumns(board, teamNames);
    }

    if (!workspace.bookingKey) workspace = await this.repos.workspaces.update(workspaceId, { bookingKey: generateBookingKey() });
    return { workspace, team, board };
  }

  /** Replaces the public booking link; the old one stops working at once. */
  async regenerateBookingKey(workspaceId: EntityId): Promise<Workspace> {
    return this.repos.workspaces.update(workspaceId, { bookingKey: generateBookingKey() });
  }

  private async createSystemBoard(workspaceId: EntityId, teamId: EntityId, ownerId: EntityId, existing: Board[], teamNames: string[]): Promise<Board> {
    const board = await this.repos.boards.create({
      workspaceId,
      teamId,
      name: SYSTEM_BOARD.name,
      slug: uniqueSlug(slugify(SYSTEM_BOARD.name), existing.map((b) => b.slug)),
      description: SYSTEM_BOARD.description,
      type: "MAIN",
      // Its own settings, never the Admin team's (policies/0031): the people added, and admins.
      visibility: "PRIVATE",
      followsTeam: false,
      editScope: "ADDED",
      ownerId,
      color: SYSTEM_BOARD.color,
      icon: SYSTEM_BOARD.icon,
      system: "TASK_ALLOCATION",
    });
    await this.repos.boards.setMember(board.id, ownerId, "OWNER");
    for (const [index, group] of SYSTEM_BOARD_GROUPS.entries()) {
      // The first is where bookings arrive: built in, so it can be renamed but not deleted.
      await this.repos.boards.createGroup({ boardId: board.id, name: group.name, color: group.color, position: index, collapsed: false, role: index === 0 ? "INTAKE" : null });
    }
    for (const [index, column] of taskAllocationColumns(teamNames).entries()) {
      await this.repos.boards.createColumn({ boardId: board.id, name: column.name, type: column.type, settings: column.settings ?? defaultSettingsFor(column.type), position: index });
    }
    await this.repos.activities.create({ workspaceId, boardId: board.id, itemId: null, actorId: ownerId, eventType: "BOARD_CREATED", metadata: { boardName: board.name } });
    return board;
  }

  /**
   * A Task Allocation board created by an earlier version gets any column the
   * current version relies on. A column counts as present when one of the same
   * type exists whose name shares a word with it, so a renamed column is left be.
   */
  private async topUpColumns(board: Board, teamNames: string[]): Promise<void> {
    const columns = await this.repos.boards.listColumns(board.id);
    const words = (name: string) => name.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2);
    let position = columns.length;
    // Only the special columns, which every board holds. A plain column an admin
    // took off (a requester, an email) is theirs to have removed; putting it back
    // on every visit is how deleted columns kept returning.
    for (const wanted of taskAllocationColumns(teamNames).filter((c) => isSystemColumnType(c.type))) {
      // A rich-text "Brief" from before the Brief type counts as the Brief column, so it is never doubled.
      const sameKind = (type: ColumnType) => type === wanted.type || (wanted.type === "BRIEF" && type === "RICH_TEXT");
      // A special column is one per board, so any of its type is the one, whatever it is called.
      const present = columns.some((c) => sameKind(c.type) && (isSystemColumnType(wanted.type) || c.name.toLowerCase() === wanted.name.toLowerCase() || words(c.name).some((w) => words(wanted.name).includes(w))));
      if (present) continue;
      const created = await this.repos.boards.createColumn({ boardId: board.id, name: wanted.name, type: wanted.type, settings: wanted.settings ?? defaultSettingsFor(wanted.type), position: position++ });
      if (isAssetColumn(created)) await backfillAssetsRecap(this.repos, board.id, created.id);
    }
  }

  /** Adds newly created teams to the "Requested team" palette; never removes or recolours. */
  private async refreshTeamPalette(board: Board, teamNames: string[]): Promise<void> {
    const columns = await this.repos.boards.listColumns(board.id);
    const column: BoardColumn | undefined = columns.find((c) => c.type === "TAGS" && c.name.toLowerCase().includes("team"));
    if (!column || column.settings.kind !== "tags") return;
    const have = new Set(column.settings.options.map((o) => o.name.toLowerCase()));
    const missing = teamNames.filter((name) => !have.has(name.toLowerCase()));
    if (missing.length === 0) return;
    const palette = taskAllocationColumns(teamNames).find((c) => c.name === "Requested team")?.settings;
    const colourOf = (name: string) => (palette?.kind === "tags" ? palette.options.find((o) => o.name === name)?.color : undefined) ?? "gray";
    await this.repos.boards.updateColumn(column.id, { settings: { kind: "tags", options: [...column.settings.options, ...missing.map((name) => ({ name, color: colourOf(name) }))] } });
  }

  /** The workspace owner, for rows the app creates on nobody's behalf. */
  private async defaultActor(workspaceId: EntityId): Promise<EntityId> {
    const members = await this.repos.workspaces.listMembers(workspaceId);
    const owner = members.find((m) => m.role === "OWNER" && m.status === "ACTIVE") ?? members.find((m) => m.role === "OWNER" || m.role === "ADMIN");
    if (!owner) throw new Error("The workspace has no owner to create its built-in board as.");
    return owner.userId;
  }

  /** Only somebody with a seat in the team's workspace: the directory is shared, the teams are not. */
  async addTeamMember(teamId: EntityId, userId: EntityId, role: TeamRole = "MEMBER"): Promise<TeamMember> {
    const team = await this.repos.teams.getById(teamId);
    if (!team) throw new NotFoundError("Team", teamId);
    const seat = (await this.repos.workspaces.listMembers(team.workspaceId)).find((m) => m.userId === userId);
    if (!seat || seat.status === "DEACTIVATED") throw new Error("Only people in this workspace can join its teams.");
    if (team.system === "ADMIN" && seat.role !== "OWNER" && seat.role !== "ADMIN") throw new Error("Only workspace owners and admins can be in the Admin team.");
    return this.repos.teams.addMember(teamId, userId, role);
  }

  async removeTeamMember(teamId: EntityId, userId: EntityId): Promise<void> {
    return this.repos.teams.removeMember(teamId, userId);
  }
}
