-- =============================================================================
-- 0168_snapshot_files_in_storage.sql
--
-- A snapshot's file moves out of its row and into Storage.
--
-- 0071 kept the gzipped file in `workspace_snapshots.file`, which put every
-- snapshot, and every "Before …" safety snapshot, inside the database they are
-- a copy of, counted against its size. From now on the file is an object in
-- the private `snapshots` bucket, at `file_path`; the row keeps only what the
-- Snapshots page lists. The server moves older rows' files across and empties
-- `file` (src/server/snapshots.ts, moveSnapshotsToStorage).
--
-- `file` stays, nullable, for rows not yet moved and as the fallback when
-- Storage cannot be reached: a snapshot taken before a restore, wipe or delete
-- must never fail for want of a bucket. Every row keeps its file in one place
-- or the other.
--
-- The bucket has no policies: only the server's service role reaches it, as
-- only the server's snapshot routes reach the table (Owners, checked there).
-- =============================================================================

alter table public.workspace_snapshots add column if not exists file_path text;
alter table public.workspace_snapshots alter column file drop not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'workspace_snapshots_file_kept') then
    alter table public.workspace_snapshots
      add constraint workspace_snapshots_file_kept check (file is not null or file_path is not null);
  end if;
end
$$;

-- Private, server-only. 50 MB, the most a file may be on Supabase's free plan;
-- a snapshot of this workspace is about a megabyte. Advisory, as with the
-- other buckets (0013, 0107): a project without storage access still migrates,
-- and snapshots then stay in their rows.
do $$
begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('snapshots', 'snapshots', false, 52428800, array['application/gzip'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
exception when insufficient_privilege or undefined_table then
  raise notice 'storage bucket "snapshots" not created: %', sqlerrm;
end
$$;
