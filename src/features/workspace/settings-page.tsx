"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, BookOpen, Building2, Check, ChevronLeft, ChevronRight, DatabaseBackup, Gauge, Hash, Info, Layers, LayoutGrid, Minus, Monitor, Moon, Palette, Palmtree, Pencil, Plus, Shapes, ShieldCheck, Shirt, Sun, Trash2, TriangleAlert, UserCog, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import { ContextActions, type MenuAction } from "@/components/layout/row-menu";
import { DynamicIcon } from "@/components/shared/dynamic-icon";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { Team } from "@/domain";
import { MAX_WORKSPACE_DESCRIPTION } from "@/domain";
import { useDataContext, useServices } from "@/features/data/data-context";
import { CreateTeamDialog } from "@/features/teams/components/create-team-dialog";
import { DeleteTeamDialog } from "@/features/teams/components/delete-team-dialog";
import { useTrackers } from "@/features/trackers/hooks";
import { AboutDialog } from "@/features/version/about-dialog";
import { ListSection } from "@/features/workspace/lists-section";
import { WorkTypesSection } from "@/features/workspace/work-types-section";
import { SizesSection } from "@/features/workspace/sizes-section";
import { WorkloadSettingsSection } from "@/features/workspace/workload-section";
import { HolidaysSection } from "@/features/calendar/holidays-section";
import { DangerZoneSection } from "@/features/workspace/danger-zone-section";
import { SnapshotsSection } from "@/features/workspace/snapshots-section";
import { WorkspacesSection } from "@/features/workspace/workspaces-section";
import { TicketSettings } from "@/features/workspace/ticket-settings";
import { DocumentationSection } from "@/features/workspace/documentation/documentation-section";
import { useAppUpdatedNoticeSetting } from "@/features/version/app-updated-card";
import { useWorkspace } from "@/features/workspace/workspace-context";
import { useIsMobile } from "@/hooks/use-mobile";
import { colorClasses } from "@/lib/colors";
import { canCreateTeam, canDeleteTeam, canManageTeam, canManageWorkspace, canManageWorkspaces, canUseSnapshots, isOwner } from "@/lib/permissions/permissions";
import { queryKeys } from "@/lib/query/keys";
import { routes } from "@/lib/routes";
import { useThemePreference, type ThemePreference } from "@/lib/theme";
import { cn, pluralize } from "@/lib/utils";
import { useUiStore } from "@/stores/ui-store";

const SECTIONS = ["general", "tickets", "teams", "departments", "asset-types", "sizes", "workload", "holidays", "permissions", "view", "workspaces", "snapshots", "danger", "documentation"] as const;
type Section = (typeof SECTIONS)[number];

/**
 * Old section names still land somewhere sensible: "lists" held both lists as
 * tabs, and "rates" was a section of its own before rates moved onto the asset
 * types they belong to.
 */
const SECTION_ALIASES: Record<string, Section> = { lists: "asset-types", rates: "asset-types", "work-types": "asset-types" };

/**
 * Who a section's settings reach: only you, in this browser; everyone in this
 * workspace; or every workspace there is. Said on every section, because the
 * same page holds all three.
 */
type SectionScope = "you" | "workspace" | "app" | "help";

interface SectionMeta {
  label: string;
  icon: LucideIcon;
  description: string;
  scope: SectionScope;
  /** How wide the page runs: a column of fields, a table, or the guide. */
  width: "narrow" | "wide" | "full";
  /** The guide draws its own heading. */
  bare?: boolean;
}

