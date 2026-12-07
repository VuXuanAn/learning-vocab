import Dexie from 'dexie'
import type { Note } from './cards'
import { db } from './db'
import { folderIds, type VocabularyFolder } from './folders'
import { contextualSyncError } from './row-sync-error'
import { supabase } from './supabase'

export async function saveVocabularyFolder(folder: VocabularyFolder, existing: boolean) {
  await db.transaction('rw', db.folders, async () => {
    if (existing) {
      const folders = await db.folders.toArray()
      const current = folders.find(item => item.id === folder.id)
      const parentId = folder.parentId ?? ''
      const parent = folders.find(item => item.id === parentId)
      if (!current || (current.permission && current.permission !== 'owner') ||
        (parentId && (!parent || (parent.permission && parent.permission !== 'owner')))) {
        throw new Error('Chỉ có thể chỉnh sửa các thư mục bạn sở hữu.')
      }
      if (folderIds(folder.id, folders).has(parentId)) throw new Error('Không thể chọn chính thư mục này hoặc thư mục con.')
      const previousParentId = current.parentId ?? ''
      if (parentId === previousParentId) {
        await db.vocabulary?.commit([{ table: 'folders', op: 'update', id: folder.id, patch: { name: folder.name } }])
      } else if (db.vocabulary) {
        const client = supabase
        if (!client) throw new Error('Chưa kết nối Supabase.')
        await Dexie.waitFor(Dexie.ignoreTransaction(async () => {
          const args = {
            p_folder_id: folder.id, p_parent_id: parentId || null,
            p_expected_parent_id: previousParentId || null,
          }
          const renaming = current.name !== folder.name
          const { error } = renaming
            ? await client.rpc('edit_vocabulary_folder', { ...args, p_name: folder.name })
            : await client.rpc('move_vocabulary_folder', args)
          if (error?.code === 'PGRST202') {
            throw new Error('Cần áp dụng migration ' + (renaming ? '018_edit_vocabulary_folder.sql' : '017_move_vocabulary_folder.sql') + ' trên Supabase.')
          }
          if (error?.code === '40001') throw new Error('Thư mục đã thay đổi. Hãy tải lại trang rồi thử lại.')
          if (error?.code === '23505') throw new Error('Tên thư mục đã tồn tại ở vị trí mới.')
          if (error?.code === '23514') throw new Error('Tên hoặc thư mục cha không hợp lệ.')
          if (error) throw contextualSyncError(error, 'edit_vocabulary_folder', 'write')
        }), 20_000)
      }
      await db.folders.update(folder.id, { name: folder.name, nameKey: folder.nameKey, parentId })
    } else {
      if (folder.parentId && !await db.folders.get(folder.parentId)) throw new Error('Thư mục cha đã bị xóa.')
      await db.vocabulary?.commit([{ table: 'folders', op: 'insert', row: folder }])
      await db.folders.add(folder)
    }
  })
}

export async function setFolderReverseCards(id: string, reverseCards: boolean) {
  await db.transaction('rw', db.folders, async () => {
    await db.vocabulary?.commit([{ table: 'folders', op: 'update', id, patch: { reverse_cards: reverseCards } }])
    await db.folders.update(id, { reverseCards })
  })
}

export async function saveNotesToFolder(notes: Note[], folderId: string) {
  if (!folderId || folderId === 'all' || notes.some(note => note.folderId !== folderId)) throw new Error('Hãy chọn thư mục trước khi lưu.')
  await db.transaction('rw', db.notes, db.folders, async () => {
    const folder = await db.folders.get(folderId)
    if (folder?.permission === 'viewer') throw new Error('Bạn chỉ có quyền xem bộ thẻ này.')
    if (!folder) throw new Error('Thư mục đã bị xóa. Hãy chọn thư mục khác.')
    await db.vocabulary?.commit(notes.map(row => ({ table: 'notes', op: 'insert', row })))
    await db.notes.bulkAdd(notes)
  })
}
export async function deleteFolder(folderId: string) {
  await db.transaction('rw', [db.notes, db.folders, db.reviews, db.reviewLogs], async () => {
    const folder = await db.folders.get(folderId)
    if (!folder) return
    if (folder.permission && folder.permission !== 'owner') throw new Error('Chỉ chủ sở hữu được xóa thư mục.')
    const notes = db.notes.where('folderId').equals(folderId)
    const noteIds = await notes.primaryKeys()
    await db.vocabulary?.commit([{ table: 'folders', op: 'delete', id: folderId }])
    if (noteIds.length) {
      await db.reviews.where('noteId').anyOf(noteIds).delete()
      await db.reviewLogs.where('noteId').anyOf(noteIds).delete()
      await notes.delete()
      const removed = new Set(noteIds)
      for (const note of await db.notes.toArray()) {
        if (note.readOnly) continue
        const entries = Object.entries(note.values ?? {})
        const retained = entries.filter(([key, value]) => !key.startsWith('__relatedNote:') || !removed.has(value))
        if (retained.length !== entries.length) await db.notes.update(note.id, { values: Object.fromEntries(retained) })
      }
    }
    await db.folders.filter(child => child.parentId === folderId && (!child.permission || child.permission === 'owner')).modify({ parentId: folder.parentId ?? '' })
    await db.folders.delete(folderId)
  })
}

export async function mergeFolderIntoParent(folderId: string) {
  return db.transaction('rw', db.folders, db.notes, async () => {
    const folder = await db.folders.get(folderId)
    const parent = folder?.parentId ? await db.folders.get(folder.parentId) : undefined
    if (!folder || !parent || (folder.permission && folder.permission !== 'owner') ||
      (parent.permission && parent.permission !== 'owner')) {
      throw new Error('Chỉ chủ sở hữu mới có thể gộp vào thư mục cha.')
    }
    const notes = db.notes.where('folderId').equals(folder.id)
    const noteIds = (await notes.primaryKeys()).sort()
    await db.vocabulary?.mergeFolder(folder.id, parent.id, noteIds)
    await notes.modify({ folderId: parent.id })
    await db.folders.filter(child => child.parentId === folder.id).modify({ parentId: parent.id })
    await db.folders.delete(folder.id)
    return parent.name
  })
}
