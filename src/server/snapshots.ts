import { randomUUID } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";
import { z } from "zod";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { HttpError } from "@/server/http";

/**
 * Snapshots of the whole database: every table in the public schema, in one
 * gzipped JSON file. The file is an object in the private `snapshots` Storage
 * bucket and `workspace_snapshots` holds what the list shows (0071, 0168);
 * rows from before 0168, and any taken while Storage could not be reached,
 * keep the file in the row until moveSnapshotsToStorage moves it.
 *
 * Everything means everything the app stores — boards, tasks, values, assets,
 * comments, activity, people's profiles and memberships, settings, portals,
 * automations and their history — as rows. What it does not hold is what
 * lives outside the public schema: sign-in accounts and their passwords
 * (Supabase Auth), and uploaded pictures (Storage), which a restore leaves as
 * they are.
 *
 * Talks to Postgres directly rather than through PostgREST: a snapshot has to
 * be read in one consistent transaction, and a restore has to empty and refill
 * every table in one, with triggers held off so refilling a table does not
 * fire the automations the rows once fired.
 *
 * A snapshot is of every workspace at once, and a restore puts every
 * workspace back. That is why snapshots are the Owners' alone: an admin runs
 * one workspace, and neither sees nor rolls back the others. The workspace id
 * on a snapshot records where it was taken from, nothing more.
 */

/** Never in a snapshot: the migration ledger belongs to the schema, the snapshots to themselves. */
const EXCLUDED_TABLES = new Set(["schema_migrations", "workspace_snapshots"]);

export const SNAPSHOT_FORMAT = "streamline-snapshot";
const SNAPSHOT_VERSION = 1;
/** The private bucket snapshot files live in (0168). Only the service role reaches it. */
export const SNAPSHOT_BUCKET = "snapshots";
/** Where a snapshot's file lives in the bucket: its id, so a row always knows its file. */
export function snapshotFilePath(id: string): string {
  return `${id}.json.gz`;
}
/** Rows per INSERT when refilling a table. */
const INSERT_CHUNK = 500;

export const snapshotWorkspaceSchema = z.object({ workspaceId: z.uuid() });
export const createSnapshotSchema = z.object({ workspaceId: z.uuid(), name: z.string().trim().max(120).optional() });
/**
 * What a restore asks for before it wipes anything. For now the word below,
 * typed out: the admin's password check (`verifyPassword`) is switched off
 * while the app is tried out, and comes back by setting this to true.
 */
export const RESTORE_NEEDS_PASSWORD = false;
export const RESTORE_CONFIRM_WORD = "RESTORE";
export const restoreSnapshotSchema = z.object({ workspaceId: z.uuid(), password: z.string().max(200).optional(), confirm: z.string().max(40).optional() });

/** Held for the length of a restore or a wipe, so two of them never run over each other. */
const RESTORE_LOCK = 7_441_902;

export const wipeBoardsSchema = z.object({
  workspaceId: z.uuid(),
  password: z.string({ error: "Enter your password." }).min(1, "Enter your password.").max(200),
  /** Start the ticket series again, so the next task is number 1. Safe only because the wipe leaves no task to clash with. */
  resetTickets: z.boolean().optional().default(false),
});

export interface SnapshotSummary {
  id: string;
  name: string;
  kind: "manual" | "before_restore" | "before_wipe" | "before_delete" | "before_change" | "before_remove" | "upload";
  createdAt: string;
  createdByName: string | null;
  appVersion: string | null;
  schemaVersion: string | null;
  sizeBytes: number;
  rowCount: number;
  tableCount: number;
  restoredAt: string | null;
  restoredByName: string | null;
  /** Where the file is kept: file storage, or still in the database row (older snapshots, or Storage was down). */
  stored: "storage" | "database";
}

interface Caller {
  userId: string;
  email: string | null;
  name: string;
}

/** A database on this machine (a disposable local stack) speaks no TLS; every other one must. */
function sslFor(url: string): "require" | false {
  try {
    return ["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname) ? false : "require";
  } catch {
    return "require";
  }
}
let client: postgres.Sql | null = null;

function db(): postgres.Sql {
  if (client) return client;
  const url = process.env.SUPABASE_DB_URL?.trim();
  if (!url) throw new HttpError(503, "Snapshots are not configured on this server: set SUPABASE_DB_URL in the deployment's environment variables.");
  client = postgres(url, { prepare: false, ssl: sslFor(url), max: 1, idle_timeout: 20, connect_timeout: 15 });
  return client;
}

/** A table or column name as SQL, from the catalogue and checked, never from a request. */
function ident(name: string): string {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new HttpError(500, `Unexpected identifier: ${name}`);
  return `"${name}"`;
}

/** The signed-in caller, who must be an Owner: snapshots hold and restore every workspace. */
export async function requireSnapshotOwner(request: Request, what = "manage snapshots"): Promise<Caller> {
  const header = request.headers.get("authorization") ?? "";
  const jwt = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!jwt) throw new HttpError(401, `Sign in to ${what}.`);
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin.auth.getUser(jwt);
  if (error || !data.user) throw new HttpError(401, "Your session has expired. Sign in again.");
  const [owner] = await db()<{ display_name: string | null; deactivated_at: Date | null }[]>`
    select p.display_name, p.deactivated_at
    from public.app_owners o join public.profiles p on p.id = o.user_id
    where o.user_id = ${data.user.id}`;
  if (!owner || owner.deactivated_at) throw new HttpError(403, `Only Owners can ${what}.`);
  return { userId: data.user.id, email: data.user.email ?? null, name: owner.display_name ?? data.user.email ?? "An Owner" };
}