const SECTION_META: Record<Section, SectionMeta> = {
  general: { label: "Overview", icon: LayoutGrid, description: "The workspace's name, address, size and menu.", width: "narrow", scope: "workspace" },
  tickets: { label: "Tickets", icon: Hash, description: "The code every task is stamped with.", width: "narrow", scope: "workspace" },
  teams: { label: "Teams", icon: Users, description: "Teams hold boards and people. An archived team leaves the sidebar.", width: "narrow", scope: "workspace" },
  workload: { label: "Workload", icon: Gauge, description: "Where each workload level starts, for teams and for people.", width: "narrow", scope: "workspace" },
  holidays: { label: "Holidays", icon: Palmtree, description: "The days the team is closed. Deadlines on them are flagged on the Calendar.", width: "wide", scope: "workspace" },
  sizes: { label: "Sizes", icon: Shirt, description: "What each T-shirt size means in working time, and the work it covers.", width: "wide", scope: "workspace" },
  "asset-types": { label: "Asset & Work types", icon: Shapes, description: "What a deliverable can be, how long each one takes, and the work types they group into.", width: "wide", scope: "workspace" },
  permissions: { label: "Roles", icon: ShieldCheck, description: "What each role can do. Owners run every workspace; the other roles are per workspace.", width: "narrow", scope: "workspace" },
  danger: { label: "Danger zone", icon: TriangleAlert, description: "What cannot be done by accident. Admins and Owners only.", width: "wide", scope: "workspace" },
  departments: { label: "Departments", icon: Building2, description: "Who the work is for. Any admin can change them, and a change reaches every workspace.", width: "wide", scope: "app" },
  workspaces: { label: "Workspaces", icon: Layers, description: "Every workspace, and who the Owners are. Owners only.", width: "wide", scope: "app" },
  snapshots: { label: "Snapshots", icon: DatabaseBackup, description: "Every workspace, saved in one file. Download it, or restore everything to it. Owners only.", width: "wide", scope: "app" },
  view: { label: "Appearance", icon: Palette, description: "How the app looks for you, on this device.", width: "narrow", scope: "you" },
  documentation: { label: "Guide", icon: BookOpen, description: "How Streamline works.", width: "full", bare: true, scope: "help" },
};

/**
 * The side list, grouped by who a setting reaches: this workspace, every
 * workspace, or only you. `workspace` groups are headed with the workspace's
 * own name, so which one is being changed is never in doubt.
 */
const NAV_GROUPS: Array<{ label: string; scope: SectionScope; sections: Section[]; about?: boolean }> = [
  { label: "This workspace", scope: "workspace", sections: ["general", "tickets", "teams", "asset-types", "sizes", "workload", "holidays", "permissions", "danger"] },
  { label: "Every workspace", scope: "app", sections: ["departments", "workspaces", "snapshots"] },
  { label: "You", scope: "you", sections: ["view"] },
  { label: "Help", scope: "help", sections: ["documentation"], about: true },
];

/** The line under a section's name that says who its settings reach. */
function scopeLine(scope: SectionScope, workspaceName: string): string | null {
  if (scope === "you") return "Only you, in this browser";
  if (scope === "workspace") return `Everyone in ${workspaceName}`;
  if (scope === "app") return "Every workspace";
  return null;
}

const WIDTH_CLASSES: Record<SectionMeta["width"], string> = { narrow: "max-w-2xl", wide: "max-w-4xl", full: "max-w-6xl" };

