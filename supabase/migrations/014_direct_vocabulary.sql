-- Run after 003, 005 and 006. The caller's grants and RLS apply to every row.
begin;
create or replace function public.write_vocabulary(p_changes jsonb)
returns void
language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := auth.uid();
  change jsonb;
  row_id uuid;
  body jsonb;
  target_folder uuid;
  old_parent uuid;
  removed_notes uuid[];
  note_data public.notes;
  progress_data public.user_card_progress;
  log_data public.review_logs;
begin
  if actor is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if jsonb_typeof(p_changes) is distinct from 'array' then raise exception 'Invalid changes' using errcode = '22023'; end if;
  if jsonb_array_length(p_changes) = 0 then return; end if;
  perform pg_advisory_xact_lock(hashtextextended('vocab:' || actor::text, 0));
  for change in select value from jsonb_array_elements(p_changes) loop
    row_id := (change->>'id')::uuid;
    body := change->'data';
    removed_notes := null;
    case (change->>'table') || ':' || (change->>'op')
      when 'folders:insert' then
        old_parent := (body->>'parent_id')::uuid;
        if old_parent is not null and not exists (
          select 1 from public.folders where id = old_parent and owner_id = actor and deleted_at is null
        ) then raise exception 'Parent folder unavailable' using errcode = '42501'; end if;
        insert into public.folders (id, owner_id, name, parent_id, reverse_cards)
        values (row_id, actor, body->>'name', old_parent, coalesce((body->>'reverse_cards')::boolean, false));
      when 'folders:update' then
        update public.folders
        set name = coalesce(body->>'name', name),
            reverse_cards = coalesce((body->>'reverse_cards')::boolean, reverse_cards)
        where id = row_id and owner_id = actor and deleted_at is null;
        if not found then raise exception 'Folder unavailable' using errcode = '42501'; end if;
      when 'folders:delete' then
        select parent_id into old_parent from public.folders
        where id = row_id and owner_id = actor and deleted_at is null for update;
        if not found then raise exception 'Folder unavailable' using errcode = '42501'; end if;
        if not exists (select 1 from public.folders where id = old_parent and deleted_at is null) then old_parent := null; end if;
        update public.folders set parent_id = old_parent where parent_id = row_id and deleted_at is null;
        with removed as (
          update public.notes set deleted_at = clock_timestamp() where folder_id = row_id and deleted_at is null returning id
        ) select array_agg(id) into removed_notes from removed;
        update public.folders set deleted_at = clock_timestamp() where id = row_id;
      when 'templates:insert' then
        insert into public.card_templates (id, user_id, definition) values (row_id, actor, body->'definition');
      when 'notes:insert', 'notes:update' then
        note_data := jsonb_populate_record(null::public.notes, body);
        target_folder := note_data.folder_id;
        if target_folder is not null and not vocab_private.folder_access(target_folder, true) then
          raise exception 'Target folder unavailable' using errcode = '42501';
        end if;
        if change->>'op' = 'insert' then
          insert into public.notes (id, folder_id, created_by, kind, front, back, extra, tags, field_values, template)
          values (row_id, target_folder, actor, note_data.kind, note_data.front, note_data.back, note_data.extra,
            note_data.tags, note_data.field_values, note_data.template);
        else
          update public.notes n set folder_id = coalesce(target_folder, n.folder_id),
            kind = coalesce(note_data.kind, n.kind), front = coalesce(note_data.front, n.front),
            back = coalesce(note_data.back, n.back), extra = coalesce(note_data.extra, n.extra),
            tags = coalesce(note_data.tags, n.tags), field_values = coalesce(note_data.field_values, n.field_values),
            template = case when body ? 'template' then note_data.template else n.template end
          where n.id = row_id and n.deleted_at is null and not exists (
            select 1 from jsonb_each(change->'expected') e where to_jsonb(n)->e.key is distinct from e.value
          );
          if not found then raise exception 'Note changed or unavailable' using errcode = '40001'; end if;
        end if;
      when 'notes:delete' then
        update public.notes set deleted_at = clock_timestamp() where id = row_id and deleted_at is null;
        if not found then raise exception 'Note unavailable' using errcode = '42501'; end if;
        removed_notes := array[row_id];
      when 'reviews:insert' then
        progress_data := jsonb_populate_record(null::public.user_card_progress, body);
        insert into public.user_card_progress (user_id, note_id, card_key, due, fsrs, last_rating, review_revision)
        values (actor, progress_data.note_id, progress_data.card_key, progress_data.due, progress_data.fsrs,
          progress_data.last_rating, progress_data.review_revision);
      when 'reviewLogs:insert' then
        log_data := jsonb_populate_record(null::public.review_logs, body);
        insert into public.review_logs (id, user_id, note_id, card_key, reviewed_at, log)
        values (row_id, actor, log_data.note_id, log_data.card_key, log_data.reviewed_at, log_data.log);
      else raise exception 'Unsupported vocabulary operation' using errcode = '22023';
    end case;
    if removed_notes is not null then
      update public.notes n set field_values = n.field_values - array(
        select e.key from jsonb_each_text(n.field_values) e
        where starts_with(e.key, '__relatedNote:') and e.value = any(removed_notes::text[])
      )
      where n.deleted_at is null and vocab_private.folder_access(n.folder_id, true) and exists (
        select 1 from jsonb_each_text(n.field_values) e
        where starts_with(e.key, '__relatedNote:') and e.value = any(removed_notes::text[])
      );
    end if;
  end loop;
end;
$$;
revoke all on function public.write_vocabulary(jsonb) from public, anon;
grant execute on function public.write_vocabulary(jsonb) to authenticated;
commit;