/** The signed-in caller, who must be an active Owner of the workspace: wiping every board is the Owner's alone. */
export async function requireSnapshotAdmin(request: Request, workspaceId: string): Promise<Caller> {
  const header = request.headers.get("authorization") ?? "";
  const jwt = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!jwt) throw new HttpError(401, "Sign in to manage snapshots.");
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin.auth.getUser(jwt);
  if (error || !data.user) throw new HttpError(401, "Your session has expired. Sign in again.");
  const [membership] = await db()<{ role: string; status: string; display_name: string | null }[]>`
    select m.role, m.status, p.display_name
    from public.workspace_members m left join public.profiles p on p.id = m.user_id
    where m.workspace_id = ${workspaceId} and m.user_id = ${data.user.id}`;
  if (!membership || membership.status !== "ACTIVE" || membership.role !== "OWNER") {
    throw new HttpError(403, "Only the workspace's Owner can do this.");
  }
  return { userId: data.user.id, email: data.user.email ?? null, name: membership.display_name ?? data.user.email ?? "An admin" };
}

/**
 * The caller's own password, checked by signing in with it on a throwaway
 * client. The session that sign-in makes is signed out again on the spot, and
 * only that one: the browser the caller is using stays signed in.
 */
async function verifyPassword(caller: Caller, password: string): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anon) throw new HttpError(503, "Sign-in is not configured on this server.");
  if (!caller.email) throw new HttpError(400, "Your account has no email to check a password against.");
  const probe = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await probe.auth.signInWithPassword({ email: caller.email, password });
  if (error || data.user?.id !== caller.userId) throw new HttpError(403, "That password is not right.");
  await probe.auth.signOut({ scope: "local" }).catch(() => undefined);
}

/** The public tables a snapshot covers, each with the columns that can be written. */
async function tablesNow(sql: postgres.Sql | postgres.TransactionSql): Promise<Map<string, string[]>> {
  const rows = await sql<{ table_name: string; column_name: string }[]>`
    select c.table_name, c.column_name
    from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
    where c.table_schema = 'public' and t.table_type = 'BASE TABLE' and c.is_generated = 'NEVER'
    order by c.table_name, c.ordinal_position`;
  const tables = new Map<string, string[]>();
  for (const row of rows) {
    if (EXCLUDED_TABLES.has(row.table_name)) continue;
    const columns = tables.get(row.table_name) ?? [];
    columns.push(row.column_name);
    tables.set(row.table_name, columns);
  }
  return tables;
}

interface Captured {
  file: Buffer;
  tableCounts: Record<string, number>;
  rowCount: number;
  schemaVersion: string | null;
}

/**
 * Reads every table in one repeatable-read transaction, so the snapshot is the
 * database at one instant rather than a table here and a table a second later.
 * The rows arrive as JSON text from Postgres and go into the file as they are.
 */
export async function capture(meta: { name: string; createdAt: string; createdByName: string }): Promise<Captured> {
  return db().begin("isolation level repeatable read read only", async (tx) => {
    const tables = await tablesNow(tx);
    // The last migration, not the last policy file: "policies/…" sorts after "migrations/…".
    const [ledger] = await tx<{ name: string }[]>`select name from public.schema_migrations where name like 'migrations/%' order by name desc limit 1`;
    const tableCounts: Record<string, number> = {};
    const parts: string[] = [];
    for (const table of [...tables.keys()].sort()) {
      const [row] = await tx.unsafe<{ n: number; rows: string }[]>(`select count(*)::int as n, coalesce(json_agg(t), '[]'::json)::text as rows from public.${ident(table)} t`);
      tableCounts[table] = row?.n ?? 0;
      parts.push(`${JSON.stringify(table)}:${row?.rows ?? "[]"}`);
    }
    const header = {
      format: SNAPSHOT_FORMAT,
      version: SNAPSHOT_VERSION,
      name: meta.name,
      createdAt: meta.createdAt,
      createdBy: meta.createdByName,
      appVersion: process.env.NEXT_PUBLIC_APP_VERSION ?? null,
      schemaVersion: ledger?.name ?? null,
      tableCounts,
    };
    const json = `${JSON.stringify(header).slice(0, -1)},"tables":{${parts.join(",")}}}`;
    return {
      file: gzipSync(Buffer.from(json, "utf8"), { level: 9 }),
      tableCounts,
      rowCount: Object.values(tableCounts).reduce((a, b) => a + b, 0),
      schemaVersion: ledger?.name ?? null,
    };
  });
}

