import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

test('direct vocabulary writes are atomic and obey sharing permissions', async () => {
  const db = new PGlite()
  const owner = '00000000-0000-0000-0000-000000000001'
  const viewer = '00000000-0000-0000-0000-000000000002'
  const folder = '10000000-0000-0000-0000-000000000001'
  const child = '10000000-0000-0000-0000-000000000002'
  const note = '20000000-0000-0000-0000-000000000001'
  const childNote = '20000000-0000-0000-0000-000000000002'
  const logId = '30000000-0000-0000-0000-000000000001'
  const actor = async id => {
    await db.exec('reset role')
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
    await db.exec('set role authenticated')
  }
  const commit = changes => db.query('select write_vocabulary($1::jsonb)', [JSON.stringify(changes)])
  const insert = (table, id, data) => ({ table, id, data, op: 'insert' })
  const card = folder_id => ({ folder_id, kind: 'basic', front: 'word', back: 'meaning', extra: '', tags: '', field_values: {}, template: null })
  try {
    await db.exec(`create schema auth; create role anon; create role authenticated;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      grant usage on schema auth to authenticated;
      insert into auth.users values ('${owner}'), ('${viewer}');`)
    for (const migration of ['003_shared_vocabulary', '005_row_sync', '006_fix_folder_insert_rls', '014_direct_vocabulary', '016_merge_vocabulary_folder', '017_move_vocabulary_folder', '018_edit_vocabulary_folder']) {
      await db.exec(readFileSync('supabase/migrations/' + migration + '.sql', 'utf8'))
    }
    await actor(owner)
    await assert.rejects(commit([
      insert('folders', folder, { name: 'Rollback' }),
      insert('notes', note, { ...card(folder), kind: 'unsupported' }),
    ]), { code: '23514' })
    assert.equal((await db.query('select id from folders')).rows.length, 0)
    await commit([
      insert('folders', folder, { name: 'Parent' }),
      insert('folders', child, { name: 'Child', parent_id: folder }),
      insert('notes', note, card(folder)),
      insert('notes', childNote, { ...card(child), field_values: { '__relatedNote:word': note } }),
    ])
    await db.query("insert into folder_members(folder_id,user_id,role) values($1,$2,'viewer')", [folder, viewer])
    await actor(viewer)
    await assert.rejects(commit([{ table: 'folders', id: folder, op: 'delete' }]), { code: '42501' })
    await assert.rejects(commit([insert('notes', childNote, card(folder))]), { code: '42501' })
    const now = '2026-11-10T00:00:00Z'
    const progress = { due: now, last_rating: 3, review_revision: 1, fsrs: {} }
    const logs = [{ id: logId, note_id: note, card_key: 'forward', reviewed_at: now, log: {} }]
    const review = () => db.query("select * from save_card_review($1, 'forward', 0, $2::jsonb, $3::jsonb)", [note, JSON.stringify(progress), JSON.stringify(logs)])
    assert.equal(Number((await review()).rows[0].review_revision), 1)
    assert.equal(Number((await review()).rows[0].review_revision), 1)
    assert.equal((await db.query('select id from review_logs')).rows.length, 1)
    await actor(owner)
    await assert.rejects(commit([{ table: 'notes', id: note, op: 'update', data: { front: 'edit' }, expected: { front: 'stale' } }]), { code: '40001' })
    await commit([{ table: 'notes', id: note, op: 'update', data: { front: 'edit' }, expected: { front: 'word' } }])
    await commit([{ table: 'folders', id: folder, op: 'delete' }])
    assert.deepEqual((await db.query('select id, parent_id from folders where deleted_at is null')).rows, [{ id: child, parent_id: null }])
    assert.deepEqual((await db.query('select id, field_values from notes where deleted_at is null')).rows, [{ id: childNote, field_values: {} }])
    await actor(viewer)
    await assert.rejects(review(), { code: '42501' })

    const group = '10000000-0000-0000-0000-000000000003'
    const nested = '10000000-0000-0000-0000-000000000004'
    const moved = '20000000-0000-0000-0000-000000000003'
    const movedLog = '30000000-0000-0000-0000-000000000002'
    const merge = ids => db.query('select merge_vocabulary_folder($1,$2,$3::uuid[])', [group, child, ids])
    await actor(owner)
    await commit([
      insert('folders', group, { name: 'AI Group', parent_id: child }),
      insert('folders', nested, { name: 'Nested', parent_id: group }),
      insert('notes', moved, card(group)),
      insert('reviews', moved, { ...progress, note_id: moved, card_key: 'forward' }),
      insert('reviewLogs', movedLog, { note_id: moved, card_key: 'forward', reviewed_at: now, log: {} }),
    ])
    await assert.rejects(merge([]), { code: '40001' })
    await db.query("insert into folder_members(folder_id,user_id,role) values($1,$2,'viewer')", [child, viewer])
    await assert.rejects(merge([moved]), { code: '42501' })
    await db.query('delete from folder_members where folder_id = $1 and user_id = $2', [child, viewer])
    await merge([moved])
    assert.deepEqual((await db.query('select folder_id, deleted_at from notes where id = $1', [moved])).rows, [{ folder_id: child, deleted_at: null }])
    assert.deepEqual((await db.query('select parent_id from folders where id = $1', [nested])).rows, [{ parent_id: child }])
    assert.equal((await db.query('select id from folders where id = $1 and deleted_at is null', [group])).rows.length, 0)
    assert.equal((await db.query('select review_revision from user_card_progress where note_id = $1', [moved])).rows[0].review_revision, 1)
    assert.deepEqual((await db.query('select id from review_logs where note_id = $1', [moved])).rows, [{ id: movedLog }])

    const destination = '10000000-0000-0000-0000-000000000005'
    await commit([insert('folders', destination, { name: 'Destination' })])
    const move = (id, parent, expected) => db.query('select move_vocabulary_folder($1,$2,$3)', [id, parent, expected])
    await assert.rejects(move(nested, destination, null), { code: '40001' })
    await move(nested, destination, child)
    assert.deepEqual((await db.query('select parent_id from folders where id = $1', [nested])).rows, [{ parent_id: destination }])
    await assert.rejects(move(destination, nested, null), { code: '23514' })
    await move(nested, null, destination)
    assert.deepEqual((await db.query('select parent_id from folders where id = $1', [nested])).rows, [{ parent_id: null }])
    const edit = (id, name, parent, expected) => db.query('select edit_vocabulary_folder($1,$2,$3,$4)', [id, name, parent, expected])
    await edit(nested, 'Renamed', destination, null)
    assert.deepEqual((await db.query('select name, parent_id from folders where id = $1', [nested])).rows, [{ name: 'Renamed', parent_id: destination }])
    await assert.rejects(edit(destination, 'Rejected', nested, null), { code: '23514' })
    assert.deepEqual((await db.query('select name from folders where id = $1', [destination])).rows, [{ name: 'Destination' }])
  } finally {
    await db.close()
  }
})
