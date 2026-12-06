"use client";

import { Boxes, CalendarCheck, Clock, History, ListChecks, Mail, MessageSquare, Palmtree, Pencil, SquareKanban, Users } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { RelativeTime } from "@/components/shared/relative-time";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, UnderlineTabsList, UnderlineTabsTrigger } from "@/components/ui/tabs";
import { ProfileLeave, useProfileLeave } from "@/features/calendar/profile-leave";
import type { WorkspaceRole } from "@/domain";
import { assetCount, formatWorkHours, isProgressLabel } from "@/domain";
import { describeActivity } from "@/features/activity/format-activity";
import { useCurrentUser } from "@/features/auth/auth-context";
import { assetTypeLabel } from "@/features/items/item-assets-recap";
import { EditProfileDialog } from "@/features/profile/edit-profile-dialog";
import { useProfile, useProfileRealtime, useProfileWork } from "@/features/profile/hooks";
import { historyFor, useHistoryKind, usePersonWorkload } from "@/features/workload/hooks";
import { HistoryKindToggle } from "@/features/workload/workload-history-line";
import { WorkloadGaugeCard, WorkloadGaugeSkeleton } from "@/features/workload/workload-gauge-view";
import { useWorkspaceList } from "@/features/workspace/list-hooks";
import { useMentionLinks } from "@/features/workspace/mention-link";
import { useWorkspace } from "@/features/workspace/workspace-context";
import { colorClasses, tagColorFor } from "@/lib/colors";
import { bucketDate, formatShortDate, isOverdue } from "@/lib/dates/dates";
import { canChangeEmail, canEditProfile } from "@/lib/permissions/permissions";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";
import type { BoardRelation, ProfileWork } from "@/services";

const ROLE_LABEL: Record<WorkspaceRole, string> = { OWNER: "Owner", ADMIN: "Admin", MEMBER: "Member", GUEST: "Guest" };
const RELATION_LABEL: Record<BoardRelation, string> = { owner: "Owner", member: "Member", team: "Via team" };
/** Past this many the task list folds, with a button to show the rest. */
const TASKS_SHOWN = 15;
/** Their work before it has been read: nothing is shown from it, the figures stand as placeholders. */
const NO_WORK: ProfileWork = { tasks: [], assets: { lines: [], total: 0, done: 0, units: 0, openUnits: 0, overdue: 0, dueThisWeek: 0 }, activity: [] };

/**
 * One person, in full: who they are and how to reach them, what they are
 * carrying in figures, and then the lists —
 * tasks, deliverables, boards, activity — one tab at a time, so a long list
 * does not leave the panel beside it standing in empty space.
 *
 * The same page serves your own profile and everyone else's; only the wording
 * of the heading and the Message button change.
 */
