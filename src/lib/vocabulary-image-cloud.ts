import { db, getActiveUserId } from './db'
import { supabase } from './supabase'
import type { VocabularyImage, VocabularyImagePin } from './vocabulary-image'

const bucket = 'vocabulary-images'
const fields = 'id,name,created_at,pins'
type ImageRow = { id: string; name: string; created_at: string; pins: Record<string, VocabularyImagePin> }
export type CloudVocabularyImage = Omit<VocabularyImage, 'image'>

function connection() {
  const owner = getActiveUserId()
  if (!supabase || !owner) throw new Error('Hãy đăng nhập để mở thư viện ảnh.')
  return { client: supabase, owner }
}

function decode(row: ImageRow): CloudVocabularyImage {
  return { id: row.id, name: row.name, createdAt: Date.parse(row.created_at), pins: Object.values(row.pins) }
}

export async function migrateVocabularyImages(imageId?: string) {
  const pending = imageId ? await db.vocabularyImages.where('id').equals(imageId).toArray() : await db.vocabularyImages.toArray()
  const { client, owner } = connection()
  for (const image of pending) {
    const current = await client.from('vocabulary_images').select('id').eq('owner_id', owner).eq('id', image.id).maybeSingle()
    if (current.error) throw new Error(current.error.message)
    if (!current.data) {
      const upload = await client.storage.from(bucket).upload(`${owner}/${image.id}`, image.image, { upsert: true })
      if (upload.error) throw new Error(upload.error.message)
      const saved = await client.from('vocabulary_images').upsert({
        owner_id: owner, id: image.id, name: image.name, created_at: new Date(image.createdAt).toISOString(),
        pins: Object.fromEntries(image.pins.map(pin => [pin.id, pin])),
      }, { onConflict: 'owner_id,id', ignoreDuplicates: true })
      if (saved.error) throw new Error(saved.error.message)
    }
    await db.vocabularyImages.delete(image.id)
  }
}

export async function listVocabularyImages() {
  const { client, owner } = connection()
  const images: CloudVocabularyImage[] = []
  const pageSize = 500
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client.from('vocabulary_images').select(fields).eq('owner_id', owner)
      .is('deleted_at', null)
      .order('created_at', { ascending: false }).order('id', { ascending: false })
      .range(offset, offset + pageSize - 1).returns<ImageRow[]>()
    if (error) throw new Error(error.message)
    images.push(...data.map(decode))
    if (data.length < pageSize) return images
  }
}

export async function getVocabularyImage(id: string) {
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) return undefined
  const { client, owner } = connection()
  const { data, error } = await client.from('vocabulary_images').select(fields).eq('owner_id', owner)
    .eq('id', id).is('deleted_at', null).maybeSingle<ImageRow>()
  if (error) throw new Error(error.message)
  return data ? decode(data) : undefined
}

export async function signVocabularyImage(id: string) {
  const { client, owner } = connection()
  const { data, error } = await client.storage.from(bucket).createSignedUrl(`${owner}/${id}`, 3600)
  if (error) throw new Error(error.message)
  return data.signedUrl
}

export async function renameVocabularyImage(id: string, name: string) {
  const { client, owner } = connection()
  const { error } = await client.from('vocabulary_images').update({ name }).eq('owner_id', owner).eq('id', id)
    .is('deleted_at', null).select('id').single()
  if (error) throw new Error(error.message)
}

export async function setVocabularyImagePin(imageId: string, pinId: string, pin: VocabularyImagePin | null) {
  const { client } = connection()
  const { error } = await client.rpc('set_vocabulary_image_pin', { p_image_id: imageId, p_pin_id: pinId, p_pin: pin })
  if (error) throw new Error(error.message)
}

export async function deleteVocabularyImage(id: string) {
  const { client, owner } = connection()
  const { error } = await client.from('vocabulary_images').update({
    deleted_at: new Date().toISOString(),
    pins: {},
  }).eq('owner_id', owner).eq('id', id).select('id').single()
  if (error) throw new Error(error.message)
  await removeImageFile(id)
}

export async function retryVocabularyImageCleanup() {
  const { client, owner } = connection()
  const { data, error } = await client.from('vocabulary_images').select('id').eq('owner_id', owner)
    .not('deleted_at', 'is', null).is('storage_removed_at', null).limit(20)
  if (error) throw new Error(error.message)
  for (const { id } of data) await removeImageFile(id)
}

async function removeImageFile(id: string) {
  const { client, owner } = connection()
  const { error } = await client.storage.from(bucket).remove([`${owner}/${id}`])
  if (error) throw new Error(error.message)
  const recorded = await client.from('vocabulary_images').update({ storage_removed_at: new Date().toISOString() })
    .eq('owner_id', owner).eq('id', id).not('deleted_at', 'is', null)
  if (recorded.error) throw new Error(recorded.error.message)
}
