import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db'
import type { Note } from './cards'
import { noteMeaning, notePartOfSpeech } from './card-manager'
import { folderPath } from './folders'
import { noteWord, relationLabels, semanticLinks, setRelation, wordKey } from './related-words'

export default function RelationPicker({ draft, onChange }: { draft: Note; onChange: (note: Note) => void }) {
  const [query, setQuery] = useState('')
  const notes = useLiveQuery(() => db.notes.toArray())
  const folders = useLiveQuery(() => db.folders.toArray())
  const links = semanticLinks(draft, notes ?? [])
  const excluded = new Set([draft.id, ...links.map(link => link.card.id)])
  const search = wordKey(query)
  const matches = notes?.filter(card => !excluded.has(card.id) &&
    (!search || wordKey((noteWord(card) || card.front) + ' ' + noteMeaning(card)).includes(search))) ?? []
  function describe(card: Note) {
    const folder = card.folderId && folders && folderPath(card.folderId, folders).map(row => row.name).join(' / ')
    return <div className="min-w-0 flex-1 break-words">
      <strong className="text-emerald-800">{noteWord(card) || card.front}</strong> {noteMeaning(card)}
      <p className="text-xs text-slate-500">{[notePartOfSpeech(card), folder].filter(Boolean).join(' · ')}</p>
    </div>
  }
  return <div className="space-y-3 text-sm">
    <p>Chọn thẻ để liên kết với <strong>{noteWord(draft) || draft.front}</strong>. Liên kết hiển thị ở cả hai thẻ.</p>
    {links.map(({ card, type, incoming }) => <div key={card.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-2">
      {describe(card)}
      <span className="font-medium">{relationLabels[type]}</span>
      {incoming ? <small>Chỉnh tại thẻ gốc</small> :
        <button type="button" className="p-2 text-red-700" onClick={() => onChange(setRelation(draft, card.id))}>Gỡ</button>}
    </div>)}
    <input type="search" value={query} placeholder="Tìm thẻ theo từ hoặc nghĩa…" aria-label="Tìm thẻ liên kết"
      onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }}
      className="w-full rounded-lg border px-3 py-2"/>
    <div className="max-h-64 divide-y overflow-y-auto">
      {matches.slice(0, 40).map(card => <div key={card.id} className="flex flex-wrap items-center gap-2 py-2">
        {describe(card)}
        <div className="flex gap-1">
          <button type="button" className="rounded-lg bg-emerald-50 p-2 text-emerald-800" onClick={() => onChange(setRelation(draft, card.id, 'synonym'))}>+ Đồng nghĩa</button>
          <button type="button" className="rounded-lg bg-orange-50 p-2 text-orange-800" onClick={() => onChange(setRelation(draft, card.id, 'antonym'))}>+ Trái nghĩa</button>
        </div>
      </div>)}
      {!notes ? 'Đang tải…' : !matches.length ? 'Không có thẻ phù hợp.' : matches.length > 40 && 'Đang hiện 40 thẻ đầu tiên. Nhập thêm để thu hẹp kết quả.'}
    </div>
  </div>
}