export function SettingsPage() {
  const ws = useWorkspace();
  const searchParams = useSearchParams();
  const router = useRouter();
  const raw = searchParams.get("section") ?? "";
  // On a phone the page is a list of sections to drill into, and a section
  // is a page of its own with a way back — like the phone's own settings.
  const hasSection = raw !== "";
  const isMobile = useIsMobile();
  const asked = SECTION_ALIASES[raw] ?? raw;
  let section: Section = SECTIONS.includes(asked as Section) ? (asked as Section) : "general";
  const [aboutOpen, setAboutOpen] = React.useState(false);
  const { providerKind } = useDataContext();
  // Snapshots hold every workspace, so they are the Owners'; the danger zone
  // clears this workspace alone, and is its admins'. Both need the server.
  const snapshotsOn = providerKind === "supabase" && canUseSnapshots(ws.permissions);
  // Wiping every board is the Owner's alone, as the route says.
  const dangerOn = providerKind === "supabase" && isOwner(ws.permissions);
  const visible = (s: Section) => (s === "snapshots" ? snapshotsOn : s === "danger" ? dangerOn : s === "workspaces" ? canManageWorkspaces(ws.permissions) : true);
  if (!visible(section)) section = "general";
  const meta = SECTION_META[section];
  // A section replaces the last on a desktop, so Back leaves the page; on a
  // phone each one is a step in, and Back returns to the list.
  const go = (s: Section) => (isMobile ? router.push : router.replace)(routes.settings(ws.slug, s));
  const itemClass = (active: boolean) =>
    cn(
      "flex h-8 w-full items-center gap-2 rounded-md px-2 text-[13px] font-medium transition-colors max-md:h-10 max-md:w-auto max-md:shrink-0 max-md:px-3 max-md:text-[14px] max-md:whitespace-nowrap",
      active ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
    );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader title="Settings" description={ws.workspace.name} className={cn(hasSection && "max-md:hidden")} />
      <div className="flex min-h-0 flex-1 max-md:flex-col">
        <PhoneSectionList slug={ws.slug} visible={visible} onAbout={() => setAboutOpen(true)} className={cn("md:hidden", hasSection && "hidden")} />
        {/* Grouped down the side on desktop. */}
        <nav className="scrollbar-thin w-56 shrink-0 overflow-y-auto border-r px-3 py-3 max-md:hidden" aria-label="Settings sections">
          <div className="space-y-4 max-md:flex max-md:gap-1 max-md:space-y-0">
            {NAV_GROUPS.map((group) => (
              <div key={group.label} className="max-md:contents" data-testid={`settings-group-${group.scope}`}>
                <p className="mb-1 truncate px-2 text-2xs font-medium tracking-wide text-muted-foreground/80 uppercase max-md:hidden">{group.scope === "workspace" ? ws.workspace.name : group.label}</p>
                <ul className="space-y-0.5 max-md:contents">
                  {group.sections.filter(visible).map((s) => {
                    const Icon = SECTION_META[s].icon;
                    return (
                      <li key={s} className="max-md:shrink-0">
                        <button type="button" onClick={() => go(s)} aria-current={section === s ? "page" : undefined} className={itemClass(section === s)} data-testid={`settings-nav-${s}`}>
                          <Icon className={cn("size-4 shrink-0", section === s ? "text-foreground" : "text-muted-foreground/80")} aria-hidden />
                          {SECTION_META[s].label}
                        </button>
                      </li>
                    );
                  })}
                  {/* About is read and closed rather than configured, so it opens as a dialog. */}
                  {group.about && (
                    <li className="max-md:shrink-0">
                      <button type="button" onClick={() => setAboutOpen(true)} className={itemClass(false)} data-testid="settings-about">
                        <Info className="size-4 shrink-0 text-muted-foreground/80" aria-hidden />
                        About
                      </button>
                    </li>
                  )}
                </ul>
              </div>
            ))}
          </div>
        </nav>
        <div data-settings-content className={cn("scrollbar-thin min-w-0 flex-1 overflow-y-auto px-4 py-5 md:px-10 md:py-8", !hasSection && "max-md:hidden")}>
          <div className={WIDTH_CLASSES[meta.width]}>
            <Link href={routes.settings(ws.slug)} className="-mt-2 -ml-2 mb-3 inline-flex h-11 items-center gap-0.5 rounded-lg pr-3 pl-1 text-[15px] font-medium text-muted-foreground active:bg-accent/70 md:hidden" data-testid="settings-back">
              <ChevronLeft className="size-5" aria-hidden />
              Settings
            </Link>
            {!meta.bare && <SectionHeader meta={meta} description={meta.description} scope={scopeLine(meta.scope, ws.workspace.name)} />}
            {section === "general" && <OverviewSection onGo={go} />}
            {section === "tickets" && <TicketsSection />}
            {section === "teams" && <TeamsSection />}
            {section === "departments" && <ListSection listKey="STAKEHOLDER_GROUPS" />}
            {section === "asset-types" && <AssetAndWorkTypesSection tab={raw === "work-types" ? "work-types" : "asset-types"} />}
            {section === "sizes" && <SizesSection />}
            {section === "workload" && <WorkloadSettingsSection />}
            {section === "holidays" && <HolidaysSection />}
            {section === "permissions" && <PermissionsSection />}
            {section === "view" && <AppearanceSection />}
            {section === "documentation" && <DocumentationSection />}
            {section === "workspaces" && <WorkspacesSection />}
            {section === "snapshots" && <SnapshotsSection />}
            {section === "danger" && <DangerZoneSection />}
          </div>
        </div>
        <AboutDialog open={aboutOpen} onOpenChange={setAboutOpen} />
      </div>
    </div>
  );
}

