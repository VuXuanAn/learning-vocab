begin;

create or replace function public.edit_vocabulary_folder(
  p_folder_id uuid, p_name text, p_parent_id uuid, p_expected_parent_id uuid
)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('vocab:' || actor::text, 0));

  if p_parent_id is not null and not exists (
    select 1 from public.folders where id = p_parent_id and owner_id = actor and deleted_at is null
  ) then
    raise exception 'Parent folder unavailable' using errcode = '42501';
  end if;

  update public.folders set name = p_name, parent_id = p_parent_id
  where id = p_folder_id and owner_id = actor and deleted_at is null
    and parent_id is not distinct from p_expected_parent_id;
  if not found then raise exception 'Folder changed or unavailable' using errcode = '40001'; end if;
end;
$$;

revoke all on function public.edit_vocabulary_folder(uuid, text, uuid, uuid) from public, anon;
grant execute on function public.edit_vocabulary_folder(uuid, text, uuid, uuid) to authenticated;

commit;
