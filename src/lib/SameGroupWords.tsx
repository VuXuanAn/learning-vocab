import { Menu } from '@base-ui/react/menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronDown } from 'lucide-react'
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

export default function SameGroupWords({ note, portalContainer }: { note: Note; portalContainer?: Menu.Portal.Props['container'] }) {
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
  return <DropdownMenu>
    <DropdownMenuTrigger className="group flex cursor-pointer items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800 hover:bg-emerald-100">
      Xem các từ cùng loại <ChevronDown size={16} className="group-aria-expanded:rotate-180"/>
    </DropdownMenuTrigger>
    <DropdownMenuContent portalContainer={portalContainer} align="end" sideOffset={6} className="w-80 max-w-[calc(100vw-2rem)] space-y-1 p-2">
      {groups.map(([type, rows]) => <DropdownMenuGroup key={type}>
        <DropdownMenuLabel className="font-bold text-emerald-800">{type || 'Chưa rõ từ loại'}</DropdownMenuLabel>
        {rows.map(({ card, folder }) => {
          const params = new URLSearchParams(location.search)
          params.set('note', card.id)
          return <Menu.LinkItem key={card.id} render={<Link to={{ pathname: location.pathname === '/review' ? '/review' : '/cards', search: '?' + params }}/> }
            className="flex flex-col rounded-lg px-2 py-1.5 text-sm break-words outline-none data-highlighted:bg-emerald-50">
            <span className="min-w-0 text-slate-600"><strong className="text-emerald-700">{noteWord(card)}</strong> {noteMeaning(card)}</span>
            <span className="min-w-0 text-xs text-slate-500">{folder || 'Chưa có thư mục'}</span>
          </Menu.LinkItem>
        })}
      </DropdownMenuGroup>)}
    </DropdownMenuContent>
  </DropdownMenu>
}