/**
 * The phone's settings: every section as a row to tap into, in the same
 * groups as the desktop's side list, with a line on what each one holds.
 */
function PhoneSectionList({ slug, visible, onAbout, className }: { slug: string; visible: (s: Section) => boolean; onAbout: () => void; className?: string }) {
  const ws = useWorkspace();
  const row = "flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left active:bg-accent/70";
  const icon = (Icon: LucideIcon) => (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-card" aria-hidden>
      <Icon className="size-[18px] text-foreground/80" />
    </span>
  );
  return (
    <nav className={cn("scrollbar-thin min-h-0 flex-1 overflow-y-auto px-4 pb-6", className)} aria-label="Settings sections">
      {NAV_GROUPS.map((group) => {
        const sections = group.sections.filter(visible);
        if (!sections.length && !group.about) return null;
        return (
          <section key={group.label} className="mt-4 first:mt-1">
            <h2 className="mb-1.5 truncate px-1 text-2xs font-medium tracking-wide text-muted-foreground/80 uppercase">{group.scope === "workspace" ? ws.workspace.name : group.label}</h2>
            <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70 bg-card">
              {sections.map((s) => (
                <li key={s}>
                  <Link href={routes.settings(slug, s)} className={row} data-testid={`settings-row-${s}`}>
                    {icon(SECTION_META[s].icon)}
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-medium">{SECTION_META[s].label}</span>
                      <span className="block truncate text-[13px] text-muted-foreground">{SECTION_META[s].description}</span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground/60" aria-hidden />
                  </Link>
                </li>
              ))}
              {group.about && (
                <li>
                  <button type="button" onClick={onAbout} className={row} data-testid="settings-row-about">
                    {icon(Info)}
                    <span className="min-w-0 flex-1 text-[15px] font-medium">About</span>
                  </button>
                </li>
              )}
            </ul>
          </section>
        );
      })}
    </nav>
  );
}

/** The section's icon, name, who it reaches, and one line on what it is for. */
/**
 * Asset types and work types, a tab each. Each has its own Save, and both stay
 * mounted with the other one hidden, so a change waiting on one tab is still
 * there after a look at the other. The address holds the tab (section=
 * work-types), so a link to the work types lands on them and a refresh stays.
 */