interface SnapshotRow {
  id: string;
  name: string;
  kind: SnapshotSummary["kind"];
  created_at: Date;
  created_by_name: string | null;
  app_version: string | null;
  schema_version: string | null;
  size_bytes: string | number;
  row_count: number;
  table_counts: Record<string, number>;
  restored_at: Date | null;
  restored_by_name: string | null;
  file_path: string | null;
}

function summary(row: SnapshotRow): SnapshotSummary {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    createdAt: row.created_at.toISOString(),
    createdByName: row.created_by_name,
    appVersion: row.app_version,
    schemaVersion: row.schema_version,
    sizeBytes: Number(row.size_bytes),
    rowCount: row.row_count,
    tableCount: Object.keys(row.table_counts ?? {}).length,
    restoredAt: row.restored_at ? row.restored_at.toISOString() : null,
    restoredByName: row.restored_by_name,
    stored: row.file_path ? "storage" : "database",
  };
}

const SUMMARY_COLUMNS = ["id", "name", "kind", "created_at", "created_by_name", "app_version", "schema_version", "size_bytes", "row_count", "table_counts", "restored_at", "restored_by_name", "file_path"];

function bucket() {
  return getSupabaseAdminClient().storage.from(SNAPSHOT_BUCKET);
}

/** The bucket as 0168 makes it, for when the migration could not (no rights on the storage schema). */
const BUCKET_SETTINGS = { public: false, fileSizeLimit: 52_428_800, allowedMimeTypes: ["application/gzip"] };

/**
 * Puts a snapshot's file in the bucket, replacing one already at that path. A
 * missing bucket is made, private, and the upload tried once more.
 */
async function putFile(path: string, file: Buffer): Promise<void> {
  const upload = () => bucket().upload(path, file, { contentType: "application/gzip", upsert: true });
  let { error } = await upload();
  if (error && /bucket not found/i.test(error.message)) {
    const made = await getSupabaseAdminClient().storage.createBucket(SNAPSHOT_BUCKET, BUCKET_SETTINGS);
    if (made.error && !/already exists/i.test(made.error.message)) throw new Error(`the snapshots bucket could not be made: ${made.error.message}`);
    ({ error } = await upload());
  }
  if (error) throw new Error(error.message);
}

async function getFile(path: string): Promise<Buffer> {
  const { data, error } = await bucket().download(path);
  if (error || !data) throw new HttpError(503, "The snapshot's file could not be read from file storage. Try again in a moment.");
  return Buffer.from(await data.arrayBuffer());
}

/** Removes files from the bucket. Best effort: the rows are gone either way, and a stray file only takes space. */
async function removeFiles(paths: Array<string | null>): Promise<void> {
  const list = paths.filter((p): p is string => !!p);
  for (let i = 0; i < list.length; i += 500) {
    const { error } = await bucket().remove(list.slice(i, i + 500));
    if (error) console.warn("[snapshots] removing files from storage failed:", error.message);
  }
}

/** A snapshot's file, from wherever it is kept. */
async function fileOf(row: { file: Buffer | null; file_path: string | null }): Promise<Buffer> {
  if (row.file_path) return getFile(row.file_path);
  if (row.file) return row.file;
  throw new HttpError(500, "That snapshot has no file.");
}

/** Every snapshot, whichever workspace it was taken from: each one holds them all. */
export async function listSnapshots(_workspaceId?: string): Promise<SnapshotSummary[]> {
  const sql = db();
  const rows = await sql<SnapshotRow[]>`select ${sql(SUMMARY_COLUMNS)} from public.workspace_snapshots order by created_at desc`;
  return rows.map(summary);
}

/**
 * Keeps a snapshot: its file in the bucket, its row in the table. When the
 * bucket cannot be reached the file goes in the row instead, as before 0168,
 * so a safety snapshot (before a restore, wipe or delete) never fails for it;
 * the next move takes it across.
 */
async function store(workspaceId: string, caller: Caller, kind: SnapshotSummary["kind"], name: string, captured: Captured, appVersion: string | null): Promise<SnapshotSummary> {
  const id = randomUUID();
  let path: string | null = snapshotFilePath(id);
  try {
    await putFile(path, captured.file);
  } catch (error) {
    console.warn("[snapshots] file storage unavailable, keeping the file in the database:", error instanceof Error ? error.message : error);
    path = null;
  }
  try {
    const [row] = await db()<SnapshotRow[]>`
      insert into public.workspace_snapshots (id, workspace_id, name, kind, created_by, created_by_name, app_version, schema_version, size_bytes, row_count, table_counts, file, file_path)
      values (${id}, ${workspaceId}, ${name}, ${kind}, ${caller.userId}, ${caller.name}, ${appVersion}, ${captured.schemaVersion}, ${captured.file.length}, ${captured.rowCount}, ${db().json(captured.tableCounts)}, ${path ? null : captured.file}, ${path})
      returning ${db()(SUMMARY_COLUMNS)}`;
    return summary(row!);
  } catch (error) {
    if (path) await removeFiles([path]);
    throw error;
  }
}

