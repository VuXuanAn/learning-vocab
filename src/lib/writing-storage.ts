import { supabase } from './supabase'

export type WritingArticle = { id: string; folder_id: string; title: string; updated_at: string }
export type WritingFolder = { id: string; name: string; articles: WritingArticle[] }
export type WritingContent = { title: string; answer_html: string; correction_html: string }
export type WritingDocument = WritingArticle & WritingContent

const articleColumns = 'id,folder_id,title,updated_at' as const
const contentColumns = 'id,folder_id,title,updated_at,answer_html,correction_html' as const
export const legacyWritingArticle = 'original-draft'
export const writingLibraryKey = (ownerId: string) => 'writing-library-v1:' + ownerId
export const legacyWritingKey = (ownerId: string) => 'writing-draft-v1:' + ownerId

function client() {
  if (!supabase) throw new Error('Chưa cấu hình Supabase.')
  return supabase
}

function check(error: { code?: string; message: string } | null) {
  if (!error) return
  if (error.code === 'PGRST205' || error.code === '42P01') {
    throw new Error('Chưa có kho Writing trên Supabase. Hãy chạy migration 015_writing_library.sql rồi thử lại.')
  }
  throw new Error(error.message)
}

async function importOldWriting(ownerId: string) {
  const key = writingLibraryKey(ownerId)
  const originalKey = legacyWritingKey(ownerId)
  const marker = key + ':uploaded'
  let saved: unknown
  try {
    if (localStorage.getItem(marker)) return
    const raw = localStorage.getItem(key)
    saved = raw ? JSON.parse(raw) : localStorage.getItem(originalKey)
      ? [{ id: 'writing-practice', name: 'Luyện viết', articles: [{ id: legacyWritingArticle, title: 'Bản nháp trước đây' }] }]
      : []
  } catch {
    return
  }
  const folders: { owner_id: string; id: string; name: string }[] = []
  const articles: (WritingContent & { owner_id: string; id: string; folder_id: string })[] = []
  if (!Array.isArray(saved)) return
  for (const folder of saved) {
    if (typeof folder?.id !== 'string' || typeof folder.name !== 'string' || !Array.isArray(folder.articles)) continue
    folders.push({ owner_id: ownerId, id: folder.id, name: folder.name })
    for (const row of folder.articles) {
      if (typeof row?.id !== 'string' || typeof row.title !== 'string') continue
      const draftKey = key + ':' + row.id
      articles.push({
        owner_id: ownerId, id: row.id, folder_id: folder.id, title: row.title,
        answer_html: localStorage.getItem(row.id === legacyWritingArticle ? originalKey : draftKey + ':answer') ?? '',
        correction_html: localStorage.getItem(draftKey + ':correction') ?? '',
      })
    }
  }
  const db = client()
  if (folders.length) {
    const { error } = await db.from('writing_folders').upsert(folders, { onConflict: 'owner_id,id', ignoreDuplicates: true })
    check(error)
  }
  if (articles.length) {
    const { error } = await db.from('writing_articles').upsert(articles, { onConflict: 'owner_id,id', ignoreDuplicates: true })
    check(error)
  }
  try { localStorage.setItem(marker, 'true') } catch { /* Import is safe to retry. */ }
}

export async function loadWritingLibrary(ownerId: string): Promise<WritingFolder[]> {
  await importOldWriting(ownerId)
  const db = client()
  const folders: WritingFolder[] = []
  const articles: WritingArticle[] = []
  const pageSize = 500
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await db.from('writing_folders').select('id,name').eq('owner_id', ownerId)
      .order('created_at').order('id').range(offset, offset + pageSize - 1)
    check(error)
    for (const row of data ?? []) folders.push({ ...row, articles: [] })
    if (!data || data.length < pageSize) break
  }
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await db.from('writing_articles').select(articleColumns).eq('owner_id', ownerId)
      .order('created_at').order('id').range(offset, offset + pageSize - 1)
    check(error)
    articles.push(...(data ?? []))
    if (!data || data.length < pageSize) break
  }
  const byId = new Map(folders.map(folder => [folder.id, folder]))
  for (const article of articles) byId.get(article.folder_id)?.articles.push(article)
  return folders
}

export async function createWritingFolder(ownerId: string, name: string): Promise<WritingFolder> {
  const row = { id: crypto.randomUUID(), name }
  const { error } = await client().from('writing_folders').insert({ ...row, owner_id: ownerId })
  check(error)
  return { ...row, articles: [] }
}

export async function createWritingArticle(ownerId: string, folderId: string, title: string): Promise<WritingArticle> {
  const { data, error } = await client().from('writing_articles')
    .insert({ owner_id: ownerId, id: crypto.randomUUID(), folder_id: folderId, title }).select(articleColumns).single()
  check(error)
  if (!data) throw new Error('Chưa tạo được bài viết.')
  return data
}

export async function loadWritingArticle(ownerId: string, id: string): Promise<WritingDocument> {
  const { data, error } = await client().from('writing_articles').select(contentColumns)
    .eq('owner_id', ownerId).eq('id', id).maybeSingle()
  check(error)
  if (!data) throw new Error('Không tìm thấy bài Writing.')
  return data
}

export async function saveWritingArticle(ownerId: string, article: WritingArticle, content: WritingContent): Promise<WritingDocument> {
  const { data, error } = await client().from('writing_articles').update(content)
    .eq('owner_id', ownerId).eq('id', article.id).eq('updated_at', article.updated_at).select(contentColumns).maybeSingle()
  check(error)
  if (!data) throw new Error('Bài đã thay đổi ở thiết bị khác. Quay lại danh sách rồi mở lại bài để tải phiên bản mới.')
  return data
}
