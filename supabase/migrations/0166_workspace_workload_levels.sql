-- =============================================================================
-- 0166_workspace_workload_levels.sql
--
-- The workload gauge's settings (WorkloadSettings,
-- src/domain/workload/workload-gauge.ts): where each level starts, as a
-- percentage of the hours available, for a team and for one person, and how
-- many working days ahead count as "current". Null means the defaults. Edited
-- in Settings -> Workload; read by the gauges on the dashboard, profiles and
-- hover cards, so every member reads it.
-- =============================================================================

alter table public.workspaces
  add column if not exists workload_levels jsonb;

alter table public.workspaces
  drop constraint if exists workspaces_workload_levels_object;
alter table public.workspaces
  add constraint workspaces_workload_levels_object
  check (workload_levels is null or jsonb_typeof(workload_levels) = 'object');

-- SELECT on workspaces is granted column by column (0149).
grant select (workload_levels) on public.workspaces to authenticated;

comment on column public.workspaces.workload_levels is
  'WorkloadSettings: { windowDays, team: [4 %], person: [4 %] } where Steady, Busy, Stretched and Overloaded start. Null means the defaults.';