function defaultName(date: Date): string {
  return `Snapshot ${date.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: process.env.AUTOMATION_TIMEZONE || "Asia/Ho_Chi_Minh" })}`;
}

export async function createSnapshot(workspaceId: string, caller: Caller, name?: string, kind: SnapshotSummary["kind"] = "manual"): Promise<SnapshotSummary> {
  const now = new Date();
  const title = name?.trim() || defaultName(now);
  const captured = await capture({ name: title, createdAt: now.toISOString(), createdByName: caller.name });
  return store(workspaceId, caller, kind, title, captured, process.env.NEXT_PUBLIC_APP_VERSION ?? null);
}

export async function snapshotFile(_workspaceId: string, id: string): Promise<{ name: string; createdAt: string; file: Buffer }> {
  const [row] = await db()<{ name: string; created_at: Date; file: Buffer | null; file_path: string | null }[]>`select name, created_at, file, file_path from public.workspace_snapshots where id = ${id}`;
  if (!row) throw new HttpError(404, "That snapshot no longer exists.");
  return { name: row.name, createdAt: row.created_at.toISOString(), file: await fileOf(row) };
}

export async function deleteSnapshot(_workspaceId: string, id: string): Promise<void> {
  const rows = await db()<{ file_path: string | null }[]>`delete from public.workspace_snapshots where id = ${id} returning file_path`;
  if (rows.length === 0) throw new HttpError(404, "That snapshot no longer exists.");
  await removeFiles(rows.map((r) => r.file_path));
}

/** The word typed to delete every snapshot; the Snapshots page asks for the same. */
export const CLEAR_SNAPSHOTS_WORD = "DELETE";

/**
 * Gives the space files in rows took back to the database: a VACUUM FULL, not
 * the plain kind, which would only leave it for reuse. It locks only this
 * table, for a moment, and is best effort.
 */
async function reclaimSpace(): Promise<void> {
  try {
    await db().unsafe("vacuum full public.workspace_snapshots");
  } catch (error) {
    console.warn("[snapshots] vacuum failed:", error instanceof Error ? error.message : error);
  }
}

/**
 * Deletes every snapshot, of every workspace (they are one list), files and
 * all, and gives back the space any files still in rows took.
 */
export async function clearSnapshots(): Promise<{ deleted: number; freedBytes: number }> {
  const rows = await db()<{ size_bytes: number; file_path: string | null }[]>`delete from public.workspace_snapshots returning size_bytes, file_path`;
  await removeFiles(rows.map((r) => r.file_path));
  await reclaimSpace();
  return { deleted: rows.length, freedBytes: rows.reduce((sum, r) => sum + Number(r.size_bytes), 0) };
}

export interface MoveResult {
  moved: number;
  /** Snapshots whose file is still in the database: not reached within the time, or the move failed. */
  left: number;
  /** Bytes of files no longer in the database. */
  freedBytes: number;
}

/**
 * Moves files still kept in rows into the bucket, oldest first, for as long as
 * `budgetMs` allows; the Snapshots page calls again while any are left. Each
 * file is read back from the bucket and compared before the row lets go of its
 * copy, so a snapshot is never left without one. Once none are left, the space
 * goes back to the database.
 */
export async function moveSnapshotsToStorage(budgetMs = 20_000): Promise<MoveResult> {
  const started = Date.now();
  const sql = db();
  const waiting = await sql<{ id: string }[]>`select id from public.workspace_snapshots where file_path is null order by created_at`;
  let moved = 0;
  let freedBytes = 0;
  for (const { id } of waiting) {
    if (Date.now() - started > budgetMs) break;
    const [row] = await sql<{ file: Buffer | null }[]>`select file from public.workspace_snapshots where id = ${id} and file_path is null`;
    if (!row?.file) continue;
    const path = snapshotFilePath(id);
    try {
      await putFile(path, row.file);
      const copy = await getFile(path);
      if (!copy.equals(row.file)) throw new Error("the copy in file storage does not match");
    } catch (error) {
      throw new HttpError(503, `Could not move a snapshot to file storage: ${error instanceof Error ? error.message : String(error)}`);
    }
    const done = await sql`update public.workspace_snapshots set file_path = ${path}, file = null where id = ${id} and file_path is null returning id`;
    if (done.length) {
      moved += 1;
      freedBytes += row.file.length;
    }
  }
  const [left] = await sql<{ n: number }[]>`select count(*)::int as n from public.workspace_snapshots where file_path is null`;
  if (moved > 0 && (left?.n ?? 0) === 0) await reclaimSpace();
  return { moved, left: left?.n ?? 0, freedBytes };
}

