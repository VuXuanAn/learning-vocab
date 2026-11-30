begin;

create table if not exists public.writing_folders (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (char_length(id) between 1 and 120),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  created_at timestamptz not null default now(),
  primary key (owner_id, id)
);

create table if not exists public.writing_articles (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (char_length(id) between 1 and 120),
  folder_id text not null,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  answer_html text not null default '',
  correction_html text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner_id, id),
  foreign key (owner_id, folder_id) references public.writing_folders(owner_id, id) on delete restrict
);

create index if not exists writing_articles_folder_idx on public.writing_articles (owner_id, folder_id);

create or replace function public.touch_writing_article()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

drop trigger if exists writing_articles_updated on public.writing_articles;
create trigger writing_articles_updated before update on public.writing_articles
for each row execute function public.touch_writing_article();

alter table public.writing_folders enable row level security;
alter table public.writing_articles enable row level security;
drop policy if exists writing_folders_owner on public.writing_folders;
create policy writing_folders_owner on public.writing_folders
  for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists writing_articles_owner on public.writing_articles;
create policy writing_articles_owner on public.writing_articles
  for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

revoke all on public.writing_folders, public.writing_articles from anon, authenticated;
grant select, insert on public.writing_folders, public.writing_articles to authenticated;
grant update (title, answer_html, correction_html) on public.writing_articles to authenticated;

commit;
