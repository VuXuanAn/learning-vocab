import { useEffect, useState, type ReactNode } from 'react'
import { prepareAccountWorkspace } from './account-workspace'
import { Button } from '@/components/ui/button'
import { db } from './db'
import { supabase } from './supabase'
import { openVocabularyCloud } from './vocabulary-cloud'
export default function AccountWorkspace({ userId, children }: { userId: string; children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    setReady(false); setError('')
    async function open() {
      await prepareAccountWorkspace(userId)
      if (!supabase) throw new Error('Chưa cấu hình Supabase.')
      const client = supabase
      const load = () => openVocabularyCloud(db, client, userId)
      if (navigator.locks) await navigator.locks.request('vocab-rows-' + userId, load)
      else await load()
    }
    void open().then(() => { if (active) setReady(true) }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Không thể tải dữ liệu từ Supabase.')
    })
    return () => { active = false }
  }, [userId, attempt])
  if (error) return <main className="mx-auto max-w-xl space-y-4 px-6 py-16 text-center"><h1 className="text-xl font-semibold">Chưa mở được kho từ vựng</h1><p role="alert" className="text-sm leading-6 text-slate-500">{error}</p><Button onClick={() => setAttempt(value => value + 1)}>Thử lại</Button></main>
  if (!ready) return <main role="status" className="p-12 text-center text-slate-500">Đang mở kho từ vựng của bạn…</main>
  return children
}
