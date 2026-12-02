-- =============================================================================
-- 0165 · One share setting per task: the booking's receipt link joins it
--
-- A booked task had two links that knew nothing of each other: its share
-- (item_shares, with on/off, who, an end date, a password) and the link on its
-- booking receipt (/<ws>/booking/t/<task>.<signature>), which nothing stored and
-- only the booking form's switch could close, for every task at once.
--
-- From here the receipt link is a second address for the task's share: it opens
-- only while the task's share lets it, and by the same rules.
--   from_booking  the row was made by a booking (on, anyone, no end date).
--   receipt_link  the receipt's address still opens it. New link clears it, so
--                 the requester's copy says it was replaced.
--
-- Backfill: every booked task the receipt link opens today (a top-level task
-- that came in through the form, in a workspace whose live form gives task
-- links) gets a share that is on, for anyone, so no link already given out stops
-- working. A booked task that was already shared keeps its settings and takes
-- the receipt address with it.
-- =============================================================================

alter table public.item_shares add column if not exists from_booking boolean not null default false;
alter table public.item_shares add column if not exists receipt_link boolean not null default false;

comment on column public.item_shares.from_booking is 'Made by a booking whose form gives task links: started on, for anyone.';
comment on column public.item_shares.receipt_link is 'The booking receipt''s address (/<ws>/booking/t/...) opens this share. Cleared by New link.';

do $$
declare
  v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  -- The form each workspace serves today: a scheduled one while its window runs, else the default.
  create temporary table receipt_link_workspaces on commit drop as
  select w.id as workspace_id
  from public.workspaces w
  where coalesce(
      (select s.form
         from public.booking_form_schedules s
        where s.workspace_id = w.id and s.starts_on <= v_today and v_today <= s.ends_on
        order by s.starts_on
        limit 1),
      w.booking_form
    ) -> 'review' ->> 'shareTaskLink' = 'true';

  -- Already shared: keeps its settings, and the receipt address now follows them.
  update public.item_shares s
     set receipt_link = true
    from public.items i
    join public.boards b on b.id = i.board_id
   where s.item_id = i.id
     and i.booked_via is not null
     and i.parent_item_id is null
     and b.workspace_id in (select workspace_id from receipt_link_workspaces);

  -- Not shared yet: shared as the receipt link has been all along, on and for anyone.
  insert into public.item_shares (item_id, token, enabled, expires_at, password_hash, access, created_by, from_booking, receipt_link)
  select i.id, replace(gen_random_uuid()::text, '-', ''), true, null, null, 'PUBLIC', i.created_by, true, true
    from public.items i
    join public.boards b on b.id = i.board_id
   where i.booked_via is not null
     and i.parent_item_id is null
     and b.workspace_id in (select workspace_id from receipt_link_workspaces)
     and not exists (select 1 from public.item_shares s where s.item_id = i.id);
end $$;
