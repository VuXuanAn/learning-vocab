import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useLocation } from 'react-router-dom'
import { groupRelatedNotes } from './card-groups'
import { noteMeaning, notePartOfSpeech } from './card-manager'
import type { Note } from './cards'
import { db } from './db'
import { folderPath } from './folders'
import { noteWord } from './related-words'

const labels = new Map([
  ['n', 'N'], ['noun', 'N'], ['danh từ', 'N'],
  ['adj', 'Adj'], ['adjective', 'Adj'], ['tính từ', 'Adj'],
  ['v', 'V'], ['verb', 'V'], ['động từ', 'V'],
  ['adv', 'Adv'], ['adverb', 'Adv'], ['trạng từ', 'Adv'],
])

export default function SameGroupWords({ note }: { note: Note }) {
  const location = useLocation()
  const groups = useLiveQuery(async () => {
    const notes = await db.notes.toArray()
    const members = groupRelatedNotes(notes, [note])[0]?.members.filter(row => row.id !== note.id)
    if (!members?.length) return []
    const folders = await db.folders.toArray()
    const byType = new Map<string, { card: Note; folder: string }[]>()
    for (const card of members) {
      const folder = card.folderId ? folderPath(card.folderId, folders).map(row => row.name).join(' / ') : ''
      const types = notePartOfSpeech(card).split(/[,/;|]+/).map(value => value.replace(/[().]/g, '').trim())
      for (const type of new Set(types.map(value => labels.get(value.toLowerCase()) ?? value))) {
        if (!type && types.some(Boolean)) continue
        const rows = byType.get(type) ?? []
        rows.push({ card, folder })
        byType.set(type, rows)
      }
    }
    return [...byType]
  }, [note.id])

  if (!groups?.length) return null
  return <section className="space-y-2 border-t border-slate-100 pt-4 text-left">
    <h3 className="font-medium text-slate-600">Từ cùng loại</h3>
    {groups.map(([type, rows]) => <div key={type} className="flex items-baseline gap-3 text-sm">
      <span className="font-semibold text-slate-500">{type || 'Chưa rõ từ loại'}</span>
      <div className="min-w-0 space-y-1">
        {rows.map(({ card, folder }) => {
          const params = new URLSearchParams(location.search)
          params.set('note', card.id)
          return <Link key={card.id} title={folder || 'Chưa có thư mục'}
            to={{ pathname: location.pathname === '/review' ? '/review' : '/cards', search: '?' + params }}
            className="block break-words text-slate-600 hover:decoration-2">
            <strong className="text-emerald-700 underline underline-offset-4">{noteWord(card)}</strong> {noteMeaning(card)}
          </Link>
        })}
      </div>
    </div>)}
  </section>
}
