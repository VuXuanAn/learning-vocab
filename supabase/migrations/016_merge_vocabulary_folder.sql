begin;

create or replace function public.merge_vocabulary_folder(p_folder_id uuid, p_parent_id uuid, p_note_ids uuid[])
returns void language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actual_notes uuid[];
begin
  if actor is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('vocab:' || actor::text, 0));

  if p_folder_id = p_parent_id or not exists (
    select 1 from public.folders
    where id = p_folder_id and parent_id = p_parent_id and owner_id = actor and deleted_at is null
  ) or not exists (
    select 1 from public.folders
    where id = p_parent_id and owner_id = actor and deleted_at is null
  ) or exists (
    select 1 from public.folder_members where folder_id in (p_folder_id, p_parent_id)
  ) then
    raise exception 'Merge requires an owned, unshared folder and parent' using errcode = '42501';
  end if;

  select array(select id from public.notes where folder_id = p_folder_id and deleted_at is null order by id)
  into actual_notes;
  if actual_notes is distinct from p_note_ids then
    raise exception 'Folder notes changed' using errcode = '40001';
  end if;

  update public.notes set folder_id = p_parent_id where id = any(actual_notes);
  update public.folders set parent_id = p_parent_id
  where parent_id = p_folder_id and deleted_at is null;
  update public.folders set deleted_at = clock_timestamp() where id = p_folder_id;
end;
$$;

revoke all on function public.merge_vocabulary_folder(uuid, uuid, uuid[]) from public, anon;
grant execute on function public.merge_vocabulary_folder(uuid, uuid, uuid[]) to authenticated;

commit;