export function ProfilePage({ userId }: { userId: string }) {
  const ws = useWorkspace();
  const me = useCurrentUser();
  const profile = useProfile(userId);
  const work = useProfileWork(userId);
  useProfileRealtime(userId);
  const groups = useWorkspaceList(ws.workspace.id, "STAKEHOLDER_GROUPS");
  const assetTypes = useWorkspaceList(ws.workspace.id, "ASSET_TYPES");
  const links = useMentionLinks();
  const [editing, setEditing] = React.useState(false);
  const [taskFilter, setTaskFilter] = React.useState<TaskFilter>("open");
  const [assetFilter, setAssetFilter] = React.useState<AssetFilter>("todo");
  const [showAll, setShowAll] = React.useState(false);
  const [showAllAssets, setShowAllAssets] = React.useState(false);
  const [tab, setTab] = React.useState("tasks");
  const listsRef = React.useRef<HTMLDivElement>(null);
  /** A figure opens the list it counts, filtered to what it counted. */
  const showTasks = (filter: TaskFilter) => {
    setTab("tasks");
    setTaskFilter(filter);
    setShowAll(false);
    listsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const showAssets = (filter: AssetFilter) => {
    setTab("assets");
    setAssetFilter(filter);
    setShowAllAssets(false);
    listsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const isSelf = me.id === userId;
  const upcomingLeave = useProfileLeave(userId);

  if (profile.isLoading) {
    return (
      <div className="mx-auto w-full max-w-6xl space-y-4 p-4 sm:p-6">
        <Skeleton className="h-28" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
        <Skeleton className="h-48" />
      </div>
    );
  }

  if (profile.isError || !profile.data) {
    return (
      <div className="p-6">
        <EmptyState icon={Users} title="Person not found" description="They may have been removed from this workspace." />
      </div>
    );
  }

  const { user, member, joinedAt, teams, boards } = profile.data;
  // The head shows as soon as it is read; the figures and lists wait for their work.
  const { tasks, assets, activity } = work.data ?? NO_WORK;
  // Your own details; anybody's as an admin, but an Owner's only as an Owner.
  const isOwnerProfile = member?.role === "OWNER";
  const canEdit = canEditProfile(ws.permissions, { userId, isOwner: isOwnerProfile });
  const hours = formatWorkHours(user);
  const group = user.stakeholderGroup ?? null;
  const groupColor = groups.find((g) => g.name.toLowerCase() === (group ?? "").toLowerCase())?.color ?? (group ? tagColorFor(group) : "gray");

  const open = tasks.filter((t) => !t.isDone);
  const done = tasks.filter((t) => t.isDone);
  const buckets = { overdue: 0, today: 0, thisWeek: 0, later: 0, noDate: 0 };
  for (const task of open) buckets[bucketDate(task.dueDate)] += 1;
  const dueThisWeek = (date: string | null | undefined) => ["today", "thisWeek"].includes(bucketDate(date));
  const taskLists: Record<TaskFilter, typeof tasks> = {
    open,
    overdue: open.filter((t) => bucketDate(t.dueDate) === "overdue"),
    week: open.filter((t) => dueThisWeek(t.dueDate)),
    progress: open.filter((t) => isProgressLabel(t.statusColumn, t.status?.id)),
    done,
  };
  const listed = taskLists[taskFilter];
  // The same tests the figures use, over every line: still to do, past due, due this week, done.
  const assetLists: Record<AssetFilter, typeof assets.lines> = {
    todo: assets.lines.filter((a) => !a.completedAt),
    overdue: assets.lines.filter((a) => !a.completedAt && bucketDate(a.dueDate) === "overdue"),
    week: assets.lines.filter((a) => !a.completedAt && dueThisWeek(a.dueDate)),
    done: assets.lines.filter((a) => !!a.completedAt),
  };
  const assetsListed = assetLists[assetFilter];

  return (
    <div className="scrollbar-thin h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-6xl p-4 sm:p-6">
        <PageHeader
          title={isSelf ? "Your profile" : user.displayName}
          description={isSelf ? "How you appear to everyone in the workspace." : undefined}
        />

        <section className="mt-4 flex flex-col gap-4 rounded-xl border border-border/70 bg-card p-5 shadow-xs sm:flex-row sm:items-start">
          <UserAvatar user={user} size="xl" tooltip={false} className="size-20 text-lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-lg font-semibold" data-testid="profile-name">
                {user.displayName}
              </h2>
              {/* Not let in yet: no role to speak of. */}
              {member && member.status !== "AWAITING_APPROVAL" && member.status !== "DEACTIVATED" && !user.deactivatedAt && <Badge variant="muted">{ROLE_LABEL[member.role]}</Badge>}
              {member?.status === "AWAITING_APPROVAL" && (
                <Badge variant="warning" data-testid="profile-awaiting-approval">
                  Awaiting approval
                </Badge>
              )}
              {member?.status === "INVITED" && <Badge variant="warning">Pending onboarding</Badge>}
              {/* No access here, whether this seat was turned off or the whole account: no role to speak of. */}
              {(user.deactivatedAt || member?.status === "DEACTIVATED") && (
                <Badge variant="outline" data-testid="profile-deactivated">
                  Deactivated
                </Badge>
              )}
              {group && (
                <span
                  className={cn("inline-flex items-center gap-1 rounded border border-border/60 py-px pr-1.5 pl-1 text-[10px] font-medium tracking-wide uppercase", colorClasses(groupColor).soft)}
                  data-testid="profile-stakeholder-chip"
                >
                  <span aria-hidden className={cn("size-1 rounded-full", colorClasses(groupColor).dot)} />
                  {group}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[13px] text-muted-foreground">{user.jobTitle ?? "No job title yet"}</p>
            <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5 text-[13px] text-muted-foreground">
              <Detail icon={Mail} label={user.email} href={`mailto:${user.email}`} />
              <Detail icon={Clock} label={hours ? `${hours} · ${user.timezone}` : user.timezone} />
              <Detail icon={CalendarCheck} label={`Joined ${formatShortDate(joinedAt.slice(0, 10))}`} />
            </dl>
            {teams.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5" data-testid="profile-teams">
                <Users className="mr-0.5 size-3.5 text-muted-foreground" aria-label="Teams" />
                {teams.map((team) => (
                  <Link
                    key={team.id}
                    href={routes.team(ws.slug, team.id)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border/70 px-2 py-0.5 text-2xs font-medium transition-colors hover:bg-accent/70"
                  >
                    <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${colorClasses(team.color).dot}`} />
                    {team.name}
                  </Link>
                ))}
              </div>
            )}
          </div>
          <div className="flex shrink-0 gap-2">
            {!isSelf && (
              <Button asChild size="sm" data-testid="profile-message">
                <Link href={routes.messages(ws.slug, user.id)}>
                  <MessageSquare /> Message
                </Link>
              </Button>
            )}
            {canEdit && (
              <Button variant="outline" size="sm" onClick={() => setEditing(true)} data-testid="profile-edit">
                <Pencil /> Edit
              </Button>
            )}
          </div>
        </section>

        {/* Someone not yet let in has no work here to show. */}
        {member?.status === "AWAITING_APPROVAL" ? (
          <div className="mt-5 rounded-xl border border-border/70 bg-card px-5 py-4 text-[13px] text-muted-foreground shadow-xs" data-testid="profile-awaiting-note">
            Waiting for an admin to approve them.
          </div>
        ) : (
        <>
        {/* The figures' own heading. Their freshness is the workload card's Live badge: one is enough. */}
        <div className="mt-5 px-1">
          <p className="label-quiet">Work</p>
        </div>
        {!work.data ? (
          work.isError ? (
            <div className="mt-2 rounded-xl border border-border/70 bg-card shadow-xs">
              <Muted>Their work could not be loaded.</Muted>
            </div>
          ) : (
            <div data-testid="profile-work-loading">
              <div className="mt-2 grid grid-cols-2 gap-3 lg:grid-cols-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-24" />
                ))}
              </div>
              <Skeleton className="mt-3 h-48" />
            </div>
          )
        ) : (
          <>
            {/* ---- What they are carrying, in figures: tasks, then deliverables ------ */}
            {/* The gauge says how full they are; beside it, the two figures that ask for action. */}
            <div className="mt-2 grid gap-3 lg:grid-cols-[minmax(0,1fr)_15rem]">
              {member?.status === "ACTIVE" && member.role !== "GUEST" && !user.deactivatedAt ? <ProfileWorkload userId={userId} /> : <div className="hidden lg:block" />}
              <div className="grid grid-cols-2 gap-px self-start overflow-hidden rounded-xl border border-border/70 bg-border/60 shadow-xs lg:grid-cols-1" data-testid="profile-figures">
                <Figure label="Overdue tasks" value={buckets.overdue} urgent={buckets.overdue > 0} hint={`${buckets.today} due today · ${open.length} open`} onOpen={() => showTasks("overdue")} />
                <Figure label="Assets overdue" value={assets.overdue} urgent={assets.overdue > 0} hint={`${assets.total - assets.done} to do`} onOpen={() => showAssets("overdue")} />
              </div>
            </div>

            {/* ---- The lists, one at a time ------------------------------------------ */}
            <Tabs value={tab} onValueChange={setTab} ref={listsRef} className="mt-3 scroll-mt-4 rounded-xl border border-border/70 bg-card shadow-xs">
              <UnderlineTabsList className="px-3">
                <TabLabel value="tasks" icon={ListChecks} label="Tasks" count={tasks.length} />
                <TabLabel value="assets" icon={Boxes} label="Assets" count={assets.total} />
                <TabLabel value="boards" icon={SquareKanban} label="Boards" count={boards.length} />
                <TabLabel value="activity" icon={History} label="Activity" count={activity.length} />
                <TabLabel value="leave" icon={Palmtree} label="Leave" count={upcomingLeave.length} />
              </UnderlineTabsList>

              <TabsContent value="tasks" className="p-3">
                {tasks.length === 0 ? (
                  <Muted>Nothing assigned right now.</Muted>
                ) : (
                  <>
                    <div role="radiogroup" aria-label="Which tasks" className="mb-2 inline-flex flex-wrap items-center rounded-full border border-border/70 p-0.5">
                      {TASK_FILTERS.map((key) => (
                        <button
                          key={key}
                          type="button"
                          role="radio"
                          aria-checked={taskFilter === key}
                          onClick={() => {
                            setTaskFilter(key);
                            setShowAll(false);
                          }}
                          className={cn("h-7 rounded-full px-3 text-2xs font-medium transition-colors", taskFilter === key ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}
                          data-testid={`profile-tasks-${key}`}
                        >
                          {`${TASK_FILTER_LABEL[key]} ${taskLists[key].length}`}
                        </button>
                      ))}
                    </div>
                    {listed.length === 0 ? (
                      <Muted>{TASK_FILTER_EMPTY[taskFilter]}</Muted>
                    ) : (
                      <ul className="divide-y divide-border/50">
                        {(showAll ? listed : listed.slice(0, TASKS_SHOWN)).map((task) => {
                          const late = !task.isDone && isOverdue(task.dueDate);
                          return (
                            <li key={task.item.id}>
                              <Link
                                href={routes.board(ws.slug, task.board.slug, { itemId: task.item.id })}
                                className="flex items-center gap-3 rounded-lg px-2 py-2 text-[13px] transition-colors hover:bg-accent/70 max-md:min-h-11 max-md:text-[15px]"
                                data-testid="profile-task"
                              >
                                <span aria-hidden className={cn("size-2 shrink-0 rounded-full", colorClasses(task.board.color).dot)} />
                                <span className="min-w-0 flex-1 truncate">{task.item.name}</span>
                                <span className="hidden shrink-0 text-2xs text-muted-foreground md:inline">{task.board.name}</span>
                                {task.dueDate && (
                                  <span className={cn("hidden w-20 shrink-0 whitespace-nowrap text-right text-2xs tabular sm:inline", late ? "font-medium text-red-600 dark:text-red-400" : "text-muted-foreground")}>
                                    {formatShortDate(task.dueDate)}
                                  </span>
                                )}
                                {task.status && <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-2xs font-medium ${colorClasses(task.status.color).soft}`}>{task.status.name}</span>}
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    {listed.length > TASKS_SHOWN && (
                      <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 px-2 text-2xs font-medium text-foreground/80 underline-offset-4 hover:underline">
                        {showAll ? "Show fewer" : `Show all ${listed.length}`}
                      </button>
                    )}
                  </>
                )}
              </TabsContent>

              {/* ---- The deliverables with their name on them --------------------- */}
              <TabsContent value="assets" className="p-3">
                {assets.total === 0 ? (
                  <Muted>No deliverables assigned.</Muted>
                ) : (
                  <>
                  <div role="radiogroup" aria-label="Which deliverables" className="mb-2 inline-flex flex-wrap items-center rounded-full border border-border/70 p-0.5">
                    {ASSET_FILTERS.map((key) => (
                      <button
                        key={key}
                        type="button"
                        role="radio"
                        aria-checked={assetFilter === key}
                        onClick={() => {
                          setAssetFilter(key);
                          setShowAllAssets(false);
                        }}
                        className={cn("h-7 rounded-full px-3 text-2xs font-medium transition-colors", assetFilter === key ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}
                        data-testid={`profile-assets-${key}`}
                      >
                        {`${ASSET_FILTER_LABEL[key]} ${assetLists[key].length}`}
                      </button>
                    ))}
                  </div>
                  {assetsListed.length === 0 ? (
                    <Muted>{ASSET_FILTER_EMPTY[assetFilter]}</Muted>
                  ) : (
                  <ul className="divide-y divide-border/50" data-testid="profile-assets">
                    {(showAllAssets ? assetsListed : assetsListed.slice(0, TASKS_SHOWN)).map((asset) => {
                      const type = assetTypeLabel(asset.assetType, assetTypes);
                      const finished = asset.completedAt !== null;
                      const late = !finished && isOverdue(asset.dueDate);
                      return (
                        <li key={asset.id}>
                          <AssetRow href={links.board(asset.boardId, asset.itemId)}>
                          <span className={cn("min-w-0 flex-1 truncate", finished && "text-muted-foreground line-through")}>{asset.name}</span>
                          {type && <span className={cn("shrink-0 rounded-md px-1.5 py-0.5 text-2xs font-medium", colorClasses(type.color).soft)}>{type.name}</span>}
                          <span className="shrink-0 text-2xs text-muted-foreground tabular">×{assetCount(asset)}</span>
                          {asset.dueDate && (
                            <span className={cn("hidden w-20 shrink-0 whitespace-nowrap text-right text-2xs tabular sm:inline", late ? "font-medium text-red-600 dark:text-red-400" : "text-muted-foreground")}>
                              {formatShortDate(asset.dueDate)}
                            </span>
                          )}
                          </AssetRow>
                        </li>
                      );
                    })}
                  </ul>
                  )}
                  {assetsListed.length > TASKS_SHOWN && (
                    <button type="button" onClick={() => setShowAllAssets((v) => !v)} className="mt-2 px-2 text-2xs font-medium text-foreground/80 underline-offset-4 hover:underline">
                      {showAllAssets ? "Show fewer" : `Show all ${assetsListed.length}`}
                    </button>
                  )}
                  </>
                )}
              </TabsContent>

              <TabsContent value="boards" className="p-3">
                {boards.length === 0 ? (
                  <Muted>No boards yet.</Muted>
                ) : (
                  <ul className="grid gap-x-4 sm:grid-cols-2">
                    {boards.map(({ board, relation }) => (
                      <li key={board.id}>
                        <Link href={routes.board(ws.slug, board.slug)} className="flex items-center gap-2.5 rounded-lg px-2 py-2 text-[13px] transition-colors hover:bg-accent/70 max-md:min-h-11 max-md:text-[15px]">
                          <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${colorClasses(board.color).dot}`} />
                          <span className="truncate">{board.name}</span>
                          <span className="ml-auto shrink-0 text-2xs text-muted-foreground">{RELATION_LABEL[relation]}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </TabsContent>

              <TabsContent value="leave" className="p-3">
                <ProfileLeave userId={userId} />
              </TabsContent>

              {/* ---- And what they have been up to -------------------------------- */}
              <TabsContent value="activity" className="p-3">
                {activity.length === 0 ? (
                  <Muted>Nothing recorded lately.</Muted>
                ) : (
                  <ol className="divide-y divide-border/50" data-testid="profile-activity">
                    {activity.map((entry) => (
                      <li key={entry.id} className="flex flex-wrap items-baseline gap-x-2 px-2 py-2 text-[13px] text-muted-foreground">
                        <span className="min-w-0">{describeActivity(entry, ws.users, true, links)}</span>
                        <RelativeTime iso={entry.createdAt} className="ml-auto shrink-0 text-2xs" />
                      </li>
                    ))}
                  </ol>
                )}
              </TabsContent>
            </Tabs>
          </>
        )}
        </>
        )}
      </div>

      <EditProfileDialog user={user} open={editing} onOpenChange={setEditing} canChangeEmail={canChangeEmail(ws.permissions, { userId, isOwner: isOwnerProfile })} />
    </div>
  );
}

/** Their current workload, from a read of their own tasks. */
function ProfileWorkload({ userId }: { userId: string }) {
  const { gauge, inputs, failed, freshness } = usePersonWorkload(userId, { live: true });
  const [kind, setKind] = useHistoryKind();
  const points = React.useMemo(() => (inputs ? historyFor(inputs, { kind: "person", userId }, kind) : []), [inputs, userId, kind]);
  if (failed) return <div className="rounded-xl border border-border/70 bg-card shadow-xs"><Muted>Their workload could not be worked out.</Muted></div>;
  if (!gauge) return <WorkloadGaugeSkeleton wide testId="profile-workload-loading" />;
  return <WorkloadGaugeCard gauge={gauge} history={{ points, kind, control: <HistoryKindToggle kind={kind} onChange={setKind} /> }} wide live={freshness} testId="profile-workload" />;
}

/** One figure in the strip: what it counts, the number, and a line under it. */
function Figure({ label, value, hint, urgent, progress, onOpen }: { label: string; value: number | string; hint?: string; urgent?: boolean; progress?: number; onOpen?: () => void }) {
  const Shell = onOpen ? "button" : "div";
  return (
    <Shell
      {...(onOpen ? { type: "button" as const, onClick: onOpen, "aria-label": `${label}: ${value}. Show them` } : {})}
      className={cn("flex flex-col bg-card px-5 py-4 text-left", onOpen && "cursor-pointer transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring")}
      data-testid="profile-figure"
    >
      <p className="text-[12px] text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-[26px] leading-tight font-semibold tracking-tight tabular", urgent && "text-red-600 dark:text-red-400")}>{value}</p>
      {progress !== undefined && (
        <span aria-hidden className="mt-1.5 block h-1 overflow-hidden rounded-full bg-surface-strong">
          <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${Math.round(progress * 100)}%` }} />
        </span>
      )}
      {hint && <p className="mt-auto pt-1.5 text-2xs text-muted-foreground">{hint}</p>}
    </Shell>
  );
}

/** One deliverable, leading to the task it is part of when there is one to open. */
function AssetRow({ href, children }: { href: string | null; children: React.ReactNode }) {
  const className = "flex items-center gap-2 rounded-lg px-2 py-2 text-[13px]";
  if (!href) return <div className={className}>{children}</div>;
  return (
    <Link href={href} className={cn(className, "transition-colors hover:bg-accent/70 max-md:min-h-11")} data-testid="profile-asset">
      {children}
    </Link>
  );
}

type TaskFilter = "open" | "overdue" | "week" | "progress" | "done";
const TASK_FILTERS: readonly TaskFilter[] = ["open", "overdue", "week", "progress", "done"];
const TASK_FILTER_LABEL: Record<TaskFilter, string> = { open: "Open", overdue: "Overdue", week: "This week", progress: "In progress", done: "Done" };
const TASK_FILTER_EMPTY: Record<TaskFilter, string> = {
  open: "Nothing open right now.",
  overdue: "Nothing overdue.",
  week: "Nothing due this week.",
  progress: "Nothing under way right now.",
  done: "Nothing finished yet.",
};

type AssetFilter = "todo" | "overdue" | "week" | "done";
const ASSET_FILTERS: readonly AssetFilter[] = ["todo", "overdue", "week", "done"];
const ASSET_FILTER_LABEL: Record<AssetFilter, string> = { todo: "To do", overdue: "Overdue", week: "This week", done: "Done" };
const ASSET_FILTER_EMPTY: Record<AssetFilter, string> = {
  todo: "Nothing left to make.",
  overdue: "Nothing overdue.",
  week: "Nothing due this week.",
  done: "Nothing delivered yet.",
};

function TabLabel({ value, icon: Icon, label, count }: { value: string; icon: React.ComponentType<{ className?: string }>; label: string; count: number }) {
  return (
    <UnderlineTabsTrigger value={value} data-testid={`profile-tab-${value}`}>
      <Icon className="size-3.5" /> {label}
      <span className="text-2xs text-muted-foreground tabular">{count}</span>
    </UnderlineTabsTrigger>
  );
}

function Detail({ icon: Icon, label, href }: { icon: React.ComponentType<{ className?: string }>; label: string; href?: string }) {
  const content = (
    <span className="inline-flex items-center gap-1.5">
      <Icon className="size-3.5 shrink-0" />
      {label}
    </span>
  );
  return <dd>{href ? <a href={href} className="hover:text-foreground hover:underline">{content}</a> : content}</dd>;
}


function Muted({ children }: { children: React.ReactNode }) {
  return <p className="px-2 py-3 text-[13px] text-muted-foreground">{children}</p>;
}
