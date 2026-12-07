begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vocabulary-images', 'vocabulary-images', false, 15728640,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "Read own vocabulary images" on storage.objects for select to authenticated
  using (bucket_id = 'vocabulary-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Upload own vocabulary images" on storage.objects for insert to authenticated
  with check (bucket_id = 'vocabulary-images' and name ~ (
    '^' || (select auth.uid())::text || '/[0-9a-f-]{36}$'
  ));
create policy "Retry own vocabulary image uploads" on storage.objects for update to authenticated
  using (bucket_id = 'vocabulary-images' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'vocabulary-images' and name ~ (
    '^' || (select auth.uid())::text || '/[0-9a-f-]{36}$'
  ));

create table public.vocabulary_images (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id uuid not null,
  name text not null check (length(btrim(name)) > 0),
  created_at timestamptz not null default now(),
  pins jsonb not null default '{}'::jsonb check (jsonb_typeof(pins) = 'object'),
  primary key (owner_id, id)
);

create index vocabulary_images_by_date on public.vocabulary_images (owner_id, created_at desc, id desc);
alter table public.vocabulary_images enable row level security;

create policy "Own vocabulary images" on public.vocabulary_images for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

revoke all on public.vocabulary_images from public, anon, authenticated;
grant select, insert on public.vocabulary_images to authenticated;
grant update (name, pins) on public.vocabulary_images to authenticated;

create function public.set_vocabulary_image_pin(p_image_id uuid, p_pin_id uuid, p_pin jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  update public.vocabulary_images
  set pins = case when p_pin is null then pins - p_pin_id::text
    else jsonb_set(pins, array[p_pin_id::text], p_pin) end
  where owner_id = (select auth.uid()) and id = p_image_id;
  if not found then raise exception 'Image unavailable' using errcode = '42501'; end if;
end;
$$;
revoke all on function public.set_vocabulary_image_pin(uuid, uuid, jsonb) from public, anon;
grant execute on function public.set_vocabulary_image_pin(uuid, uuid, jsonb) to authenticated;

commit;