function AssetAndWorkTypesSection({ tab }: { tab: "asset-types" | "work-types" }) {
  const ws = useWorkspace();
  const router = useRouter();
  const setTab = (next: typeof tab) => router.replace(routes.settings(ws.slug, next), { scroll: false });
  return (
    <>
      <div role="tablist" aria-label="Asset and work types" className="mb-5 flex items-end gap-0.5 border-b border-border/70">
        {(
          [
            ["asset-types", "Asset types"],
            ["work-types", "Work types"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cn(
              "relative -mb-px inline-flex h-10 items-center rounded-t-lg px-3 text-[13px] font-medium transition-colors after:absolute after:inset-x-2 after:-bottom-px after:h-[2.5px] after:rounded-full after:bg-transparent max-md:h-12",
              tab === id ? "text-foreground after:bg-ring" : "text-muted-foreground hover:text-foreground",
            )}
            data-testid={`settings-tab-${id}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" hidden={tab !== "asset-types"}>
        <ListSection listKey="ASSET_TYPES" />
      </div>
      <div role="tabpanel" hidden={tab !== "work-types"}>
        <WorkTypesSection />
      </div>
    </>
  );
}

function SectionHeader({ meta, description, scope }:{ meta: SectionMeta; description?: string; scope?: string | null }) {
  const Icon = meta.icon;
  return (
    <div className="mb-6 flex items-start gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-card shadow-xs" aria-hidden>
        <Icon className="size-5 text-foreground/80" />
      </span>
      <div className="min-w-0">
        <h2 className="text-lg leading-tight font-semibold tracking-tight">{meta.label}</h2>
        {scope && (
          <p className="mt-1 inline-flex items-center rounded-full border border-border/70 bg-surface px-2 py-0.5 text-2xs font-medium text-muted-foreground" data-testid="settings-scope">
            {scope}
          </p>
        )}
        {description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
      </div>
    </div>
  );
}

/** A group of settings on one card, with an optional heading of its own. */
function SettingsCard({ title, children, className }: { title?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-xl border border-border/70 bg-card shadow-xs", className)}>
      {title && <h3 className="border-b border-border/60 px-4 py-2.5 text-[13px] font-semibold">{title}</h3>}
      <div className="p-4">{children}</div>
    </section>
  );
}

/** Name and address, and the size of the workspace at a glance, each figure a way into what it counts. */
function OverviewSection({ onGo }: { onGo: (section: Section) => void }) {
  const ws = useWorkspace();
  const services = useServices();
  const queryClient = useQueryClient();
  const manage = canManageWorkspace(ws.permissions);
  const [name, setName] = React.useState(ws.workspace.name);
  const [description, setDescription] = React.useState(ws.workspace.description ?? "");
  const dirty = name.trim() !== ws.workspace.name || description.trim() !== (ws.workspace.description ?? "");
  const save = useMutation({
    mutationFn: () => services.workspace.updateWorkspace(ws.workspace.id, { name, description }),
    onSuccess: async (saved) => {
      // As stored (trimmed, spaces folded), so the fields read clean again.
      setName(saved.name);
      setDescription(saved.description ?? "");
      await queryClient.invalidateQueries({ queryKey: queryKeys.workspaceContext(ws.workspace.id) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.workspace(ws.slug) });
      toast.success("Changes saved");
    },
  });
  const teams = ws.teams.filter((t) => !t.archivedAt && !t.system).length;
  const boards = ws.boards.filter((b) => !b.archivedAt && !b.system).length;
  const stats: Array<{ label: string; value: number; icon: LucideIcon; onClick?: () => void; href?: string }> = [
    { label: "Teams", value: teams, icon: Users, onClick: () => onGo("teams") },
    { label: "Boards", value: boards, icon: LayoutGrid, href: routes.browse(ws.slug) },
    { label: "People", value: ws.activeUsers.length, icon: UserCog, href: routes.members(ws.slug) },
    { label: "Tickets issued", value: ws.workspace.ticketCounter ?? 0, icon: Hash, onClick: () => onGo("tickets") },
  ];
  const tile = "group flex flex-col gap-1 rounded-xl border border-border/70 bg-card p-3.5 text-left shadow-xs transition-colors hover:bg-accent/40";
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map(({ label, value, icon: Icon, onClick, href }) => {
          const body = (
            <>
              <span className="flex items-center gap-1.5 text-2xs font-medium text-muted-foreground">
                <Icon className="size-3.5" aria-hidden /> {label}
              </span>
              <span className="text-2xl font-semibold tracking-tight tabular">{value.toLocaleString()}</span>
            </>
          );
          return href ? (
            <Link key={label} href={href} className={tile}>
              {body}
            </Link>
          ) : (
            <button key={label} type="button" onClick={onClick} className={tile}>
              {body}
            </button>
          );
        })}
      </div>
      <SettingsCard title="Identity">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="ws-name">Workspace name</Label>
            <Input id="ws-name" value={name} onChange={(e) => setName(e.target.value)} disabled={!manage} className="max-w-sm" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ws-description">Description</Label>
            <Textarea
              id="ws-description"
              value={description}
              onChange={(e) => setDescription(e.target.value.replace(/\s*\n\s*/g, " "))}
              maxLength={MAX_WORKSPACE_DESCRIPTION}
              rows={2}
              disabled={!manage}
              placeholder="What this workspace is for"
              className="max-w-xl resize-none"
              data-testid="ws-description"
            />
            <p className="text-2xs text-muted-foreground">Shown when a link to the workspace is shared, to anyone with the link.</p>
          </div>
          {manage && (
            <Button type="submit" disabled={save.isPending || !dirty || !name.trim()} data-testid="ws-identity-save">
              Save
            </Button>
          )}
          <div className="grid gap-1.5">
            <Label>Address</Label>
            <p className="font-mono text-[13px] text-muted-foreground">/workspace/{ws.slug}</p>
          </div>
        </form>
      </SettingsCard>
      {manage && (
        <SettingsCard title="Menu">
          <PortalMenuSetting />
        </SettingsCard>
      )}
    </div>
  );
}

function TicketsSection() {
  const ws = useWorkspace();
  return (
    <SettingsCard>
      <TicketSettings manage={canManageWorkspace(ws.permissions)} />
    </SettingsCard>
  );
}

function TeamsSection() {
  const ws = useWorkspace();
  const services = useServices();
  const queryClient = useQueryClient();
  const [editing, setEditing] = React.useState<Team | null | undefined>(undefined);
  const [deleting, setDeleting] = React.useState<Team | null>(null);
  const trackers = useTrackers();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: queryKeys.workspaceContext(ws.workspace.id) });
  const archive = useMutation({
    mutationFn: ({ team, archived }: { team: Team; archived: boolean }) => services.workspace.archiveTeam(team.id, archived),
    onSuccess: async (team) => {
      await invalidate();
      toast.success(team.archivedAt ? `${team.name} archived` : `${team.name} restored`);
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not change the team"),
  });
  // The same delete as the team's menu in the sidebar, boards and all if asked.
  const remove = useMutation({
    mutationFn: ({ team, withBoards }: { team: Team; withBoards: boolean }) => services.workspace.deleteTeam(team.id, { deleteBoards: withBoards }),
    onSuccess: async (result, { team }) => {
      await ws.refresh();
      await queryClient.invalidateQueries({ queryKey: queryKeys.trackers(ws.workspace.id) });
      setDeleting(null);
      toast.success(`${team.name} deleted`, {
        description: result.deletedBoards > 0 ? `${pluralize(result.deletedBoards, "board")} went with it.` : "Its boards are still here, without a team.",
      });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not delete team"),
  });
  // Archived boards count: deleting the team with its boards takes them too.
  const ownBoards = (team: Team) => ws.boards.filter((b) => b.teamId === team.id && !b.system);
  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-[13px] text-muted-foreground tabular">{ws.teams.length} teams</p>
        {canCreateTeam(ws.permissions) && (
          <Button size="sm" onClick={() => setEditing(null)}>
            <Plus /> New team
          </Button>
        )}
      </div>
      <ul className="divide-y divide-border/60 rounded-xl border border-border/70 bg-card shadow-xs">
        {ws.teams.map((team) => {
          const memberCount = ws.teamMembers.filter((m) => m.teamId === team.id).length;
          const boardCount = ws.boards.filter((b) => b.teamId === team.id && !b.archivedAt).length;
          const colors = colorClasses(team.color);
          // The same test as the sidebar and the team's page: this workspace's admins, and the team's own people.
          const manage = canManageTeam(ws.permissions, team.id);
          const teamActions: MenuAction[] = [
            ...(manage ? [{ type: "item" as const, label: "Edit team", icon: <Pencil />, onSelect: () => setEditing(team) }] : []),
            ...(manage && !team.system ? [{ type: "item" as const, label: team.archivedAt ? "Restore" : "Archive", icon: team.archivedAt ? <ArchiveRestore /> : <Archive />, onSelect: () => archive.mutate({ team, archived: !team.archivedAt }) }] : []),
            ...(canDeleteTeam(ws.permissions) && !team.system ? ([{ type: "separator" }, { type: "item", label: "Delete team", icon: <Trash2 />, destructive: true, onSelect: () => setDeleting(team) }] satisfies MenuAction[]) : []),
          ];
          return (
            <ContextActions key={team.id} actions={teamActions}>
            <li className={cn("flex h-14 items-center gap-3 px-3 text-[13px]", team.archivedAt && "opacity-60")}>
              <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", colors.soft)} aria-hidden>
                <DynamicIcon name={team.icon} className={cn("size-4", colors.text)} />
              </span>
              <span className="min-w-0 flex-1">
                <Link href={routes.team(ws.slug, team.id)} className="relative block truncate font-medium after:absolute after:inset-x-0 after:-inset-y-3 after:content-[''] hover:underline">
                  {team.name}
                </Link>
                <span className="text-2xs text-muted-foreground tabular">
                  {memberCount} {memberCount === 1 ? "member" : "members"} · {boardCount} {boardCount === 1 ? "board" : "boards"}
                </span>
              </span>
              {team.archivedAt && <Badge variant="muted">Archived</Badge>}
              {team.system && <Badge variant="primary">Built in</Badge>}
              {manage && (
                <Button variant="ghost" size="icon-sm" aria-label={`Edit ${team.name}`} onClick={() => setEditing(team)}>
                  <Pencil />
                </Button>
              )}
              {manage && !team.system && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={team.archivedAt ? `Restore ${team.name}` : `Archive ${team.name}`}
                  onClick={() => archive.mutate({ team, archived: !team.archivedAt })}
                >
                  {team.archivedAt ? <ArchiveRestore /> : <Archive />}
                </Button>
              )}
              {canDeleteTeam(ws.permissions) && !team.system && (
                <Button variant="ghost" size="icon-sm" className="text-destructive hover:text-destructive" aria-label={`Delete ${team.name}`} onClick={() => setDeleting(team)} data-testid="settings-team-delete">
                  <Trash2 />
                </Button>
              )}
            </li>
            </ContextActions>
          );
        })}
      </ul>
      <CreateTeamDialog open={editing !== undefined} onOpenChange={(open) => !open && setEditing(undefined)} team={editing ?? null} />
      <DeleteTeamDialog
        team={deleting}
        boardCount={deleting ? ownBoards(deleting).length : 0}
        trackerCount={deleting ? (trackers.data ?? []).filter((t) => t.teamId === deleting.id).length : 0}
        busy={remove.isPending}
        onOpenChange={(open) => !open && setDeleting(null)}
        onConfirm={(withBoards) => deleting && remove.mutate({ team: deleting, withBoards })}
      />
    </>
  );
}

/** Yes, no, or a condition, as a mark rather than a character. */
function Allowed({ value }: { value: string }) {
  if (value === "✓") return <Check className="size-4 text-green-600 dark:text-green-400" aria-label="Yes" />;
  if (value === "—") return <Minus className="size-4 text-muted-foreground/50" aria-label="No" />;
  return <span className="text-2xs text-muted-foreground">{value}</span>;
}

function PermissionsSection() {
  const rows: Array<[string, string, string, string, string]> = [
    // Members: what the board's team allows (who can see, who can edit), or a seat on the board. Guests: their seat alone.
    ["View boards", "✓", "✓", "Per team or seat", "If added"],
    ["Edit boards", "✓", "✓", "Per team or seat", "If editor"],
    ["Create boards and teams", "✓", "✓", "✓", "—"],
    ["Team settings, archive a team", "✓", "✓", "Own teams", "Own teams"],
    ["Delete teams", "✓", "✓", "—", "—"],
    ["Manage members and roles", "✓", "✓", "—", "—"],
    ["Delete boards", "✓", "✓", "Own boards", "—"],
    ["Automations on a board", "✓", "✓", "Own boards", "—"],
    ["Allocate requests", "✓", "✓", "If added", "—"],
    ["Run the portal and booking", "✓", "✓", "—", "—"],
    ["Edit departments (every workspace)", "✓", "✓", "—", "—"],
    ["Danger zone (this workspace)", "✓", "✓", "—", "—"],
    ["Every workspace, without being added", "✓", "—", "—", "—"],
    ["Create and delete workspaces", "✓", "—", "—", "—"],
    ["Make Owners, snapshots and restore", "✓", "—", "—", "—"],
  ];
  return (
    // Scrolls inside its own box on the narrowest phones rather than losing a column.
    <div className="overflow-x-auto overscroll-x-contain rounded-xl border border-border/70 bg-card shadow-xs">
      <table className="w-full text-[13px]">
        <thead className="bg-surface text-left text-2xs text-muted-foreground">
          <tr className="h-9">
            <th className="px-4 font-medium max-md:px-3">Can</th>
            {["Owner", "Admin", "Member", "Guest"].map((role) => (
              <th key={role} className="px-3 text-center font-medium max-md:px-1.5">
                {role}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {rows.map(([cap, ...cells]) => (
            <tr key={cap} className="h-10">
              <td className="px-4 max-md:px-3">{cap}</td>
              {cells.map((c, i) => (
                <td key={i} className="px-3 max-md:px-1.5">
                  <span className="flex justify-center">
                    <Allowed value={c} />
                  </span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const THEME_OPTIONS: Array<{ value: ThemePreference; label: string; icon: LucideIcon; swatch: string }> = [
  { value: "light", label: "Light", icon: Sun, swatch: "bg-white" },
  { value: "dark", label: "Dark", icon: Moon, swatch: "bg-slate-900" },
  { value: "system", label: "System", icon: Monitor, swatch: "bg-[linear-gradient(90deg,#ffffff_50%,#0f172a_50%)]" },
];

/**
 * Whether this workspace's menu offers Portal and Booking. Unlike the rest of
 * Appearance it is the workspace's, not the browser's: an admin sets it for
 * everyone in this workspace, and the other workspaces keep their own.
 */
function PortalMenuSetting() {
  const ws = useWorkspace();
  const services = useServices();
  const queryClient = useQueryClient();
  const on = ws.workspace.showPortalMenu !== false;
  const save = useMutation({
    mutationFn: (next: boolean) => services.workspace.setPortalMenu(ws.workspace.id, next),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.workspace(ws.slug) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.workspaceContext(ws.workspace.id) });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not change the menu"),
  });
  if (!canManageWorkspace(ws.permissions)) return null;
  return (
    <div className="flex items-center justify-between gap-4">
      <Label htmlFor="show-portal-menu" className="text-[13px] font-medium">
        Portal and Booking
      </Label>
      <Switch id="show-portal-menu" aria-label="Portal and Booking in the menu" checked={save.isPending ? !!save.variables : on} disabled={save.isPending} onCheckedChange={(next) => save.mutate(next)} data-testid="setting-portal-menu" />
    </div>
  );
}

/** Personal display preferences: kept in this browser, seen by nobody else. */
function AppearanceSection() {
  const showTeamCounts = useUiStore((s) => s.showTeamCounts);
  const setShowTeamCounts = useUiStore((s) => s.setShowTeamCounts);
  const showBoardCounts = useUiStore((s) => s.showBoardCounts);
  const setShowBoardCounts = useUiStore((s) => s.setShowBoardCounts);
  const [theme, setTheme] = useThemePreference();
  const [appUpdated, setAppUpdated] = useAppUpdatedNoticeSetting();

  return (
    <div className="space-y-5">
      <SettingsCard title="Theme">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" role="radiogroup" aria-label="Theme">
          {THEME_OPTIONS.map(({ value, label, icon: Icon, swatch }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={theme === value}
              onClick={() => setTheme(value)}
              className={cn(
                "flex flex-col gap-2 rounded-lg border p-2 text-left transition-colors",
                theme === value ? "border-foreground/60 ring-2 ring-ring/30" : "border-border/70 hover:bg-accent/40",
              )}
              data-testid={`setting-theme-${value}`}
            >
              <span className={cn("h-12 w-full rounded-md border border-border/60", swatch)} aria-hidden />
              <span className="flex items-center gap-1.5 text-[13px] font-medium">
                <Icon className="size-3.5 text-muted-foreground" aria-hidden /> {label}
              </span>
            </button>
          ))}
        </div>
      </SettingsCard>
      <SettingsCard title="Board lists">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="show-team-counts" className="text-[13px] font-medium">
            Task counts beside teams
          </Label>
          <Switch id="show-team-counts" aria-label="Task counts beside teams" checked={showTeamCounts} onCheckedChange={setShowTeamCounts} data-testid="setting-team-counts" />
        </div>
        <div className="mt-4 flex items-center justify-between gap-4">
          <Label htmlFor="show-board-counts" className="text-[13px] font-medium">
            Task counts beside boards
          </Label>
          <Switch id="show-board-counts" aria-label="Task counts beside boards" checked={showBoardCounts} onCheckedChange={setShowBoardCounts} data-testid="setting-board-counts" />
        </div>
      </SettingsCard>
      <SettingsCard title="Updates">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="show-app-updated" className="text-[13px] font-medium">
            What&apos;s new after an update
          </Label>
          <Switch id="show-app-updated" aria-label="What's new after an update" checked={appUpdated} onCheckedChange={setAppUpdated} data-testid="setting-app-updated" />
        </div>
      </SettingsCard>
    </div>
  );
}

