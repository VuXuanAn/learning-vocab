import RelationPicker from './RelationPicker'
import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db'
import { folderPath, folderRows } from './folders'
import { Save, LoaderCircle } from 'lucide-react'
import { toast } from 'sonner'
import type { Note } from './cards'
import { aiTemplate } from './ai-batch'
import { saveNoteEdits } from './note-edit'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
export default function NoteEditor({ note, onClose, onBusy }: { note: Note; onClose: (saved: boolean) => void; onBusy?: (busy: boolean) => void }) {
  const [relations, setRelations] = useState(false)
  const [draft, setDraft] = useState<Note>(() => ({ ...note, values: { ...note.values } }))
  const [folderId, setFolderId] = useState(note.folderId ?? '')
  const folders = useLiveQuery(() => db.folders.toArray())
  const destinations = folderRows(folders ?? [], new Set()).filter(({ folder }) => folder.permission !== 'viewer' || folder.id === note.folderId)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fields = note.kind === 'ai' ? aiTemplate.fields : note.template?.fields
  async function save(event: FormEvent) {
    event.preventDefault(); if (busy) return
    setBusy(true); onBusy?.(true); setError('')
    try { await saveNoteEdits(note, draft, folderId || undefined); toast.success('Đã cập nhật từ vựng.'); onClose(true) }
    catch (error) { setError(error instanceof Error ? error.message : 'Không thể lưu thay đổi.') }
    finally { setBusy(false); onBusy?.(false) }
  }
  return <form onInvalid={() => setRelations(false)} onSubmit={event => void save(event)} className="space-y-5 p-6" aria-label="Chỉnh sửa từ vựng">
    <div className="flex gap-2">
      <Button type="button" aria-pressed={!relations} variant={relations ? 'outline' : 'default'} onClick={() => setRelations(false)}>Nội dung</Button>
      <Button type="button" aria-pressed={relations} variant={relations ? 'default' : 'outline'} onClick={() => setRelations(true)}>Đồng nghĩa / Trái nghĩa</Button>
    </div>
    {relations && <fieldset disabled={busy}><RelationPicker draft={draft} onChange={setDraft}/></fieldset>}
    <fieldset disabled={busy} className={relations ? 'hidden' : 'grid gap-4 sm:grid-cols-2'}>
    <div className="space-y-2 sm:col-span-2">
      <Label htmlFor="edit-note-folder">Thư mục lưu thẻ</Label>
      <select id="edit-note-folder" value={folderId} disabled={!folders || note.readOnly}
        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-emerald-600"
        onChange={event => setFolderId(event.target.value)}>
        {!destinations.some(({ folder }) => folder.id === folderId) && <option value={folderId} disabled>
          {!folders ? 'Đang tải thư mục…' : folderId ? 'Thư mục không còn tồn tại' : 'Chưa có thư mục'}
        </option>}
        {destinations.map(({ folder }) => <option key={folder.id} value={folder.id}>
          {folderPath(folder.id, folders ?? []).map(row => row.name).join(' / ')}
        </option>)}
      </select>
    </div>
    {fields ? fields.map((field, index) => <div key={field.id} className="space-y-2"><Label htmlFor={'edit-' + field.id}>{field.name}{field.required ? ' *' : ''}</Label><textarea id={'edit-' + field.id} autoFocus={index === 0} required={field.required} rows={3} value={draft.values?.[field.name] ?? ''} onChange={event => setDraft(previous => ({ ...previous, values: { ...previous.values, [field.name]: event.target.value } }))}/></div>) : ['front', 'back'].map((field, index) => <div key={field} className="space-y-2"><Label htmlFor={'edit-' + field}>{index === 0 ? 'Mặt trước *' : 'Mặt sau'}</Label><textarea id={'edit-' + field} autoFocus={index === 0} required={index === 0 || note.kind !== 'cloze'} rows={4} value={draft[field as 'front' | 'back']} onChange={event => setDraft(previous => ({ ...previous, [field]: event.target.value }))}/></div>)}<div className="space-y-2"><Label htmlFor="edit-extra">Ghi chú</Label><textarea id="edit-extra" rows={2} value={draft.extra} onChange={event => setDraft(previous => ({ ...previous, extra: event.target.value }))}/></div><div className="space-y-2"><Label htmlFor="edit-tags">Nhãn</Label><textarea id="edit-tags" rows={2} value={draft.tags} onChange={event => setDraft(previous => ({ ...previous, tags: event.target.value }))}/></div></fieldset>{error && <p role="alert" className="text-sm text-red-600">{error}</p>}<div className="flex justify-end gap-3 border-t pt-4"><Button type="button" variant="outline" disabled={busy} onClick={() => onClose(false)}>Hủy</Button><Button type="submit" disabled={busy}>{busy ? <LoaderCircle size={16} className="animate-spin"/> : <Save size={16}/>}Lưu thay đổi</Button></div></form>
}
