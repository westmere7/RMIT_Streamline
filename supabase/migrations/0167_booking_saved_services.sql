-- =============================================================================
-- 0167_booking_saved_services.sql
--
-- Stashed services: a whole service of the booking form (its card, its work
-- types, its routing and its brief) kept for the workspace by name, to add to
-- any form later, as a saved block keeps one question. Adding one back gives
-- the form a copy with ids of its own.
--
-- The JSON shape is one BookingServiceType from
-- src/domain/booking/booking-template.ts, validated by the app before writing.
-- The same rule as booking_saved_blocks: members read, workspace admins write.
-- =============================================================================

create table if not exists public.booking_saved_services (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name         text not null,
  service      jsonb not null,
  created_by   uuid not null references public.profiles (id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint booking_saved_services_name_not_empty check (length(btrim(name)) > 0)
);

-- One stashed service per name in a workspace; stashing under an existing name replaces it.
create unique index if not exists booking_saved_services_workspace_name on public.booking_saved_services (workspace_id, lower(btrim(name)));

comment on table public.booking_saved_services is
  'Services of the booking form stashed by name, for an admin to add to any form from the form editor.';

drop trigger if exists booking_saved_services_set_updated_at on public.booking_saved_services;
create trigger booking_saved_services_set_updated_at
  before update on public.booking_saved_services
  for each row execute function public.set_updated_at();

alter table public.booking_saved_services enable row level security;
grant select, insert, update, delete on public.booking_saved_services to authenticated;

drop policy if exists booking_saved_services_select on public.booking_saved_services;
create policy booking_saved_services_select on public.booking_saved_services
  for select to authenticated
  using (coalesce(private.is_workspace_member(workspace_id), false));

drop policy if exists booking_saved_services_insert on public.booking_saved_services;
create policy booking_saved_services_insert on public.booking_saved_services
  for insert to authenticated
  with check (coalesce(private.is_workspace_admin(workspace_id), false) and created_by = (select auth.uid()));

drop policy if exists booking_saved_services_update on public.booking_saved_services;
create policy booking_saved_services_update on public.booking_saved_services
  for update to authenticated
  using (coalesce(private.is_workspace_admin(workspace_id), false))
  with check (coalesce(private.is_workspace_admin(workspace_id), false));

drop policy if exists booking_saved_services_delete on public.booking_saved_services;
create policy booking_saved_services_delete on public.booking_saved_services
  for delete to authenticated
  using (coalesce(private.is_workspace_admin(workspace_id), false));

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'booking_saved_services') then
    execute 'alter publication supabase_realtime add table public.booking_saved_services';
  end if;
end
$$;
