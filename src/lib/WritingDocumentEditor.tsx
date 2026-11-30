import { useEffect, useState, type FormEvent } from 'react'
import { Save } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import WritingEditor from './WritingEditor'
import { loadWritingArticle, saveWritingArticle, type WritingArticle, type WritingContent, type WritingDocument } from './writing-storage'

type Draft = WritingContent & { basedOn: string }
const contentOf = (row: WritingContent): WritingContent => ({
  title: row.title, answer_html: row.answer_html, correction_html: row.correction_html,
})

export default function WritingDocumentEditor({ ownerId, id, onSaved }: {
  ownerId: string
  id: string
  onSaved: (article: WritingArticle) => void
}) {
  const [document, setDocument] = useState<WritingDocument>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    void loadWritingArticle(ownerId, id).then(row => {
      if (active) setDocument(row)
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : 'Không tải được bài Writing.')
    })
    return () => { active = false }
  }, [id, ownerId, attempt])

  if (document) return <DocumentForm ownerId={ownerId} initial={document} onSaved={onSaved} />
  if (error) return <div className="panel space-y-3 p-6"><p role="alert" className="text-sm text-red-700">{error}</p><Button type="button" variant="outline" onClick={() => { setError(''); setAttempt(value => value + 1) }}>Thử lại</Button></div>
  return <p role="status" className="panel p-8 text-center text-sm text-slate-500">Đang tải bài Writing…</p>
}

function DocumentForm({ ownerId, initial, onSaved }: {
  ownerId: string
  initial: WritingDocument
  onSaved: (article: WritingArticle) => void
}) {
  const key = 'writing-unsaved-v1:' + ownerId + ':' + initial.id
  const [saved, setSaved] = useState(initial)
  const [draft, setDraft] = useState<Draft>(() => {
    try {
      const raw = localStorage.getItem(key)
      const cached = raw ? JSON.parse(raw) : null
      if (cached && ['title', 'answer_html', 'correction_html', 'basedOn'].every(field => typeof cached[field] === 'string')) return cached
    } catch { /* Use the server copy if storage is unavailable. */ }
    return { ...contentOf(initial), basedOn: initial.updated_at }
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [localError, setLocalError] = useState(false)
  const dirty = draft.title !== saved.title || draft.answer_html !== saved.answer_html || draft.correction_html !== saved.correction_html
  const staleDraft = dirty && draft.basedOn !== saved.updated_at

  function change(field: keyof WritingContent, value: string) {
    setDraft(previous => ({ ...previous, [field]: value }))
    setError('')
  }

  useEffect(() => {
    let offlineCopyFailed = false
    try {
      if (dirty) localStorage.setItem(key, JSON.stringify(draft))
      else localStorage.removeItem(key)
    } catch { offlineCopyFailed = dirty }
    setLocalError(offlineCopyFailed)
  }, [dirty, draft, key])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || !draft.title.trim() || !dirty || staleDraft) return
    setSaving(true)
    setError('')
    try {
      const next = await saveWritingArticle(ownerId, saved, { ...contentOf(draft), title: draft.title.trim() })
      setSaved(next)
      setDraft({ ...contentOf(next), basedOn: next.updated_at })
      onSaved(next)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa lưu được bài Writing.')
    } finally { setSaving(false) }
  }

  return (
    <>
      <form onSubmit={save} className="mb-4 shrink-0 space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-56 flex-1 space-y-1.5">
            <label htmlFor="writing-title" className="text-sm font-medium">Tên bài</label>
            <Input id="writing-title" required maxLength={120} value={draft.title} disabled={saving} onChange={event => change('title', event.target.value)} />
          </div>
          <Button type="submit" disabled={saving || !dirty || !draft.title.trim() || staleDraft}>
            <Save size={16} />{saving ? 'Đang lưu…' : 'Lưu bài'}
          </Button>
        </div>
        <p role="status" className="text-xs text-slate-500">{dirty ? 'Có thay đổi chưa lưu lên Supabase.' : 'Đã lưu trên Supabase.'}</p>
        {staleDraft && <div className="flex flex-wrap items-center gap-2 text-sm text-amber-800">
          <p role="alert">Supabase có phiên bản mới hơn bản nháp trên máy này.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => setDraft(current => ({ ...current, basedOn: saved.updated_at }))}>Dùng bản nháp này để sửa tiếp</Button>
        </div>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {localError && <p role="alert" className="text-sm text-amber-800">Trình duyệt chưa giữ được bản nháp. Bấm Lưu bài trước khi rời trang.</p>}
      </form>
      <div className="grid min-h-0 min-w-0 flex-1 content-start gap-4 overflow-y-auto overscroll-contain @min-[640px]:grid-cols-2 @min-[640px]:grid-rows-[minmax(0,1fr)] @min-[640px]:overflow-hidden">
        <WritingEditor kind="answer" ownerId={ownerId} initialHtml={draft.answer_html} onChange={html => change('answer_html', html)} disabled={saving} />
        <WritingEditor kind="correction" ownerId={ownerId} initialHtml={draft.correction_html} onChange={html => change('correction_html', html)} disabled={saving} />
      </div>
    </>
  )
}
