import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { db } from '../lib/db'
import { combinedTime, dayKey, duration, monthDays, subjects } from '../lib/study-time'
import { loadTime, syncTime, type StudyCounter } from '../lib/study-cloud'
import './CalendarPage.css'

const weekdays = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
const fullDate = (date: Date) => date.toLocaleDateString('vi-VN', { day:'numeric', month:'long', year:'numeric' })

export default function CalendarPage() {
  const [today, setToday] = useState(() => new Date())
  const [selected, select] = useState(today)
  useEffect(() => {
    const timer = setInterval(() => {
      const now = new Date()
      if (dayKey(now) !== dayKey(today)) setToday(now)
    }, 30000)
    return () => clearInterval(timer)
  }, [today])
  const month = selected.getMonth(), year = selected.getFullYear()
  const days = monthDays(selected)
  const first = dayKey(days[0]), last = dayKey(days[days.length-1])
  const local = useLiveQuery(() => db.studyTime.where('day').between(first,last,true,true).toArray(), [first,last])
  const [cloud, setCloud] = useState<StudyCounter[]>([])
  const [offline, setOffline] = useState(false)
  useEffect(() => {
    let cancelled = false, loading = false
    async function update() {
      if (loading || document.hidden) return
      loading = true
      try {
        const data = await loadTime(first, last)
        if (!cancelled) setCloud(data)
        await syncTime()
        if (!cancelled) setOffline(false)
      } catch {
        if (!cancelled) setOffline(true)
      } finally { loading = false }
    }
    void update()
    const timer = window.setInterval(update, 60000)
    window.addEventListener('online', update)
    window.addEventListener('focus', update)
    return () => {
      cancelled = true
      clearInterval(timer)
      window.removeEventListener('online', update)
      window.removeEventListener('focus', update)
    }
  }, [first,last])
  const rows = local && combinedTime([...local, ...cloud.filter(row => row.day >= first && row.day <= last)])
  const times = new Map(rows?.map(row => [row.day + row.subject, row.ms]))
  const monthRows = rows?.filter(row => row.day.startsWith(dayKey(selected).slice(0,7))) ?? []
  const total = monthRows.reduce((sum,row) => sum + row.ms, 0)
  const daily = (date: Date) => subjects.map(item => ({...item, ms: times.get(dayKey(date)+item.name) ?? 0}))
  const current = daily(selected)
  const dayTotal = current.reduce((sum,item) => sum+item.ms,0)
  function move(delta: number) {
    const next = new Date(year, month+delta, 1)
    select(dayKey(next).slice(0,7) === dayKey(today).slice(0,7) ? today : next)
  }
  return <main className="study-calendar">
    <header className="flex flex-wrap items-center gap-3 pb-5">
      <h1 className="mr-auto flex items-center gap-2 text-2xl font-bold"><CalendarDays className="text-emerald-700"/>Calendar</h1>
      <button className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50" onClick={() => select(new Date())}>Hôm nay</button>
      <div className="flex items-center gap-1">
        <button aria-label="Tháng trước" onClick={() => move(-1)}><ChevronLeft size={19}/></button>
        <h2 aria-live="polite" className="w-32 text-center font-semibold">Tháng {month+1}, {year}</h2>
        <button aria-label="Tháng sau" onClick={() => move(1)}><ChevronRight size={19}/></button>
      </div>
    </header>
    <div className="calendar-body">
      <div className="calendar-grid" style={{gridTemplateRows:'36px repeat(' + days.length/7 + ', minmax(106px, 1fr))'}}>
        {weekdays.map(label => <div key={label} className="grid place-items-center bg-white text-xs font-semibold text-slate-500">{label}</div>)}
        {days.map(date => {
          const key = dayKey(date), entries = daily(date).filter(item => item.ms)
          const sum = entries.reduce((n,item) => n+item.ms,0)
          const label = [fullDate(date), ...entries.map(item => item.name+' '+duration(item.ms))].join(', ')
          return <button key={key} onClick={() => select(date)} aria-label={label} title={label}
            aria-pressed={key===dayKey(selected)} aria-current={key===dayKey(today) ? 'date' : undefined}
            className={'calendar-day '+(date.getMonth()===month?'bg-white':'bg-slate-50 text-slate-400')}>
            <span className="day-number">{date.getDate()}</span>
            {sum>0 && <span className="day-sum">{duration(sum)}</span>}
            <span className="day-entries">{entries.map(item => <span key={item.name} style={{color:item.color}}>
              <i/><span>{item.name}</span><b>{duration(item.ms)}</b>
            </span>)}</span>
          </button>
        })}
      </div>
      <aside className="calendar-summary">
        <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-slate-900">
          <h2 className="text-sm font-semibold">Tổng tháng {month+1}</h2>
          <p className="my-2 text-3xl font-bold tabular-nums text-emerald-900">{rows ? duration(total) : '…'}</p>
          <p className="text-sm text-slate-700">{new Set(monthRows.map(row => row.day)).size} ngày học</p>
          {total>0 && <div className="mt-4 space-y-2 border-t border-emerald-200 pt-4">{subjects.map(item => {
            const ms = monthRows.reduce((n,row) => row.subject===item.name?n+row.ms:n,0)
            return ms>0 && <p key={item.name} className="flex justify-between text-sm"><span>{item.name}</span>{duration(ms)}</p>
          })}</div>}
        </section>
        <section aria-live="polite" className="rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold">{fullDate(selected)}</h2>
          <p className="mt-1 mb-4 text-xl font-bold text-emerald-800">{rows ? duration(dayTotal) : '…'}</p>
          {current.map(item => <div key={item.name} className="flex items-center gap-2 border-t border-slate-100 py-2.5 text-sm">
            <i style={{color:item.color}}/>{item.name}<span className="ml-auto font-medium tabular-nums">{duration(item.ms)}</span>
          </div>)}
          {rows && !dayTotal && <p className="mt-2 text-xs text-slate-500">Chưa ghi nhận giờ học trong ngày này.</p>}
        </section>
        <p role="status" className="px-1 text-xs leading-5 text-slate-600">
          {offline ? 'Chưa đồng bộ được với Supabase. Giờ học được lưu trên thiết bị và sẽ tự đồng bộ lại.' :
            'Chỉ tính giờ khi tab học đang hoạt động. Mỗi tổng thời gian được làm tròn lên phút.'}
        </p>
      </aside>
    </div>
  </main>
}
