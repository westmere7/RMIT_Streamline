"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ExternalLink, LoaderCircle, Settings2, ZoomIn, ZoomOut } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { SimpleTooltip } from "@/components/ui/tooltip";
import { toast } from "sonner";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { EDITOR_ZOOM, editorZoom, setEditorSetting, useEditorSettings, useEditorWheelZoom } from "@/features/booking/editor/editor-settings";
import type { BookingBlock, BookingFormSchedule, BookingFormTemplate, BookingSavedBlock, BookingSavedService, BookingServiceType, BookingTemplate } from "@/domain";
import { resolveBookingTemplate } from "@/services/booking";
import { BookingFormEditor } from "@/features/booking/editor/booking-form-editor";
import { useServices } from "@/features/data/data-context";
import { useWorkspace } from "@/features/workspace/workspace-context";
import { useIsMobile } from "@/hooks/use-mobile";
import { canManageWorkspace, canSeeSystemEntities } from "@/lib/permissions/permissions";
import { queryKeys } from "@/lib/query/keys";
import { publishDataChange } from "@/lib/realtime/local-realtime";
import { useRealtime, type RealtimeBinding } from "@/lib/realtime/use-realtime";
import { hasUnsavedWork } from "@/lib/unsaved-work";
import { PortalAdmin } from "@/features/portal/portal-admin";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { BookViaFormButton } from "@/features/booking/book-via-form-dialog";

/**
 * The Portal and Booking destination, at the URL "Book a task" always had.
 *
 * For a manager this is where the portal and the form are shaped. `links` (the
 * page itself) shows both links side by side, each card holding its own
 * settings; `editor` (/book/form, from the Booking form card) is the form's
 * questions. Booking itself happens on the one booking page (/book/<slug>), the
 * same page a stakeholder's link opens, so the form is never embedded here as a
 * second copy.
 *
 * Anyone else sees the links read-only, with Book a task to that page. They are
 * not sent on to it: the booking page's own way back comes here, and a redirect
 * sent them straight back to the form. The editor is a manager's alone.
 */
