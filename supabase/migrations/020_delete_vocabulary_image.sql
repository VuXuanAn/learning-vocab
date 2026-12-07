begin;

alter table public.vocabulary_images
  add column deleted_at timestamptz,
  add column storage_removed_at timestamptz;

grant update (deleted_at, storage_removed_at) on public.vocabulary_images to authenticated;

create or replace function public.set_vocabulary_image_pin(p_image_id uuid, p_pin_id uuid, p_pin jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  update public.vocabulary_images
  set pins = case when p_pin is null then pins - p_pin_id::text
    else jsonb_set(pins, array[p_pin_id::text], p_pin) end
  where owner_id = (select auth.uid()) and id = p_image_id and deleted_at is null;
  if not found then raise exception 'Image unavailable' using errcode = '42501'; end if;
end;
$$;

create policy "Delete own removed vocabulary images" on storage.objects for delete to authenticated
  using (
    bucket_id = 'vocabulary-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.vocabulary_images as image
      where image.owner_id = (select auth.uid())
        and image.deleted_at is not null
        and storage.objects.name = image.owner_id::text || '/' || image.id::text
    )
  );

commit;