export interface SnapshotDocument {
  format: string;
  version: number;
  name?: string;
  createdAt?: string;
  appVersion?: string | null;
  schemaVersion?: string | null;
  tables: Record<string, Array<Record<string, unknown>>>;
}

/** Opens a snapshot file, gzipped or not, and refuses anything that is not one. */
export function readSnapshotFile(file: Buffer): SnapshotDocument {
  let text: string;
  try {
    text = (file[0] === 0x1f && file[1] === 0x8b ? gunzipSync(file) : file).toString("utf8");
  } catch {
    throw new HttpError(400, "That file could not be opened.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new HttpError(400, "That file is not a Streamline snapshot.");
  }
  const doc = parsed as Partial<SnapshotDocument> | null;
  if (!doc || doc.format !== SNAPSHOT_FORMAT || typeof doc.tables !== "object" || doc.tables === null) throw new HttpError(400, "That file is not a Streamline snapshot.");
  if (typeof doc.version !== "number" || doc.version > SNAPSHOT_VERSION) throw new HttpError(400, "That snapshot was made by a newer version of Streamline.");
  for (const rows of Object.values(doc.tables)) if (!Array.isArray(rows)) throw new HttpError(400, "That snapshot is damaged.");
  return doc as SnapshotDocument;
}

/** Keeps an uploaded snapshot file beside the ones taken here, ready to restore. */
export async function uploadSnapshot(workspaceId: string, caller: Caller, file: Buffer, fileName: string | null): Promise<SnapshotSummary> {
  const doc = readSnapshotFile(file);
  const tableCounts = Object.fromEntries(Object.entries(doc.tables).map(([table, rows]) => [table, rows.length]));
  const gz = file[0] === 0x1f && file[1] === 0x8b ? file : gzipSync(file, { level: 9 });
  const name = doc.name?.trim() || fileName?.replace(/\.json(\.gz)?$/i, "") || "Uploaded snapshot";
  return store(workspaceId, caller, "upload", name, { file: gz, tableCounts, rowCount: Object.values(tableCounts).reduce((a, b) => a + b, 0), schemaVersion: doc.schemaVersion ?? null }, doc.appVersion ?? null);
}

export interface RestoreResult {
  restored: SnapshotSummary;
  safetySnapshot: SnapshotSummary;
  rowCount: number;
  /** Tables in the file that this database no longer has; their rows were left out. */
  skippedTables: string[];
}

/**
 * Puts the database back to a snapshot.
 *
 * The confirmation (or, when RESTORE_NEEDS_PASSWORD, the password) is checked
 * first, then the current state is snapshotted, so a restore is itself undoable. The restore is one transaction: every table is
 * emptied and refilled, or nothing changes. Triggers and foreign-key checks are
 * held off for its length (`session_replication_role = replica`), which lets
 * the tables be filled in any order and keeps automations from firing on rows
 * that are only being put back.
 *
 * A column the snapshot does not have takes its default, so a snapshot from an
 * older schema still restores; a column it has that the table no longer does
 * is dropped.
 */
export async function restoreSnapshot(workspaceId: string, id: string, caller: Caller, proof: { password?: string; confirm?: string }): Promise<RestoreResult> {
  if (RESTORE_NEEDS_PASSWORD) {
    if (!proof.password) throw new HttpError(400, "Enter your password.");
    await verifyPassword(caller, proof.password);
  } else if (proof.confirm?.trim() !== RESTORE_CONFIRM_WORD) {
    throw new HttpError(400, `Type ${RESTORE_CONFIRM_WORD} to confirm.`);
  }
  const [row] = await db()<(SnapshotRow & { file: Buffer | null })[]>`select ${db()([...SUMMARY_COLUMNS, "file"])} from public.workspace_snapshots where id = ${id}`;
  if (!row) throw new HttpError(404, "That snapshot no longer exists.");
  const doc = readSnapshotFile(await fileOf(row));

  // One restore at a time: the connection is a single session, so the lock is held until released below.
  const [lock] = await db()<{ ok: boolean }[]>`select pg_try_advisory_lock(${RESTORE_LOCK}) as ok`;
  if (!lock?.ok) throw new HttpError(409, "Another restore is already running. Try again once it has finished.");
  try {
    const safetySnapshot = await createSnapshot(workspaceId, caller, `Before restoring “${row.name}”`, "before_restore");

    const { rowCount, skippedTables } = await db().begin((tx) => refill(tx, doc));

    const [restored] = await db()<SnapshotRow[]>`
      update public.workspace_snapshots set restored_at = now(), restored_by_name = ${caller.name}
      where id = ${id} returning ${db()(SUMMARY_COLUMNS)}`;
    return { restored: summary(restored!), safetySnapshot, rowCount, skippedTables };
  } finally {
    await db()`select pg_advisory_unlock(${RESTORE_LOCK})`.catch(() => undefined);
  }
}

/**
 * Empties every table a snapshot covers and fills it again from `doc`, inside
 * the caller's transaction, with triggers and foreign-key checks held off for
 * its length. Exported so scripts/snapshot-rehearsal.mts can run it and roll
 * it back, which proves a snapshot restores without changing anything.
 */
export async function refill(tx: postgres.TransactionSql, doc: SnapshotDocument): Promise<{ rowCount: number; skippedTables: string[] }> {
  await tx`set local session_replication_role = replica`;
  await tx`set local statement_timeout = '55s'`;
  const tables = await tablesNow(tx);
  const names = [...tables.keys()];
  if (names.length) await tx.unsafe(`truncate table ${names.map((t) => `public.${ident(t)}`).join(", ")}`);
  let rowCount = 0;
  const skippedTables: string[] = [];
  for (const [table, rows] of Object.entries(doc.tables)) {
    const columns = tables.get(table);
    if (!columns) {
      if (rows.length) skippedTables.push(table);
      continue;
    }
    if (rows.length === 0) continue;
    const present = new Set<string>();
    for (const r of rows) for (const key of Object.keys(r)) present.add(key);
    const cols = columns.filter((c) => present.has(c)).map(ident).join(", ");
    for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
      const chunk = rows.slice(i, i + INSERT_CHUNK);
      // OVERRIDING SYSTEM VALUE: an identity column takes the id the row had, not a new one.
      await tx.unsafe(`insert into public.${ident(table)} (${cols}) overriding system value select ${cols} from jsonb_populate_recordset(null::public.${ident(table)}, $1::text::jsonb)`, [JSON.stringify(chunk)]);
    }
    rowCount += rows.length;
  }
  await upToDate(tx);
  // An identity column's counter carries on from the highest id put back, so the next row does not collide with one.
  const identities = await tx<{ table_name: string; column_name: string }[]>`
    select table_name, column_name from information_schema.columns where table_schema = 'public' and is_identity = 'YES'`;
  for (const { table_name, column_name } of identities) {
    if (!tables.has(table_name)) continue;
    await tx.unsafe(
      `select setval(pg_get_serial_sequence('public.${ident(table_name)}', '${column_name}'), coalesce((select max(${ident(column_name)}) from public.${ident(table_name)}), 0) + 1, false)`,
    );
  }
  // Triggers were off, so nothing told an open dashboard link that everything
  // changed (migration 0109). The bump stamps the time as well as the number,
  // so a revision put back from the snapshot cannot match one a screen holds.
  const [bump] = await tx<{ ok: boolean }[]>`select to_regprocedure('private.bump_all_workspace_revisions()') is not null as ok`;
  if (bump?.ok) await tx`select private.bump_all_workspace_revisions()`;
  return { rowCount, skippedTables };
}