export function BookTaskPage({ view = "links" }: { view?: "links" | "editor" }) {
  const ws = useWorkspace();
  const services = useServices();
  const queryClient = useQueryClient();
  const router = useRouter();
  const admin = canSeeSystemEntities(ws.permissions);
  const manager = canManageWorkspace(ws.permissions);
  // Ctrl + scroll over the form card zooms the form, not the page.
  const [editorCard, setEditorCard] = React.useState<HTMLElement | null>(null);
  useEditorWheelZoom(editorCard);
  const tab = view === "editor" ? "book" : "portals";
  // Where the editor hangs its controls: the top of the aside, so the card holds the form alone.
  const [editorPanel, setEditorPanel] = React.useState<HTMLDivElement | null>(null);
  const [toolsSlot, setToolsSlot] = React.useState<HTMLDivElement | null>(null);
  // A phone stacks the aside under the whole form, so there the panel stays
  // at the top of the card, where saving and publishing are in reach.
  const isMobile = useIsMobile();

  React.useEffect(() => {
    if (!manager && view === "editor") router.replace(routes.book(ws.slug));
  }, [manager, view, router, ws.slug]);

  // What another admin changes while this page is open: a form published, a
  // template saved, a block added. The draft is deliberately not on this list —
  // it is what somebody is part-way through building, and replacing it under
  // their cursor because the row was touched would lose their work.
  const bookingBindings = React.useMemo<RealtimeBinding[]>(
    () => [
      { table: "workspaces", filter: `id=eq.${ws.workspace.id}`, keys: [["booking-form", ws.slug]] },
      { table: "booking_templates", filter: `workspace_id=eq.${ws.workspace.id}`, keys: [queryKeys.bookingTemplates(ws.workspace.id)] },
      { table: "booking_form_schedules", filter: `workspace_id=eq.${ws.workspace.id}`, keys: [queryKeys.bookingSchedules(ws.workspace.id), ["booking-form", ws.slug]] },
      { table: "booking_saved_blocks", filter: `workspace_id=eq.${ws.workspace.id}`, keys: [queryKeys.bookingSavedBlocks(ws.workspace.id)] },
      { table: "booking_saved_services", filter: `workspace_id=eq.${ws.workspace.id}`, keys: [queryKeys.bookingSavedServices(ws.workspace.id)] },
    ],
    [ws.workspace.id, ws.slug],
  );
  useRealtime(manager ? `booking:${ws.workspace.id}` : null, bookingBindings);

  const form = useQuery({
    queryKey: queryKeys.bookingForm(ws.slug, null),
    queryFn: () => services.booking.getForm({ workspaceSlug: ws.slug, key: null }),
    staleTime: 60_000,
    enabled: manager,
  });
  const templates = useQuery({
    queryKey: queryKeys.bookingTemplates(ws.workspace.id),
    queryFn: () => services.booking.listTemplates(ws.workspace.id),
    enabled: manager,
  });
  const schedules = useQuery({
    queryKey: queryKeys.bookingSchedules(ws.workspace.id),
    queryFn: () => services.booking.listSchedules(ws.workspace.id),
    enabled: manager,
  });
  const savedBlocks = useQuery({
    queryKey: queryKeys.bookingSavedBlocks(ws.workspace.id),
    queryFn: () => services.booking.listSavedBlocks(ws.workspace.id),
    enabled: manager,
  });
  const savedServices = useQuery({
    queryKey: queryKeys.bookingSavedServices(ws.workspace.id),
    queryFn: () => services.booking.listSavedServices(ws.workspace.id),
    enabled: manager,
  });
  // What the editor opens on. Separate from the form above because they are
  // separate things: that one is what stakeholders are being served, this one
  // is what somebody is part-way through building.
  const draft = useQuery({
    queryKey: queryKeys.bookingDraft(ws.workspace.id),
    queryFn: () => services.booking.getDraft(ws.workspace.id),
    enabled: manager,
    staleTime: 60_000,
  });

  // The published form is read by every booking page of the workspace, public
  // link included; the draft by nobody but this page.
  const draftChanged = () => queryClient.invalidateQueries({ queryKey: queryKeys.bookingDraft(ws.workspace.id) });
  const formChanged = async () => {
    publishDataChange({ kinds: ["settings"] });
    await queryClient.invalidateQueries({ queryKey: ["booking-form", ws.slug] });
    await draftChanged();
    await ws.refresh();
  };
  const publishForm = useMutation({
    mutationFn: ({ template, name, keepDraft }: { template: BookingFormTemplate; name: string; keepDraft?: boolean }) => services.booking.publishForm(ws.workspace.id, template, name, { keepDraft, publishedBy: ws.currentUser.id }),
    onSuccess: async () => {
      await formChanged();
      toast.success("Form published", { description: "Everyone sees the new form from now on." });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not publish the form"),
  });
  const discardDraft = async () => {
    await services.booking.discardDraft(ws.workspace.id);
    await draftChanged();
  };
  const templatesChanged = () => {
    publishDataChange({ kinds: ["settings"] });
    return queryClient.invalidateQueries({ queryKey: queryKeys.bookingTemplates(ws.workspace.id) });
  };
  const saveTemplate = async (input: { name: string; description: string | null; template: BookingFormTemplate }) => {
    await services.booking.saveTemplate(ws.workspace.id, input, ws.currentUser.id);
    await templatesChanged();
  };
  // Saved forms published or scheduled from the Saved forms dialog. Each change
  // can change the form being served, so the form is read again with it.
  const schedulesChanged = async () => {
    publishDataChange({ kinds: ["settings"] });
    await queryClient.invalidateQueries({ queryKey: queryKeys.bookingSchedules(ws.workspace.id) });
    await queryClient.invalidateQueries({ queryKey: ["booking-form", ws.slug] });
  };
  const savedFormActions = {
    onPublish: async (saved: BookingTemplate) => {
      await services.booking.publishSavedForm(ws.workspace.id, saved.id, ws.currentUser.id);
      await formChanged();
    },
    onSchedule: async (saved: BookingTemplate, startsOn: string, endsOn: string) => {
      await services.booking.scheduleSavedForm(ws.workspace.id, { templateId: saved.id, startsOn, endsOn }, ws.currentUser.id);
      await schedulesChanged();
    },
    onChangeDays: async (schedule: BookingFormSchedule, startsOn: string, endsOn: string) => {
      await services.booking.updateSchedule(ws.workspace.id, schedule.id, { startsOn, endsOn });
      await schedulesChanged();
    },
    onRefreshCopy: async (schedule: BookingFormSchedule) => {
      await services.booking.updateSchedule(ws.workspace.id, schedule.id, { refreshCopy: true });
      await schedulesChanged();
    },
    onUnschedule: async (schedule: BookingFormSchedule) => {
      await services.booking.deleteSchedule(schedule.id);
      await schedulesChanged();
    },
  };
  const deleteTemplate = async (template: BookingTemplate) => {
    await services.booking.deleteTemplate(template.id);
    await templatesChanged();
  };
  const savedBlocksChanged = () => {
    publishDataChange({ kinds: ["settings"] });
    return queryClient.invalidateQueries({ queryKey: queryKeys.bookingSavedBlocks(ws.workspace.id) });
  };
  const saveBlock = async (input: { name: string; block: BookingBlock }) => {
    await services.booking.saveBlock(ws.workspace.id, input, ws.currentUser.id);
    await savedBlocksChanged();
  };
  const deleteSavedBlock = async (saved: BookingSavedBlock) => {
    await services.booking.deleteSavedBlock(saved.id);
    await savedBlocksChanged();
  };
  const updateSavedBlock = async (saved: BookingSavedBlock, input: { name: string; block: BookingBlock }) => {
    await services.booking.updateSavedBlock(ws.workspace.id, saved.id, input);
    await savedBlocksChanged();
  };
  const savedServicesChanged = () => {
    publishDataChange({ kinds: ["settings"] });
    return queryClient.invalidateQueries({ queryKey: queryKeys.bookingSavedServices(ws.workspace.id) });
  };
  const stashService = async (service: BookingServiceType) => {
    const { replaced } = await services.booking.stashService(ws.workspace.id, service, ws.currentUser.id);
    await savedServicesChanged();
    return { replaced };
  };
  const deleteSavedService = async (saved: BookingSavedService) => {
    await services.booking.deleteSavedService(saved.id);
    await savedServicesChanged();
  };
  const duplicateSavedBlock = async (saved: BookingSavedBlock) => {
    const copy = await services.booking.duplicateSavedBlock(ws.workspace.id, saved.id, ws.currentUser.id);
    await savedBlocksChanged();
    return copy;
  };

  // The default form: what Publish changes, and what comes back after a
  // scheduled one. The form above is whatever is served today.
  const defaultLive = resolveBookingTemplate(ws.workspace);

  if (!manager && view === "editor") {
    return (
      <div className="flex h-full flex-1 items-center justify-center gap-2 text-[13px] text-muted-foreground" role="status" data-testid="booking-redirect">
        <LoaderCircle className="size-4 animate-spin" /> Opening Portal and Booking…
      </div>
    );
  }

  // A wide screen with the aside: the editor's title and way back move to the aside's top.
  const editorAside = tab === "book" && manager && admin;
  const leaveEditor = (event: React.MouseEvent) => {
    // Moving within the app raises no browser prompt, so unsaved form changes are asked about here.
    if (hasUnsavedWork() && !window.confirm("Leave without saving your changes to the form?")) event.preventDefault();
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      {/* The form is a fixed reading width, so the page is one centred column
          rather than a card pinned left and an aside pinned right with a hole
          between them. The header shares the column, and its button lines up
          with the aside's right edge. */}
      <div className={cn("mx-auto w-full max-w-[80rem] shrink-0", editorAside && "lg:hidden")}>
        <PageHeader
          title={tab === "portals" ? "Portal and Booking" : "Edit the booking form"}
          // Held to a reading width: at full width the line pushes the button onto one of its own.
          description={
            <span className="block max-w-[44rem]">
              {tab === "portals"
                ? "One link for every department. They pick whose work to look at once they are in, and book new work from the same place."
                : "Shape the form everybody books through."}
            </span>
          }
          actions={
            tab === "book" ? (
              <Button variant="ghost" asChild>
                <Link href={routes.book(ws.slug)} onClick={leaveEditor} data-testid="booking-editor-back">
                  <ArrowLeft /> Portal and Booking
                </Link>
              </Button>
            ) : !manager ? (
              // The pop-up form, signed in as them: staff book from inside the app.
              <BookViaFormButton size="default" label="Book a task" testId="book-a-task" />
            ) : undefined
          }
        />
      </div>

      {tab === "portals" && (
        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-6 sm:px-7">
          {/* pt-3: room above the cards, as a hovered card lifts and its edge and shadow must not be cut by the scroll box. */}
          <div className="mx-auto w-full max-w-[80rem]">
            <PortalAdmin />
          </div>
        </div>
      )}
      {/* On a desktop the editor card scrolls by itself under the header; on a phone the whole page scrolls.
          A manager's alone: the card's form summary reads the same form, and a member has nothing to edit. */}
      {manager && (
      <div className={cn("scrollbar-thin min-h-0 flex-1 overflow-y-auto px-4 pb-6 sm:px-7 lg:overflow-visible", editorAside && "lg:pt-6", tab !== "book" && "hidden")}>
        <p className="mb-3 text-[13px] text-muted-foreground md:hidden" data-testid="booking-editor-phone-note">Editing the form works best on a larger screen.</p>
        <div className="mx-auto grid w-full max-w-[80rem] gap-6 lg:h-full lg:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)]">
          <section ref={setEditorCard} className="scrollbar-thin w-full rounded-2xl bg-card p-3 shadow-[0_10px_40px_-12px_rgb(0_0_0/0.14),0_2px_8px_-2px_rgb(0_0_0/0.05)] sm:p-7 lg:min-h-0 lg:overflow-y-auto dark:shadow-[0_10px_40px_-12px_rgb(0_0_0/0.5)]" data-testid="book-task-card">
            {form.isLoading || draft.isLoading ? (
              <div className="flex items-center gap-2 py-10 text-[13px] text-muted-foreground" role="status">
                <LoaderCircle className="size-4 animate-spin" /> Opening the editor…
              </div>
            ) : form.isError || !form.data ? (
              <ErrorState title="Could not load the booking form." error={form.error} onRetry={() => form.refetch()} />
            ) : (
              <BookingFormEditor
                form={form.data}
                live={defaultLive}
                initial={draft.data ?? defaultLive}
                templates={templates.data ?? []}
                savedBlocks={savedBlocks.data ?? []}
                publishing={publishForm.isPending}
                onRepublished={formChanged}
                onPublish={(template, name, options) => publishForm.mutateAsync({ template, name, keepDraft: options?.keepDraft }).then(() => undefined)}
                published={{
                  name: ws.workspace.bookingFormName ?? null,
                  publishedAt: ws.workspace.bookingFormPublishedAt ?? null,
                  publishedBy: ws.userById(ws.workspace.bookingFormPublishedBy) ? ws.workspace.bookingFormPublishedBy : null,
                  bookings: ws.workspace.bookingFormBookings ?? 0,
                  builtIn: !ws.workspace.bookingForm,
                }}
                teamName={ws.workspace.creativeTeamName?.trim() || ws.workspace.name}
                onDiscardDraft={discardDraft}
                onSaveDraft={async (template) => {
                  await services.booking.saveDraft(ws.workspace.id, template);
                  await draftChanged();
                }}
                onSaveTemplate={saveTemplate}
                onDeleteTemplate={deleteTemplate}
                schedules={schedules.data ?? []}
                savedFormActions={savedFormActions}
                onSaveBlock={saveBlock}
                onDeleteSavedBlock={deleteSavedBlock}
                onUpdateSavedBlock={updateSavedBlock}
                onDuplicateSavedBlock={duplicateSavedBlock}
                savedServices={savedServices.data ?? []}
                onStashService={stashService}
                onDeleteSavedService={deleteSavedService}
                panelContainer={isMobile ? null : editorPanel}
                toolsContainer={isMobile ? null : toolsSlot}
              />
            )}
          </section>
          {admin && (
            <AdminAside
              editorSlot={setEditorPanel}
              toolsSlot={setToolsSlot}
              head={
                <div className="hidden space-y-1 pb-1 lg:block" data-testid="booking-editor-aside-head">
                  <Link href={routes.book(ws.slug)} onClick={leaveEditor} className="-ml-1.5 inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[13px] text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground" data-testid="booking-editor-back-aside">
                    <ArrowLeft className="size-3.5" /> Portal and Booking
                  </Link>
                  <h1 className="text-lg font-semibold tracking-tight">Edit the booking form</h1>
                </div>
              }
            />
          )}
        </div>
      </div>
      )}
    </div>
  );
}

/** The public link and where bookings arrive: admins only. */
function AdminAside({ editorSlot, toolsSlot, head }: { editorSlot: (node: HTMLDivElement | null) => void; toolsSlot: (node: HTMLDivElement | null) => void; head?: React.ReactNode }) {
  const ws = useWorkspace();
  // The one external form, at its short address. The origin is only known in the browser.
  const origin = React.useSyncExternalStore(subscribeNever, () => window.location.origin, () => "");
  const publicUrl = origin ? `${origin}${routes.workspaceBooking(ws.slug)}` : "";

  return (
    <aside className="scrollbar-thin space-y-3 lg:flex lg:min-h-0 lg:flex-col lg:overflow-y-auto">
      {head}
      <div ref={editorSlot} />
      {/* The public form: two buttons, nothing to read. */}
      <div className="grid gap-2" data-testid="booking-share">
        <Button asChild variant="outline" disabled={!publicUrl}>
          <a href={publicUrl || undefined} target="_blank" rel="noreferrer" data-testid="booking-public-link">
            <ExternalLink /> Open form
          </a>
        </Button>
      </div>
      {/* The editor's tools, as icons: Undo, Redo and Find (the editor puts them in), then Zoom and Editor settings. */}
      {/* Pinned to the foot of the panel: at its bottom when the panel is short, staying in view when it scrolls. */}
      <div className="flex items-center justify-between gap-1 rounded-xl border border-border/70 bg-card p-1 shadow-xs lg:sticky lg:bottom-0 lg:mt-auto" data-testid="editor-tools">
        <div ref={toolsSlot} className="flex items-center gap-0.5" />
        <span aria-hidden className="h-5 w-px bg-border/70" />
        <ZoomStepper />
        <span aria-hidden className="h-5 w-px bg-border/70" />
        <EditorSettingsButton />
      </div>
    </aside>
  );
}

/** How the editor behaves for whoever is using it, kept in this browser. */
function EditorSettingsButton() {
  const settings = useEditorSettings();
  return (
    <Popover>
      <SimpleTooltip label="Editor settings">
        <PopoverTrigger asChild>
          <Button type="button" variant="ghost" size="icon-sm" className="size-9 text-muted-foreground hover:text-foreground" aria-label="Editor settings" data-testid="booking-editor-settings">
            <Settings2 />
          </Button>
        </PopoverTrigger>
      </SimpleTooltip>
      <PopoverContent align="end" side="top" className="w-80 space-y-3 p-3" data-testid="booking-editor-settings-panel">
        <p className="label-quiet">Editor settings</p>
        <SettingRow label="Fade other blocks" hint="While you type in one, the rest fade back." checked={settings.fadeOthers} onChange={(on) => setEditorSetting("fadeOthers", on)} testId="editor-setting-fade" />
        <div className={cn("flex items-center justify-between gap-3 pl-3 text-[13px]", !settings.fadeOthers && "opacity-50")}>
          <span className="text-muted-foreground">Fade strength</span>
          <div role="radiogroup" aria-label="Fade strength" className="inline-flex rounded-lg border border-border/70 bg-surface p-0.5">
            {(["light", "strong"] as const).map((level) => (
              <button
                key={level}
                type="button"
                role="radio"
                aria-checked={settings.fadeStrength === level}
                disabled={!settings.fadeOthers}
                onClick={() => setEditorSetting("fadeStrength", level)}
                className={cn("rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors", settings.fadeStrength === level ? "state-on" : "text-muted-foreground hover:text-foreground")}
                data-testid={`editor-setting-fade-${level}`}
              >
                {level}
              </button>
            ))}
          </div>
        </div>
        <SettingRow label="Ask before deleting" hint="A block, or a follow-up, goes only after you confirm." checked={settings.confirmDelete} onChange={(on) => setEditorSetting("confirmDelete", on)} testId="editor-setting-confirm-delete" />
        <SettingRow label="Show question numbers" hint="The numbers the form and the brief use." checked={settings.showNumbers} onChange={(on) => setEditorSetting("showNumbers", on)} testId="editor-setting-numbers" />
      </PopoverContent>
    </Popover>
  );
}

/** Zoom in the toolbar: out, the level (a click goes back to 100%), in. Ctrl + scroll over the form does the same. */
function ZoomStepper() {
  const zoom = editorZoom(useEditorSettings().zoom);
  const set = (value: number) => setEditorSetting("zoom", editorZoom(value));
  const step = "size-9 text-muted-foreground hover:text-foreground";
  return (
    <div className="flex items-center" role="group" aria-label="Zoom" data-testid="booking-editor-zoom">
      <SimpleTooltip label="Zoom out">
        <Button type="button" variant="ghost" size="icon-sm" className={step} onClick={() => set(zoom - EDITOR_ZOOM.step)} disabled={zoom <= EDITOR_ZOOM.min} aria-label="Zoom out" data-testid="editor-setting-zoom-out">
          <ZoomOut />
        </Button>
      </SimpleTooltip>
      <SimpleTooltip label="Back to 100%">
        <button type="button" onClick={() => set(100)} className="h-9 w-12 rounded-md text-center text-xs font-medium text-foreground/80 tabular-nums transition-colors hover:bg-accent" aria-label={`Zoom ${zoom}%, back to 100%`} data-testid="editor-setting-zoom">
          {zoom}%
        </button>
      </SimpleTooltip>
      <SimpleTooltip label="Zoom in">
        <Button type="button" variant="ghost" size="icon-sm" className={step} onClick={() => set(zoom + EDITOR_ZOOM.step)} disabled={zoom >= EDITOR_ZOOM.max} aria-label="Zoom in" data-testid="editor-setting-zoom-in">
          <ZoomIn />
        </Button>
      </SimpleTooltip>
    </div>
  );
}

function SettingRow({ label, hint, checked, onChange, testId }: { label: string; hint: string; checked: boolean; onChange: (on: boolean) => void; testId: string }) {
  return (
    <label className="flex items-start justify-between gap-3 text-[13px]">
      <span className="min-w-0">
        {label}
        <span className="block text-2xs text-muted-foreground">{hint}</span>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} data-testid={testId} />
    </label>
  );
}

function subscribeNever(): () => void {
  return () => {};
}
