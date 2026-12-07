import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

const name = 'vocab-library-storage-tests'
const asUrl = source => 'data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(source)).toString('base64')
const note = (id, folderId) => ({ id, folderId, kind: 'basic', front: 'word', back: 'meaning', extra: '', tags: '', createdAt: Date.now() })
const dbSource = readFileSync(new URL('../src/lib/db.ts', import.meta.url), 'utf8').replace("'vocab-rows-unassigned'", JSON.stringify(name)).replace("'dexie'", JSON.stringify(import.meta.resolve('dexie')))
const dbUrl = asUrl(dbSource)
const { db } = await import(dbUrl)
const foldersUrl = asUrl(readFileSync(new URL('../src/lib/folders.ts', import.meta.url), 'utf8'))
const syncErrorUrl = asUrl(readFileSync(new URL('../src/lib/row-sync-error.ts', import.meta.url), 'utf8'))
const cloudUrl = asUrl('export const supabase = { rpc: (...args) => globalThis.folderTestRpc(...args) }')
const storageSource = readFileSync(new URL('../src/lib/folder-storage.ts', import.meta.url), 'utf8')
  .replace("'./db'", JSON.stringify(dbUrl)).replace("'./folders'", JSON.stringify(foldersUrl))
  .replace("'dexie'", JSON.stringify(import.meta.resolve('dexie')))
  .replace("'./supabase'", JSON.stringify(cloudUrl)).replace("'./row-sync-error'", JSON.stringify(syncErrorUrl))
const { saveNotesToFolder, deleteFolder, saveVocabularyFolder } = await import(asUrl(storageSource))

test('folder integrity in the row cache', async context => {
  try {
    await db.open()
    await db.folders.add({id:'existing',name:'Existing',nameKey:'existing',createdAt:1})
    await db.notes.add(note('valid','existing'))
    await context.test('rejects absent, missing, all or mismatched folders', async () => {
      for (const id of ['', 'all', 'deleted']) await assert.rejects(() => saveNotesToFolder([note('bad', id)], id))
      await assert.rejects(() => saveNotesToFolder([note('bad', 'wrong')], 'existing'))
      assert.equal(await db.notes.get('bad'), undefined)
    })
    await context.test('saves to chosen folder and rolls back whole batch on duplicate IDs', async () => {
      await saveNotesToFolder([note('new', 'existing')], 'existing')
      assert.equal((await db.notes.get('new')).folderId, 'existing')
      await assert.rejects(() => saveNotesToFolder([note('rolled-back', 'existing'), note('new', 'existing')], 'existing'))
      assert.equal(await db.notes.get('rolled-back'), undefined)
    })
    await context.test('deletes a populated folder and its reviews while preserving child folders', async () => {
      await db.folders.bulkAdd([{ id: 'empty', name: 'Empty', nameKey: 'empty', parentId: 'existing', createdAt: 1 }, { id: 'child', name: 'Child', nameKey: 'child', parentId: 'empty', createdAt: 1 }])
      await db.notes.bulkAdd([note('removed', 'empty'), note('retained', 'child')])
      await db.reviews.add({ id: 'review', noteId: 'removed' })
      await db.reviewLogs.add({ id: 'log', noteId: 'removed' })
      await deleteFolder('empty')
      assert.equal(await db.folders.get('empty'), undefined)
      assert.equal(await db.notes.get('removed'), undefined)
      assert.equal(await db.reviews.get('review'), undefined)
      assert.equal(await db.reviewLogs.get('log'), undefined)
      assert.equal((await db.folders.get('child')).parentId, 'existing')
      assert.ok(await db.notes.get('retained'))
    })
    await context.test('leaves the cache unchanged when the server rejects a write', async () => {
      db.vocabulary = { commit: async () => { throw new Error('Supabase unavailable') } }
      try {
        await assert.rejects(() => saveNotesToFolder([note('unsaved', 'existing')], 'existing'), /Supabase unavailable/)
        await assert.rejects(() => deleteFolder('existing'), /Supabase unavailable/)
        assert.equal(await db.notes.get('unsaved'), undefined)
        assert.ok(await db.folders.get('existing'))
        assert.ok(await db.notes.get('valid'))
      } finally { db.vocabulary = undefined }
    })
    await context.test('moves a subtree without rewriting its cards', async () => {
      await db.folders.add({ id: 'destination', name: 'Destination', nameKey: 'destination', createdAt: 1 })
      const child = await db.folders.get('child')
      const destination = await db.folders.get('destination')
      const requests = []
      globalThis.folderTestRpc = async (...args) => { requests.push(args); return { error: null } }
      db.vocabulary = { commit: async () => {} }
      await saveVocabularyFolder({ ...child, parentId: 'destination' }, true)
      assert.equal((await db.folders.get('child')).parentId, 'destination')
      assert.equal((await db.notes.get('retained')).folderId, 'child')
      await assert.rejects(() => saveVocabularyFolder({ ...destination, parentId: 'child' }, true))
      await saveVocabularyFolder({ ...child, name: 'New name', nameKey: 'new name', parentId: '' }, true)
      assert.equal((await db.folders.get('child')).parentId, '')
      assert.equal((await db.folders.get('child')).name, 'New name')
      assert.deepEqual(requests.map(([name]) => name), ['move_vocabulary_folder', 'edit_vocabulary_folder'])
      delete globalThis.folderTestRpc
      db.vocabulary = undefined
    })
  } finally { await db.delete() }
})