/**
 * Brings what a snapshot from before several workspaces left behind up to
 * date, with the same backfill migration 0089 did: the Owners are the people
 * with an active OWNER seat, and a notification belongs to its board's
 * workspace. Without it, restoring an older snapshot would leave nobody an
 * Owner, and so nobody able to reach snapshots again.
 */
async function upToDate(tx: postgres.TransactionSql): Promise<void> {
  const [owners] = await tx<{ n: number }[]>`select count(*)::int as n from public.app_owners`;
  if ((owners?.n ?? 0) === 0) {
    await tx`insert into public.app_owners (user_id) select distinct user_id from public.workspace_members where role = 'OWNER' and status = 'ACTIVE' on conflict (user_id) do nothing`;
  }
  await tx`update public.notifications n set workspace_id = b.workspace_id from public.boards b where n.board_id = b.id and n.workspace_id is null`;
}

export interface WipeResult {
  safetySnapshot: SnapshotSummary;
  boards: number;
  tasks: number;
  trackers: number;
  ticketsReset: boolean;
}

/**
 * Settings → Danger zone: every board in the workspace and everything on it
 * goes — groups, columns, tasks and subitems, their values, deliverables,
 * comments, links, shares and automations — along with the activity,
 * notifications, automation runs and portal receipts that pointed at them.
 *
 * Every tracker goes too, with its sheets: they are work, like the boards.
 *
 * What stays is everything that is not work: the workspace and its settings,
 * lists and departments, teams, members and profiles, the booking form and
 * portals, direct messages and snapshots. Task Allocation is
 * built in, so it keeps its columns, groups and rules and loses only its tasks.
 *
 * With `resetTickets`, the ticket counter goes back to nothing as well, so the
 * next task is number 1.
 *
 * Always behind the admin's password, whatever RESTORE_NEEDS_PASSWORD says, and
 * snapshotted first, so it can be undone from Settings → Snapshots. One
 * transaction: all of it goes, or none of it.
 */
