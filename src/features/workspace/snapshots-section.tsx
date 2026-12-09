"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, Download, History, LoaderCircle, RotateCcw, ShieldAlert, Trash2, Upload } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { BlockingScreen } from "@/components/shared/blocking-screen";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SimpleTooltip } from "@/components/ui/tooltip";
import { callApi } from "@/data/supabase/api-call";
import { useWorkspace } from "@/features/workspace/workspace-context";
import { getSupabaseClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

/** What the server says about one snapshot (src/server/snapshots.ts). */
interface SnapshotSummary {
  id: string;
  name: string;
  kind: "manual" | "before_restore" | "before_wipe" | "before_delete" | "before_change" | "before_remove" | "upload";
  createdAt: string;
  createdByName: string | null;
  appVersion: string | null;
  sizeBytes: number;
  rowCount: number;
  tableCount: number;
  restoredAt: string | null;
  restoredByName: string | null;
  /** Where the file is kept: file storage, or still in the database (older snapshots, or Storage was down). */
  stored?: "storage" | "database";
}

/** What one move of files out of the database did (POST /api/snapshots/move). */
interface MoveResult {
  moved: number;
  left: number;
  freedBytes: number;
}

const snapshotsKey = (workspaceId: string) => ["snapshots", workspaceId] as const;

async function bearer(): Promise<string> {
  const { data } = await getSupabaseClient().auth.getSession();
  if (!data.session) throw new Error("Your session has expired. Sign in again.");
  return `Bearer ${data.session.access_token}`;
}

/** Reads the `{ error }` a route handler writes, for a request made without callApi. */
async function failure(response: Response): Promise<Error> {
  try {
    const body = (await response.json()) as { error?: string };
    return new Error(body.error ?? `Request failed (${response.status})`);
  } catch {
    return new Error(`Request failed (${response.status})`);
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/**
 * Snapshots of everything the workspace holds, for admins.
 *
 * Taking one saves every table into one file kept in file storage, apart from
 * the database it copies. Older snapshots kept their file in the database; the
 * list moves them across when an Owner opens it. Any of them
 * can be downloaded, and a file downloaded before can be uploaded back. A
 * restore asks for a typed confirmation and snapshots the present first, so it
 * can itself be undone from this list.
 */
export function SnapshotsSection() {
  const ws = useWorkspace();
  const workspaceId = ws.workspace.id;
  const queryClient = useQueryClient();
  const [name, setName] = React.useState("");
  const [restoring, setRestoring] = React.useState<SnapshotSummary | null>(null);
  const [deleting, setDeleting] = React.useState<SnapshotSummary | null>(null);
  const [clearing, setClearing] = React.useState(false);
  const [clearTyped, setClearTyped] = React.useState("");
  const [downloading, setDownloading] = React.useState<string | null>(null);
  const fileInput = React.useRef<HTMLInputElement>(null);

  const list = useQuery({
    queryKey: snapshotsKey(workspaceId),
    queryFn: () => callApi<{ snapshots: SnapshotSummary[] }>(`/api/snapshots?workspaceId=${workspaceId}`, { method: "GET" }, { auth: "required" }).then((r) => r.snapshots),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: snapshotsKey(workspaceId) });

  // Files still in the database go to file storage, a batch per call, until none are left.
  const move = useMutation({
    mutationFn: async () => {
      const total = { moved: 0, left: 0, freedBytes: 0 };
      for (let round = 0; round < 20; round++) {
        const result = await callApi<MoveResult>(`/api/snapshots/move?workspaceId=${workspaceId}`, { method: "POST" }, { auth: "required" });
        total.moved += result.moved;
        total.freedBytes += result.freedBytes;
        total.left = result.left;
        if (result.left === 0 || result.moved === 0) break;
      }
      return total;
    },
    onSuccess: async ({ moved, freedBytes }) => {
      await refresh();
      if (moved > 0) toast.success(`${moved} snapshot${moved === 1 ? "" : "s"} moved to file storage`, { description: `${formatBytes(freedBytes)} freed in the database.` });
    },
    onError: async (error) => {
      await refresh();
      toast.error(error instanceof Error ? error.message : "Could not move the snapshots to file storage");
    },
  });
  const inDatabase = (list.data ?? []).filter((s) => s.stored === "database").length;
  const { mutate: startMove, isPending: moving } = move;
  const moveTried = React.useRef(false);
  React.useEffect(() => {
    // Once per visit: after a failure the list offers the move again rather than retrying on its own.
    if (inDatabase === 0 || moveTried.current) return;
    moveTried.current = true;
    startMove();
  }, [inDatabase, startMove]);

  const take = useMutation({
    mutationFn: () => callApi<{ snapshot: SnapshotSummary }>("/api/snapshots", { method: "POST", body: JSON.stringify({ workspaceId, name: name.trim() || undefined }) }, { auth: "required" }),
    onSuccess: async ({ snapshot }) => {
      setName("");
      await refresh();
      toast.success("Snapshot taken", { description: `${snapshot.rowCount.toLocaleString()} rows, ${formatBytes(snapshot.sizeBytes)}` });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not take a snapshot"),
  });

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const response = await fetch(`/api/snapshots/upload?workspaceId=${workspaceId}&name=${encodeURIComponent(file.name)}`, {
        method: "POST",
        headers: { Authorization: await bearer(), "Content-Type": "application/octet-stream" },
        body: file,
      });
      if (!response.ok) throw await failure(response);
      return ((await response.json()) as { snapshot: SnapshotSummary }).snapshot;
    },
    onSuccess: async (snapshot) => {
      await refresh();
      toast.success("Snapshot uploaded", { description: `${snapshot.name} is ready to restore.` });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not upload that file"),
  });

  const download = async (snapshot: SnapshotSummary) => {
    setDownloading(snapshot.id);
    try {
      const response = await fetch(`/api/snapshots/${snapshot.id}/download?workspaceId=${workspaceId}`, { headers: { Authorization: await bearer() } });
      if (!response.ok) throw await failure(response);
      const filename = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "")?.[1] ?? "streamline-snapshot.json.gz";
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not download the snapshot");
    } finally {
      setDownloading(null);
    }
  };

  const snapshots = list.data ?? [];
  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-border/70 bg-card p-4 shadow-xs">
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            take.mutate();
          }}
        >
          <div className="grid min-w-56 flex-1 gap-1.5">
            <Label htmlFor="snapshot-name">Name</Label>
            <Input id="snapshot-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Snapshot, with today's date" maxLength={120} data-testid="snapshot-name" />
          </div>
          <Button type="submit" disabled={take.isPending} data-testid="snapshot-take">
            {take.isPending ? <LoaderCircle className="animate-spin" /> : <Camera />} {take.isPending ? "Taking…" : "Take snapshot"}
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".gz,.json,application/gzip,application/json"
            hidden
            aria-label="Choose a snapshot file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) upload.mutate(file);
              e.target.value = "";
            }}
          />
          <Button type="button" variant="outline" disabled={upload.isPending} onClick={() => fileInput.current?.click()} data-testid="snapshot-upload">
            {upload.isPending ? <LoaderCircle className="animate-spin" /> : <Upload />} Upload file
          </Button>
        </form>
      </section>

      <section className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-xs" data-testid="snapshot-list">
        {snapshots.length > 0 && (
          // The list's own header: how many and how much, and the one action on all of them.
          <div className="flex items-center gap-3 border-b border-border/60 bg-surface/50 px-4 py-2">
            <p className="flex-1 text-2xs text-muted-foreground tabular" data-testid="snapshot-total">
              {snapshots.length} snapshot{snapshots.length === 1 ? "" : "s"} · {formatBytes(snapshots.reduce((sum, s) => sum + s.sizeBytes, 0))}
              {inDatabase > 0 && (
                <span data-testid="snapshot-in-database">
                  {" "}
                  · {inDatabase} still in the database{moving ? ", moving to file storage…" : ""}
                </span>
              )}
            </p>
            {inDatabase > 0 && !moving && (
              <Button variant="ghost" size="sm" className="h-7 text-muted-foreground" onClick={() => startMove()} data-testid="snapshot-move">
                Move to file storage
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-muted-foreground hover:text-destructive"
              onClick={() => {
                setClearTyped("");
                setClearing(true);
              }}
              data-testid="snapshot-clear"
            >
              <Trash2 /> Delete all
            </Button>
          </div>
        )}
        {list.isLoading ? (
          <div className="h-32 animate-pulse" aria-hidden />
        ) : list.error ? (
          <p className="p-4 text-[13px] text-destructive">{list.error instanceof Error ? list.error.message : "Could not load the snapshots"}</p>
        ) : snapshots.length === 0 ? (
          <p className="p-6 text-center text-[13px] text-muted-foreground">No snapshots yet.</p>
        ) : (
          <ul className="divide-y divide-border/60">
            {snapshots.map((snapshot) => (
              <li key={snapshot.id} className="flex items-center gap-3 px-4 py-3" data-testid="snapshot-row">
                <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", snapshot.kind === "before_restore" || snapshot.kind === "before_wipe" || snapshot.kind === "before_delete" || snapshot.kind === "before_change" || snapshot.kind === "before_remove" ? "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" : "bg-surface text-muted-foreground")} aria-hidden>
                  {snapshot.kind === "upload" ? <Upload className="size-4" /> : snapshot.kind === "before_restore" || snapshot.kind === "before_wipe" || snapshot.kind === "before_delete" || snapshot.kind === "before_change" || snapshot.kind === "before_remove" ? <History className="size-4" /> : <Camera className="size-4" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 text-[13px] font-medium">
                    <span className="truncate">{snapshot.name}</span>
                    {snapshot.kind === "before_restore" && <Badge variant="muted">Before a restore</Badge>}
                    {snapshot.kind === "before_wipe" && <Badge variant="muted">Before a wipe</Badge>}
                    {snapshot.kind === "before_delete" && <Badge variant="muted">Before a delete</Badge>}
                    {snapshot.kind === "before_change" && <Badge variant="muted">Before a department change</Badge>}
                    {snapshot.kind === "before_remove" && <Badge variant="muted">Before removing someone</Badge>}
                    {snapshot.kind === "upload" && <Badge variant="muted">Uploaded</Badge>}
                    {snapshot.restoredAt && (
                      <SimpleTooltip label={`Restored ${formatWhen(snapshot.restoredAt)}${snapshot.restoredByName ? ` by ${snapshot.restoredByName}` : ""}`}>
                        <Badge variant="primary">Restored</Badge>
                      </SimpleTooltip>
                    )}
                  </p>
                  <p className="text-2xs text-muted-foreground tabular">
                    {formatWhen(snapshot.createdAt)}
                    {snapshot.createdByName ? ` · ${snapshot.createdByName}` : ""} · {snapshot.rowCount.toLocaleString()} rows · {formatBytes(snapshot.sizeBytes)}
                  </p>
                </div>
                <SimpleTooltip label="Download">
                  <Button variant="ghost" size="icon-sm" aria-label={`Download ${snapshot.name}`} disabled={downloading === snapshot.id} onClick={() => void download(snapshot)} data-testid="snapshot-download">
                    {downloading === snapshot.id ? <LoaderCircle className="animate-spin" /> : <Download />}
                  </Button>
                </SimpleTooltip>
                <Button variant="outline" size="sm" onClick={() => setRestoring(snapshot)} data-testid="snapshot-restore">
                  <RotateCcw /> Restore
                </Button>
                <SimpleTooltip label="Delete">
                  <Button variant="ghost" size="icon-sm" aria-label={`Delete ${snapshot.name}`} onClick={() => setDeleting(snapshot)} data-testid="snapshot-delete">
                    <Trash2 />
                  </Button>
                </SimpleTooltip>
              </li>
            ))}
          </ul>
        )}
      </section>

      <RestoreDialog snapshot={restoring} onClose={() => setRestoring(null)} />
      <ConfirmDialog
        open={clearing}
        onOpenChange={setClearing}
        title={`Delete all ${snapshots.length} snapshots?`}
        description="They are deleted from the server for good. Download any you want to keep first."
        confirmLabel="Delete all"
        destructive
        confirmDisabled={clearTyped.trim() !== CLEAR_WORD}
        onConfirm={async () => {
          try {
            const { deleted, freedBytes } = await callApi<{ deleted: number; freedBytes: number }>(
              `/api/snapshots?workspaceId=${workspaceId}&confirm=${CLEAR_WORD}`,
              { method: "DELETE" },
              { auth: "required" },
            );
            await refresh();
            toast.success(`${deleted} snapshot${deleted === 1 ? "" : "s"} deleted`, { description: `${formatBytes(freedBytes)} freed.` });
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not delete the snapshots");
          }
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="snapshot-clear-confirm">
            Type <span className="font-mono font-semibold">{CLEAR_WORD}</span> to confirm
          </Label>
          <Input id="snapshot-clear-confirm" value={clearTyped} onChange={(e) => setClearTyped(e.target.value)} autoComplete="off" spellCheck={false} className="font-mono" data-testid="snapshot-clear-confirm" />
        </div>
      </ConfirmDialog>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete “${deleting?.name ?? ""}”?`}
        description="The snapshot and its file are gone for good. Download it first to keep a copy."
        confirmLabel="Delete snapshot"
        destructive
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await callApi(`/api/snapshots/${deleting.id}?workspaceId=${workspaceId}`, { method: "DELETE" }, { auth: "required" });
            await refresh();
            toast.success("Snapshot deleted");
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not delete the snapshot");
          }
        }}
      />
    </div>
  );
}

/** The word typed to delete every snapshot; the server checks the same (CLEAR_SNAPSHOTS_WORD). */
const CLEAR_WORD = "DELETE";

/** The word typed to confirm a restore; the server checks the same (RESTORE_CONFIRM_WORD). */
const CONFIRM_WORD = "RESTORE";

/**
 * The one step that changes everything, behind a typed confirmation (the
 * password check is off while the app is tried out; see RESTORE_NEEDS_PASSWORD).
 * While it runs, the whole app is covered and nothing else can be done; once it
 * is done the page reloads, so nothing on screen is left over from before.
 */
function RestoreDialog({ snapshot, onClose }: { snapshot: SnapshotSummary | null; onClose: () => void }) {
  const ws = useWorkspace();
  const queryClient = useQueryClient();
  const [typed, setTyped] = React.useState("");
  const [done, setDone] = React.useState<number | null>(null);
  const restore = useMutation({
    mutationFn: () =>
      callApi<{ rowCount: number; skippedTables: string[] }>(
        `/api/snapshots/${snapshot!.id}/restore`,
        { method: "POST", body: JSON.stringify({ workspaceId: ws.workspace.id, confirm: typed.trim() }) },
        { auth: "required" },
      ),
    onSuccess: (result) => {
      setDone(result.rowCount);
      queryClient.clear();
      setTimeout(() => window.location.reload(), 1200);
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not restore the snapshot"),
  });
  const close = () => {
    setTyped("");
    onClose();
  };
  const ready = typed.trim() === CONFIRM_WORD;
  const busy = restore.isPending || done !== null;

  return (
    <>
      <Dialog open={snapshot !== null && !busy} onOpenChange={(open) => !open && !busy && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldAlert className="size-5 text-destructive" /> Restore “{snapshot?.name}”?
            </DialogTitle>
            <DialogDescription>
              Every workspace goes back to {snapshot ? formatWhen(snapshot.createdAt) : ""}, for everyone. The current state is saved as a snapshot first.
            </DialogDescription>
          </DialogHeader>
          <form
            id="snapshot-restore-form"
            className="grid gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (ready) restore.mutate();
            }}
          >
            <Label htmlFor="snapshot-confirm">
              Type <span className="font-mono font-semibold">{CONFIRM_WORD}</span> to confirm
            </Label>
            <Input id="snapshot-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} autoFocus className="font-mono" data-testid="snapshot-confirm" />
          </form>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" form="snapshot-restore-form" variant="destructive" disabled={!ready} data-testid="snapshot-restore-confirm">
              <RotateCcw /> Restore
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {busy && snapshot && (
        <BlockingScreen
          title={`Restoring “${snapshot.name}”`}
          detail="Saving the current state, then putting every table back. Keep this tab open."
          done={done === null ? null : { title: "Restored", detail: `${done.toLocaleString()} rows put back. Reloading…` }}
        />
      )}
    </>
  );
}
