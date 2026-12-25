import SameGroupWords from './SameGroupWords'
﻿import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useLocation } from 'react-router-dom'
import type { Note } from './cards'
import { db } from './db'
import { noteMeaning } from './card-manager'
import { noteWord, relationLabels, semanticLinks } from './related-words'

export default function SemanticLinks({ note }: { note: Note }) {
  const location = useLocation()
  const links = useLiveQuery(async () => {
    const notes = await db.notes.toArray()
    return semanticLinks(notes.find(row => row.id === note.id) ?? note, notes)
  }, [note.id])

  return <>
    <SameGroupWords note={note}/>
    {(['synonym', 'antonym'] as const).map(type => {
      const matches = links?.filter(link => link.type === type)
      if (!matches?.length) return null
      return <div key={type} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-slate-100 pt-4 text-left text-base">
        <span className="font-medium text-slate-600">{relationLabels[type]}</span>
        {matches.map(({ card }) => {
          const params = new URLSearchParams(location.search)
          params.set('note', card.id)
          return <Link key={card.id} title={noteMeaning(card)}
            to={{ pathname: location.pathname === '/review' ? '/review' : '/cards', search: '?' + params }}
            className={'min-w-0 break-words font-semibold underline underline-offset-4 hover:decoration-2 ' +
              (type === 'synonym' ? 'text-emerald-700' : 'text-orange-700')}>
            {noteWord(card) || card.front}
          </Link>
        })}
      </div>
    })}
  </>
}