export async function wipeBoardData(workspaceId: string, caller: Caller, password: string, options: { resetTickets?: boolean } = {}): Promise<WipeResult> {
  await verifyPassword(caller, password);
  const [lock] = await db()<{ ok: boolean }[]>`select pg_try_advisory_lock(${RESTORE_LOCK}) as ok`;
  if (!lock?.ok) throw new HttpError(409, "A restore or a wipe is already running. Try again once it has finished.");
  try {
    const safetySnapshot = await createSnapshot(workspaceId, caller, "Before wiping board data", "before_wipe");
    const counts = await db().begin(async (tx) => {
      await tx`set local statement_timeout = '55s'`;
      const boards = await tx<{ id: string; system: string | null }[]>`select id, system from public.boards where workspace_id = ${workspaceId}`;
      const all = boards.map((b) => b.id);
      const builtIn = boards.filter((b) => b.system !== null).map((b) => b.id);
      const others = boards.filter((b) => b.system === null).map((b) => b.id);
      const [items] = await tx<{ n: number }[]>`select count(*)::int as n from public.items where board_id = any(${all}::uuid[])`;
      // What only points at boards and tasks (set null, not cascade), so it would outlive them as noise.
      const tasks = tx`select id from public.items where board_id = any(${all}::uuid[])`;
      await tx`delete from public.activities where workspace_id = ${workspaceId} and (board_id = any(${all}::uuid[]) or item_id in (${tasks}))`;
      await tx`delete from public.notifications where board_id = any(${all}::uuid[]) or (entity_type = 'ITEM' and entity_id in (${tasks}))`;
      await tx`delete from public.automation_runs where board_id = any(${all}::uuid[])`;
      await tx`delete from public.portal_submissions where item_id in (${tasks})`;
      // The rest goes with its board or its task.
      await tx`delete from public.items where board_id = any(${builtIn}::uuid[])`;
      await tx`delete from public.boards where id = any(${others}::uuid[])`;
      // And any notice already pointing at nothing — a task or board removed before this, whose notice outlived it.
      await tx`delete from public.notifications where (entity_type = 'ITEM' and not exists (select 1 from public.items i where i.id = entity_id)) or (entity_type = 'BOARD' and not exists (select 1 from public.boards b where b.id = entity_id))`;
      // Trackers are work as boards are; their sheets go with them.
      const [trackers] = await tx<{ n: number }[]>`select count(*)::int as n from public.trackers where workspace_id = ${workspaceId}`;
      await tx`delete from public.trackers where workspace_id = ${workspaceId}`;
      // The one time the series may go backwards: there is no task left to carry a number it would hand out again.
      if (options.resetTickets) await tx`update public.workspaces set ticket_counter = 0 where id = ${workspaceId}`;
      return { boards: others.length, tasks: items?.n ?? 0, trackers: trackers?.n ?? 0, ticketsReset: !!options.resetTickets };
    });
    return { safetySnapshot, ...counts };
  } finally {
    await db()`select pg_advisory_unlock(${RESTORE_LOCK})`.catch(() => undefined);
  }
}

/**
 * Deletes a workspace and everything in it, Owners only. A snapshot of the
 * whole database is taken first, so it can be brought back from Settings →
 * Snapshots; the last workspace cannot go (the database refuses it too).
 */
export async function deleteWorkspace(workspaceId: string, caller: Caller, confirmName: string): Promise<{ snapshot: SnapshotSummary }> {
  const [lock] = await db()<{ ok: boolean }[]>`select pg_try_advisory_lock(${RESTORE_LOCK}) as ok`;
  if (!lock?.ok) throw new HttpError(409, "A restore, wipe or delete is already running. Try again once it has finished.");
  try {
    const [workspace] = await db()<{ name: string }[]>`select name from public.workspaces where id = ${workspaceId}`;
    if (!workspace) throw new HttpError(404, "That workspace no longer exists.");
    if (confirmName.trim() !== workspace.name.trim()) throw new HttpError(400, "Type the workspace's name exactly to delete it.");
    const [count] = await db()<{ n: number }[]>`select count(*)::int as n from public.workspaces`;
    if ((count?.n ?? 0) <= 1) throw new HttpError(409, "The last workspace cannot be deleted.");
    const snapshot = await createSnapshot(workspaceId, caller, `Before deleting “${workspace.name}”`, "before_delete");
    await db().begin(async (tx) => {
      await tx`set local statement_timeout = '55s'`;
      await tx`delete from public.workspaces where id = ${workspaceId}`;
    });
    return { snapshot };
  } finally {
    await db()`select pg_advisory_unlock(${RESTORE_LOCK})`.catch(() => undefined);
  }
}

