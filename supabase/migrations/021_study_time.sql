-- Each local day/subject counter has a stable UUID. Retrying the same
-- cumulative value or receiving requests out of order cannot double count it.
create table if not exists public.study_time (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  subject text not null check (subject in ('Từ vựng','Shadowing','Reading','Writing','Grammar')),
  source uuid not null,
  ms bigint not null check (ms > 0),
  primary key (user_id, day, subject, source)
);
alter table public.study_time enable row level security;
revoke all on public.study_time from public, anon, authenticated;
grant select, insert, update on public.study_time to authenticated;
drop policy if exists study_time_owner on public.study_time;
create policy study_time_owner on public.study_time for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create or replace function public.save_study_time(p_rows jsonb)
returns void language sql security invoker set search_path = '' as $$
  insert into public.study_time as existing (user_id, day, subject, source, ms)
  select user_id, day, subject, source, ms from jsonb_to_recordset(p_rows)
    as r(user_id uuid, day date, subject text, source uuid, ms bigint)
  order by user_id, day, subject, source
  on conflict (user_id, day, subject, source) do update set ms = excluded.ms
  where existing.ms < excluded.ms;
$$;
revoke all on function public.save_study_time(jsonb) from public, anon;
grant execute on function public.save_study_time(jsonb) to authenticated;
