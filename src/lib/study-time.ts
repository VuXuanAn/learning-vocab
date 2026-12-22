export const subjects = [
  { name: 'Từ vựng', color: '#047857', paths: ['folders','cards','vocab','add','review','irregular-verbs'] },
  { name: 'Shadowing', color: '#7c3aed', paths: ['speaking'] },
  { name: 'Reading', color: '#1d64c9', paths: ['reading'] },
  { name: 'Writing', color: '#b45309', paths: ['writing'] },
  { name: 'Grammar', color: '#be185d', paths: ['grammar'] },
]

export function subjectFor(path: string) {
  return subjects.find(subject => subject.paths.includes(path.split('/')[1]))?.name
}

export function dayKey(date: Date) {
  return [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-')
}

export function monthDays(date: Date) {
  const year = date.getFullYear(), month = date.getMonth()
  const offset = new Date(year, month, 1).getDay()
  const weeks = Math.ceil((offset + new Date(year, month+1, 0).getDate()) / 7)
  return Array.from({ length: weeks*7 }, (_, i) => new Date(year, month, 1-offset+i))
}

export function splitTime(start: number, end: number) {
  const parts = []
  while (start < end) {
    const date = new Date(start)
    const until = Math.min(end, new Date(date.getFullYear(), date.getMonth(), date.getDate()+1).getTime())
    parts.push({ day: dayKey(date), ms: until-start })
    start = until
  }
  return parts
}

export function combinedTime(counters: { source: string; day: string; subject: string; ms: number }[]) {
  const latest = new Map<string, typeof counters[number]>()
  for (const row of counters) {
    if ((latest.get(row.source)?.ms ?? 0) < row.ms) latest.set(row.source, row)
  }
  const totals = new Map<string, { day: string; subject: string; ms: number }>()
  for (const {day, subject, ms} of latest.values()) {
    const key = day + subject
    totals.set(key, { day, subject, ms: ms + (totals.get(key)?.ms ?? 0) })
  }
  return [...totals.values()]
}

export function duration(ms: number) {
  const minutes = Math.ceil(ms / 60000)
  const hours = Math.floor(minutes / 60)
  if (!hours) return minutes + 'p'
  return hours + 'h' + (minutes % 60 ? ' ' + minutes % 60 + 'p' : '')
}