/**
 * Removes a person completely: their account, in every workspace.
 *
 * Who: an Owner may remove anyone but an Owner (unmake them first) and
 * themselves; an admin only somebody whose every seat is in the admin's own
 * workspace, so no admin deletes an account another workspace relies on.
 *
 * What goes is their history: updates and replies (a conversation they started
 * goes with its replies), reactions, activity, messages, notifications, seats,
 * board places, favourites. What stays is their work, handed to whoever removes
 * them: tasks, boards, deliverables, trackers, forms, templates, rules, share
 * links and task links. They are taken off every people cell and deliverable.
 * A snapshot of everything is taken first. One transaction: all of it, or none.
 */
export async function removePerson(workspaceId: string, userId: string, caller: Caller, confirmName: string): Promise<{ snapshot: SnapshotSummary }> {
  if (userId === caller.userId) throw new HttpError(409, "You cannot remove yourself.");
  const [target] = await db()<{ display_name: string; email: string }[]>`select display_name, email from public.profiles where id = ${userId}`;
  if (!target) throw new HttpError(404, "That person no longer exists.");
  if (confirmName.trim() !== target.display_name.trim()) throw new HttpError(400, "Type their name exactly to remove them.");
  const [targetRow] = await db()<{ owner: boolean }[]>`select exists (select 1 from public.app_owners where user_id = ${userId}) as owner`;
  const targetIsOwner = targetRow?.owner ?? false;
  if (targetIsOwner) throw new HttpError(409, `${target.display_name} is an Owner. Remove them as an Owner first.`);
  const [callerRow] = await db()<{ owner: boolean }[]>`select exists (select 1 from public.app_owners where user_id = ${caller.userId}) as owner`;
  const callerIsOwner = callerRow?.owner ?? false;
  const seats = await db()<{ workspace_id: string }[]>`select workspace_id from public.workspace_members where user_id = ${userId}`;
  if (!seats.some((s) => s.workspace_id === workspaceId)) throw new HttpError(404, "That person is not in this workspace.");
  if (!callerIsOwner && seats.some((s) => s.workspace_id !== workspaceId)) {
    throw new HttpError(403, `${target.display_name} is in another workspace too. Only an Owner can remove them completely; you can deactivate them here.`);
  }

  const [lock] = await db()<{ ok: boolean }[]>`select pg_try_advisory_lock(${RESTORE_LOCK}) as ok`;
  if (!lock?.ok) throw new HttpError(409, "A restore, wipe or delete is already running. Try again once it has finished.");
  try {
    const snapshot = await createSnapshot(workspaceId, caller, `Before removing ${target.display_name}`, "before_remove");
    await db().begin(async (tx) => {
      await tx`set local statement_timeout = '55s'`;
      const to = caller.userId;
      // Their work stays, and is the remover's now.
      for (const [table, column] of [
        ["items", "created_by"],
        ["boards", "owner_id"],
        ["item_assets", "created_by"],
        ["trackers", "created_by"],
        ["docs", "created_by"],
        ["booking_templates", "created_by"],
        ["board_templates", "created_by"],
        ["booking_saved_blocks", "created_by"],
        ["booking_saved_services", "created_by"],
        ["automation_rules", "created_by"],
        ["board_shares", "created_by"],
        ["item_shares", "created_by"],
        ["booking_sendbacks", "sent_by"],
        ["dashboard_shares", "created_by"],
        ["item_links", "created_by"],
      ] as const) {
        await tx.unsafe(`update public.${ident(table)} set ${ident(column)} = $1 where ${ident(column)} = $2`, [to, userId]);
      }
      // A view they shared stays on its board; their private ones go with them.
      await tx`update public.board_saved_views set created_by = ${to} where created_by = ${userId} and shared`;
      // Off every people cell and deliverable. Held off the automations while
      // it happens: nobody changed who is on a task, somebody left.
      await tx`set local session_replication_role = replica`;
      await tx`
        update public.item_column_values
        set value_json = jsonb_set(value_json, '{userIds}', coalesce((select jsonb_agg(u) from jsonb_array_elements(value_json -> 'userIds') u where u <> to_jsonb(${userId}::text)), '[]'::jsonb))
        where value_json ? 'userIds' and value_json -> 'userIds' @> to_jsonb(array[${userId}::text])`;
      await tx`update public.item_assets set assignee_ids = array_remove(assignee_ids, ${userId}::uuid) where ${userId}::uuid = any(assignee_ids)`;
      await tx`set local session_replication_role = origin`;
      // Their history goes.
      await tx`delete from public.comments where author_id = ${userId}`;
      await tx`delete from public.activities where actor_id = ${userId}`;
      await tx`delete from public.notifications where actor_id = ${userId}`;
      // The account itself, and with it (cascades) the profile, seats, board
      // places, favourites, reads, reactions, messages and their own inbox.
      await tx`delete from auth.users where id = ${userId}`;
      await tx`delete from public.profiles where id = ${userId}`;
    });
    return { snapshot };
  } finally {
    await db()`select pg_advisory_unlock(${RESTORE_LOCK})`.catch(() => undefined);
  }
}
