import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { toast } from 'sonner'
import { db } from './db'
import { syncTime } from './study-cloud'
import { splitTime, subjectFor } from './study-time'

async function record(subject: string, start: number, end: number) {
  await db.transaction('rw', db.studyTime, async () => {
    for (const { day, ms } of splitTime(start, end)) {
      const previous = await db.studyTime.get([day, subject])
      await db.studyTime.put({ day, subject, ms: (previous?.ms ?? 0) + ms,
        source: previous?.source ?? crypto.randomUUID(), pending: 1 })
    }
  })
}

export default function StudyTracker() {
  const subject = subjectFor(useLocation().pathname)
  useEffect(() => {
    const sync = () => void syncTime().catch(() => { /* Pending rows retry on reconnect. */ })
    sync()
    const timer = window.setInterval(sync, 30000)
    window.addEventListener('online', sync)
    return () => {
      clearInterval(timer)
      window.removeEventListener('online', sync)
    }
  }, [])
  useEffect(() => {
    if (!subject) return
    let started: number | undefined
    function flush(final: boolean) {
      const end = Date.now()
      const start = started
      started = undefined
      // Ignore suspended timers after the machine wakes from sleep.
      if (start === undefined || end <= start || end-start > 15000) return
      void record(subject!, start, end).then(() => {
        if (final) void syncTime().catch(() => { /* Retry from IndexedDB. */ })
      }).catch(() => toast.error('Không lưu được thời gian học.', { id: 'study-time' }))
    }
    const stop = () => flush(true)
    const active = () => document.visibilityState === 'visible' && document.hasFocus()
    function refresh() {
      if (!active()) stop()
      else started ??= Date.now()
    }
    refresh()
    const timer = window.setInterval(() => {
      if (started === undefined) return
      if (!active()) { started = undefined; return }
      flush(false)
      started = Date.now()
    }, 5000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    window.addEventListener('blur', stop)
    window.addEventListener('pagehide', stop)
    window.addEventListener('pageshow', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('blur', stop)
      window.removeEventListener('pagehide', stop)
      window.removeEventListener('pageshow', refresh)
      stop()
    }
  }, [subject])
  return null
}
