import type { Note } from './cards'
import { db } from './db'
import type { VocabularyFolder } from './folders'

export async function saveVocabularyFolder(folder: VocabularyFolder, existing: boolean) {
  await db.transaction('rw', db.folders, async () => {
    if (existing) {
      await db.vocabulary?.commit([{ table: 'folders', op: 'update', id: folder.id, patch: { name: folder.name } }])
      await db.folders.update(folder.id, { name: folder.name, nameKey: folder.nameKey })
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
