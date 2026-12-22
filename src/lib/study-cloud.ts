import { db, getActiveUserId } from './db'
import { supabase } from './supabase'

export type StudyCounter = { day: string; subject: string; ms: number; source: string }

let uploading: Promise<void> | undefined
async function upload() {
  const user_id = getActiveUserId()
  if (!user_id || !supabase) throw new Error('Chưa kết nối Supabase.')
  const pending = await db.studyTime.where('pending').equals(1).toArray()
  for (let i = 0; i < pending.length; i += 200) {
    const batch = pending.slice(i, i+200)
    const { error } = await supabase.rpc('save_study_time', {
      p_rows: batch.map(({ day, subject, source, ms }) => ({ user_id, day, subject, source, ms })),
    })
    if (error) throw error
    await db.transaction('rw', db.studyTime, async () => {
      for (const row of batch) {
        const key: [string, string] = [row.day, row.subject]
        const current = await db.studyTime.get(key)
        if (current?.source === row.source && current.ms === row.ms) await db.studyTime.update(key, { pending: 0 })
      }
    })
  }
}

export function syncTime() {
  return uploading ??= upload().finally(() => { uploading = undefined })
}

export async function loadTime(first: string, last: string) {
  const user = getActiveUserId()
  if (!user || !supabase) throw new Error('Chưa kết nối Supabase.')
  const rows: StudyCounter[] = []
  for (;;) {
    const { data, error } = await supabase.from('study_time').select('day,subject,source,ms')
      .eq('user_id', user).gte('day', first).lte('day', last)
      .order('day').order('subject').order('source').range(rows.length, rows.length+499)
    if (error) throw error
    rows.push(...data)
    if (data.length < 500) return rows
  }
}
