import Dexie from 'dexie'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { VocabDatabase } from './db'
import { decodeRow, encodeRow, stable, type LocalRow, type SyncedRow } from './row-codec'
import { createRowTransport } from './row-transport'
import { syncRowCycle } from './row-sync'
import { contextualSyncError } from './row-sync-error'
import type { Note } from './cards'
import type { VocabularyFolder } from './folders'
import type { CardTemplate } from './templates'
import type { ReviewRecord } from './review'
import type { SavedReviewLog } from './review-storage'

const tables = ['folders', 'templates', 'notes', 'reviews', 'reviewLogs'] as const
type VocabularyTable = typeof tables[number]
type InsertRows = {
  folders: VocabularyFolder
  templates: CardTemplate
  notes: Note
  reviews: ReviewRecord
  reviewLogs: SavedReviewLog
}
export type VocabularyChange =
  | { [K in VocabularyTable]: { table: K; op: 'insert'; row: InsertRows[K] } }[VocabularyTable]
  | { table: 'folders'; op: 'update'; id: string; patch: { name?: string; reverse_cards?: boolean } }
  | { table: 'notes'; op: 'update'; row: Note; previous: Note }
  | { table: 'folders' | 'notes'; op: 'delete'; id: string }

export interface VocabularyWriter {
  commit(changes: VocabularyChange[]): Promise<void>
  mergeFolder(folderId: string, parentId: string, noteIds: string[]): Promise<void>
  review(record: ReviewRecord, log: SavedReviewLog, expected: number): Promise<void>
}

export async function openVocabularyCloud(account: VocabDatabase, client: SupabaseClient, userId: string) {
  const transport = createRowTransport(client, userId)
  const { error } = await client.rpc('write_vocabulary', { p_changes: [] })
  if (error?.code === 'PGRST202') throw new Error('Hãy chạy 014_direct_vocabulary.sql trong Supabase SQL Editor, rồi thử lại.')
  if (error) throw contextualSyncError(error, 'write_vocabulary', 'open')
  const marker = 'vocabulary-cloud-v1'
  const cachedBases = () => account.syncRows.where('table').anyOf([...tables]).toArray()

  // Preserve pending rows from installations that used the old local library.
  if (!await account.syncMeta.get(marker)) {
    const bases = new Map((await cachedBases()).map(row => [row.key, row.value]))
    let pending = false
    for (const table of tables) {
      for (const row of await account[table].toArray()) {
        const key = table + ':' + row.id
        if (stable(encodeRow(table, row)) !== stable(bases.get(key) ?? null)) pending = true
        bases.delete(key)
      }
    }
    if (pending || [...bases.values()].some(value => value !== null)) {
      await account.transaction('rw', [...tables.map(table => account[table]), account.syncRows, account.syncBackups], async () => {
        if (await account.syncBackups.get(marker)) return
        await account.syncBackups.add({
          id: marker, createdAt: new Date().toISOString(),
          tables: Object.fromEntries(await Promise.all(tables.map(async table => [table, await account[table].toArray()]))),
          bases: await cachedBases(),
        })
      })
      await syncRowCycle(account, transport, () => true, 'merge', tables)
    }
    await account.syncMeta.put({ id: marker, lastSyncAt: new Date().toISOString(), mode: 'migration' })
  }

  await account.transaction('rw', [...tables.map(table => account[table]), account.syncRows], async () => {
    const bases = await cachedBases()
    const loaded = await Dexie.waitFor(Dexie.ignoreTransaction(() => Promise.all(tables.map(async table => ({
      table, rows: await transport.load(table, bases.filter(row => row.table === table)),
    })))), 60_000)
    const folders = new Map(loaded.find(item => item.table === 'folders')!.rows.filter(row => !row.deleted_at).map(row => [row.id, row]))
    const notes = new Set(loaded.find(item => item.table === 'notes')!.rows.filter(row => !row.deleted_at && folders.has(row.folder_id)).map(row => row.id))
    const acknowledgements: SyncedRow[] = []
    for (const { table, rows } of loaded) {
      const records: LocalRow[] = []
      for (const row of rows) {
        const visible = !row.deleted_at && (table === 'notes' ? notes.has(row.id) :
          table === 'reviews' || table === 'reviewLogs' ? notes.has(row.note_id) : true)
        if (table === 'notes') row.readOnly = folders.get(row.folder_id)?.permission === 'viewer'
        const record = decodeRow(table, row)
        if (visible) records.push(record)
        acknowledgements.push({ key: table + ':' + record.id, id: record.id, table, remote: row, value: null })
      }
      await account.table(table).clear()
      await account.table(table).bulkPut(records)
    }
    await account.syncRows.where('table').anyOf([...tables]).delete()
    await account.syncRows.bulkPut(acknowledgements)
  })

  account.vocabulary = {
    async mergeFolder(folderId, parentId, noteIds) {
      await Dexie.waitFor(Dexie.ignoreTransaction(async () => {
        const { error } = await client.rpc('merge_vocabulary_folder', {
          p_folder_id: folderId, p_parent_id: parentId, p_note_ids: noteIds,
        })
        if (error?.code === 'PGRST202') throw new Error('Cần áp dụng migration 016_merge_vocabulary_folder.sql trên Supabase.')
        if (error?.code === '40001') throw new Error('Danh sách thẻ đã thay đổi. Hãy tải lại trang rồi thử lại.')
        if (error?.code === '42501') throw new Error('Chỉ có thể gộp thư mục của bạn khi cả thư mục con và thư mục cha chưa được chia sẻ.')
        if (error) throw contextualSyncError(error, 'merge_vocabulary_folder', 'write')
      }), 20_000)
    },
    async commit(changes) {
      if (!changes.length) return
      const payload = changes.map(change => {
        if (change.op === 'insert') return { table: change.table, op: change.op, id: change.row.id, data: encodeRow(change.table, change.row) }
        if (change.op === 'delete') return change
        if (change.table === 'folders') return { table: change.table, op: change.op, id: change.id, data: change.patch }
        const previous = encodeRow('notes', change.previous)
        const next = encodeRow('notes', change.row)
        const fields = Object.keys(next).filter(key => stable(previous[key]) !== stable(next[key]))
        return { table: change.table, op: change.op, id: change.row.id,
          data: Object.fromEntries(fields.map(key => [key, next[key]])),
          expected: Object.fromEntries(fields.map(key => [key, previous[key]])),
        }
      })
      await Dexie.waitFor(Dexie.ignoreTransaction(async () => {
        const { error } = await client.rpc('write_vocabulary', { p_changes: payload })
        if (error?.code === '40001') throw new Error('Thẻ đã thay đổi trên Supabase. Hãy tải lại trang và mở lại thẻ.')
        if (error) throw contextualSyncError(error, 'write_vocabulary', 'write')
      }), 20_000)
    },
    async review(record, log, expected) {
      try {
        await Dexie.waitFor(Dexie.ignoreTransaction(() =>
          transport.review(encodeRow('reviews', record), expected, [{ id: log.id, ...encodeRow('reviewLogs', log) }])
        ), 20_000)
      } catch (error) {
        if ((error as { code?: string })?.code === '40001') throw new Error('Lịch ôn đã thay đổi trên Supabase. Hãy tải lại trang trước khi ôn tiếp.')
        throw error
      }
    },
  }
}
