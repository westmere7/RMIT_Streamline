import type { QueryClient, QueryKey } from "@tanstack/react-query";
import type { DashboardSnapshot } from "@/domain";

/**
 * The last dashboard and workload reads, kept in this browser so a page opened
 * again (a reload, a new tab) can ask the server "has anything changed since
 * this?" instead of reading everything. Only reads that carry the server's tag
 * (Supabase) are kept; the server checks the tag on every read, so a kept copy
 * is never shown once it is out of date. Signing out clears it.
 *
 * Every call is best-effort: a private window, blocked storage or a full disk
 * only means the next read is a full one.
 */
const DB = "streamline-snapshots";
const STORE = "snapshots";
/** Older copies are not worth checking: too much will have changed. */
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;

interface Kept {
  savedAt: number;
  snapshot: DashboardSnapshot;
}

function open(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const request = indexedDB.open(DB, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const db = await open();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const request = work(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    } finally {
      db.close();
    }
  });
}

export async function readKeptSnapshot(key: string): Promise<DashboardSnapshot | null> {
  const kept = (await run<Kept | undefined>("readonly", (s) => s.get(key))) ?? null;
  if (!kept || !kept.snapshot?.revision || Date.now() - kept.savedAt > KEEP_MS) return null;
  return kept.snapshot;
}

export async function keepSnapshot(key: string, snapshot: DashboardSnapshot): Promise<void> {
  if (!snapshot.revision) return;
  await run("readwrite", (s) => s.put({ savedAt: Date.now(), snapshot } satisfies Kept, key));
}

/** On sign-out: nothing of one person's reads stays for the next. */
export async function clearKeptSnapshots(): Promise<void> {
  await run("readwrite", (s) => s.clear());
}

/**
 * A dashboard or workload read that sends what it already holds: the copy in
 * the query cache, else the one kept in this browser. `load` hands that copy
 * back when the server says nothing has changed (the same object, so nothing
 * downstream is worked out again); a new read replaces the kept copy.
 */
export async function readWithKeptCopy(queryClient: QueryClient, queryKey: QueryKey, keep: string, load: (previous: DashboardSnapshot | null) => Promise<DashboardSnapshot>): Promise<DashboardSnapshot> {
  const previous = queryClient.getQueryData<DashboardSnapshot>(queryKey) ?? (await readKeptSnapshot(keep));
  const next = await load(previous);
  if (next !== previous) void keepSnapshot(keep, next);
  return next;
}
