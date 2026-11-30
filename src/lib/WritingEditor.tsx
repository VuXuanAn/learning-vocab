import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { EditorContent, getMarkRange, useEditor } from '@tiptap/react'
import type { Node } from '@tiptap/pm/model'
import { Popover } from '@base-ui/react/popover'
import StarterKit from '@tiptap/starter-kit'
import Highlight from '@tiptap/extension-highlight'
import DOMPurify from 'dompurify'
import { Bold, Eraser, Italic, Link2, LoaderCircle, MessageSquarePlus, Redo2, ScanText, Undo2, Unlink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import AssignReadingGrammarDialog from './AssignReadingGrammarDialog'
import GrammarCardDialog from './GrammarCardDialog'
import LinkedCardDialog from './LinkedCardDialog'
import { db } from './db'
import { detectWritingVocab, WritingComment, WritingGrammar, WritingVocab, writingVocabKey } from './writing-editor'

const originalColors = [
  { label: 'Vàng', value: '#fef08a' },
  { label: 'Xanh lá', value: '#bbf7d0' },
  { label: 'Xanh dương', value: '#bae6fd' },
  { label: 'Hồng', value: '#fbcfe8' },
]
const correctionColors = [
  { label: 'Cam', value: '#fed7aa' },
  { label: 'Tím', value: '#ddd6fe' },
  { label: 'Xanh ngọc', value: '#99f6e4' },
  { label: 'Đỏ nhạt', value: '#fecaca' },
]
const keepSelection = (event: MouseEvent) => event.preventDefault()
const sanitize = (html: string) => DOMPurify.sanitize(html, {
  ALLOW_DATA_ATTR: false, ADD_ATTR: ['data-color', 'data-writing-grammar', 'data-writing-comment-id', 'data-writing-comment'],
})

type CommentTarget = {
  doc: Node
  from: number
  to: number
  id?: string
  text?: string
  anchor: Element | { getBoundingClientRect: () => DOMRect }
}

export default function WritingEditor({ ownerId, initialHtml, onChange, disabled, kind }: {
  ownerId: string
  initialHtml: string
  onChange: (html: string) => void
  disabled?: boolean
  kind: 'answer' | 'correction'
}) {
  const correction = kind === 'correction'
  const title = correction ? 'Bài chữa' : 'Bài làm'
  const colors = correction ? correctionColors : originalColors
  const [initial] = useState(() => sanitize(initialHtml))
  const [detection, setDetection] = useState<number | null>(null)
  const [detecting, setDetecting] = useState(false)
  const [error, setError] = useState('')
  const [assignment, setAssignment] = useState<{ from: number; to: number; quote: string } | null>(null)
  const [noteId, setNoteId] = useState('')
  const [grammarId, setGrammarId] = useState('')
  const [comment, setComment] = useState<CommentTarget | null>(null)
  const [commentText, setCommentText] = useState('')
  const commentInput = useRef<HTMLTextAreaElement>(null)
  const request = useRef<AbortController | null>(null)
  const root = useRef<HTMLElement>(null)

  function openComment(target: CommentTarget) {
    setCommentText(target.text ?? '')
    setComment(target)
  }

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: false } }),
      Highlight.configure({ multicolor: true }),
      WritingGrammar,
      WritingComment,
      WritingVocab,
    ],
    content: initial,
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: {
        role: 'textbox', 'aria-label': title, 'aria-multiline': 'true', lang: 'en',
        class: 'writing-editor reading-content min-h-96 break-words px-4 py-5 outline-none sm:px-7 sm:py-6',
      },
      transformPastedHTML: html => DOMPurify.sanitize(html, { ALLOW_DATA_ATTR: false, ADD_ATTR: ['data-color'] }),
      handleDOMEvents: {
        click(view, event) {
          if (!(event.target instanceof Element) || !view.state.selection.empty) return false
          const grammar = event.target.closest<HTMLElement>('[data-writing-grammar]')?.dataset.writingGrammar
          const note = event.target.closest<HTMLElement>('[data-writing-note]')?.dataset.writingNote
          const commentElement = event.target.closest<HTMLElement>('[data-writing-comment-id]')
          const highlight = event.target.closest('mark')
          const anchor = commentElement ?? highlight
          const openLink = event.shiftKey || event.ctrlKey || event.metaKey
          if (anchor && !openLink && view.dom.contains(anchor)) {
            const { doc, schema } = view.state
            const $pos = doc.resolve(view.posAtDOM(anchor, 0))
            const id = commentElement?.dataset.writingCommentId
            const mark = id ? schema.marks.writingComment : schema.marks.highlight
            const range = getMarkRange($pos, mark, id ? { id } : undefined)
            if (range) {
              event.preventDefault()
              openComment({ ...range, doc, anchor, id, text: commentElement?.dataset.writingComment })
              return true
            }
          }
          if (!grammar && !note) return false
          event.preventDefault()
          if (note && !event.shiftKey) setNoteId(note)
          else if (grammar) setGrammarId(grammar)
          else setNoteId(note ?? '')
          return true
        },
      },
    },
    onUpdate: ({ editor }) => {
      if (!writingVocabKey.getState(editor.state)?.find().length) setDetection(null)
      setError('')
      onChange(editor.getHTML())
    },
  })

  useEffect(() => () => request.current?.abort(), [])

  async function detect() {
    if (!editor || request.current) return
    const controller = new AbortController()
    request.current = controller
    setDetecting(true)
    setError('')
    try {
      const source = editor.state.doc
      const result = await detectWritingVocab(source, await db.notes.toArray(), controller.signal)
      if (controller.signal.aborted || editor.isDestroyed) return
      if (editor.state.doc !== source) {
        setError('Bài viết vừa thay đổi. Bấm Detect vocab để dò lại.')
        return
      }
      editor.view.dispatch(editor.state.tr.setMeta(writingVocabKey, result.decorations))
      setDetection(result.count)
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Chưa dò được từ vựng.')
    } finally {
      request.current = null
      if (!controller.signal.aborted) setDetecting(false)
    }
  }

  const hasSelection = !!editor && !editor.state.selection.empty
  const text = editor?.getText().trim() ?? ''

  function commentOnSelection() {
    if (!editor || !hasSelection) return
    const { doc, selection, schema } = editor.state
    const existing = selection.$from.marks().find(mark => mark.type === schema.marks.writingComment)
    const range = existing && getMarkRange(selection.$from, existing.type, existing.attrs)
    const editExisting = !!range && range.from <= selection.from && range.to >= selection.to
    const { from, to } = editExisting ? range : selection
    const rect = editor.view.coordsAtPos(from)
    openComment({
      from, to, doc, id: editExisting ? existing?.attrs.id : undefined, text: editExisting ? existing?.attrs.text : undefined,
      anchor: { getBoundingClientRect: () => new DOMRect(rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top) },
    })
  }

  function applyComment(remove = false) {
    if (!editor || !comment) return
    const value = commentText.trim()
    if (!remove && !value) return
    if (editor.state.doc !== comment.doc) {
      setError('Đoạn văn đã thay đổi. Hãy chọn lại để ghi chú.')
    } else {
      const chain = editor.chain().setTextSelection({ from: comment.from, to: comment.to })
      if (remove) chain.unsetMark('writingComment').run()
      else chain.setMark('writingComment', { id: comment.id ?? crypto.randomUUID(), text: value }).run()
    }
    setComment(null)
  }

  return (
    <section ref={root} aria-label={title} inert={disabled} className="flex min-h-0 min-w-0 flex-col">
      <div className="flex min-h-0 flex-1 flex-col rounded-2xl border border-slate-200 bg-white shadow-sm @min-[640px]:overflow-hidden">
        <div className="sticky top-0 z-10 shrink-0 overflow-hidden rounded-t-2xl bg-white @min-[640px]:static">
          <header className={'flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-3 sm:px-4 ' + (correction ? 'bg-violet-50/80' : 'bg-emerald-50/80')}>
            <h3 className={'text-base font-semibold ' + (correction ? 'text-violet-950' : 'text-emerald-950')}>{title}</h3>
            <Button type="button" variant="outline" size="sm" onClick={() => void detect()} disabled={!text || detecting}>
              {detecting ? <LoaderCircle className="animate-spin" size={17} /> : <ScanText size={17} />}
              {detecting ? 'Đang dò…' : 'Detect vocab'}
            </Button>
          </header>

          <div role="group" aria-label="Công cụ soạn thảo" className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-slate-50 p-2.5 sm:px-4">
            <Button type="button" variant="ghost" size="icon" title="In đậm" aria-label="In đậm" aria-pressed={editor?.isActive('bold') ?? false} disabled={!editor} onMouseDown={keepSelection} onClick={() => editor?.chain().focus().toggleBold().run()}><Bold size={17} /></Button>
            <Button type="button" variant="ghost" size="icon" title="In nghiêng" aria-label="In nghiêng" aria-pressed={editor?.isActive('italic') ?? false} disabled={!editor} onMouseDown={keepSelection} onClick={() => editor?.chain().focus().toggleItalic().run()}><Italic size={17} /></Button>
            <div role="group" aria-label="Tô nền đoạn đã chọn" className="flex items-center gap-1 border-l border-slate-200 pl-2">
              {colors.map(color => <Button key={color.value} type="button" size="icon" variant="ghost" aria-label={'Tô nền ' + color.label.toLocaleLowerCase('vi')} title={'Tô nền ' + color.label.toLocaleLowerCase('vi')} aria-pressed={editor?.isActive('highlight', { color: color.value }) ?? false} disabled={!hasSelection} onMouseDown={keepSelection} onClick={() => editor?.chain().focus().setHighlight({ color: color.value }).run()}><span aria-hidden="true" className="size-5 rounded-full border border-black/15" style={{ backgroundColor: color.value }} /></Button>)}
              <Button type="button" variant="ghost" size="icon" aria-label="Bỏ màu tô" title="Bỏ màu tô" disabled={!hasSelection} onMouseDown={keepSelection} onClick={() => editor?.chain().focus().unsetHighlight().run()}><Eraser size={17} /></Button>
            </div>
            <Button type="button" variant="outline" size="sm" disabled={!hasSelection} onMouseDown={keepSelection} onClick={() => {
              if (!editor) return
              const { from, to } = editor.state.selection
              setAssignment({ from, to, quote: editor.state.doc.textBetween(from, to, '\n') })
            }}><Link2 size={16} />Gán ngữ pháp</Button>
            <Button type="button" variant="ghost" size="icon" aria-label="Bỏ gán ngữ pháp" title="Bỏ gán ngữ pháp" disabled={!hasSelection} onMouseDown={keepSelection} onClick={() => editor?.chain().focus().unsetMark('writingGrammar').run()}><Unlink size={16} /></Button>
            <Button type="button" variant="ghost" size="icon" aria-label="Ghi chú đoạn đã chọn" title="Ghi chú đoạn đã chọn" disabled={!hasSelection} onMouseDown={keepSelection} onClick={commentOnSelection}><MessageSquarePlus size={17} /></Button>
            <div className="ml-auto flex items-center">
              <Button type="button" variant="ghost" size="icon" aria-label="Hoàn tác" title="Hoàn tác" disabled={!editor?.can().undo()} onMouseDown={keepSelection} onClick={() => editor?.chain().focus().undo().run()}><Undo2 size={17} /></Button>
              <Button type="button" variant="ghost" size="icon" aria-label="Làm lại" title="Làm lại" disabled={!editor?.can().redo()} onMouseDown={keepSelection} onClick={() => editor?.chain().focus().redo().run()}><Redo2 size={17} /></Button>
            </div>
          </div>

        </div>
        <div className="relative min-h-0 flex-1 @min-[640px]:overflow-y-auto @min-[640px]:overscroll-contain">
          {editor?.isEmpty && <p className="pointer-events-none absolute left-4 top-5 text-sm text-slate-400 sm:left-7 sm:top-6">{correction ? 'Viết hoặc dán bài chữa…' : 'Viết hoặc dán bài làm…'}</p>}
          <EditorContent editor={editor} />
        </div>
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 text-xs text-slate-500 sm:px-6">
          <span>{text ? text.split(/\s+/).length : 0} từ</span>
          {detection !== null && <span role="status">{detection ? `Đã dò ${detection} vị trí từ vựng` : 'Không tìm thấy từ vựng trùng khớp'}</span>}
        </footer>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
      {comment && !disabled && <Popover.Root open onOpenChange={open => { if (!open) setComment(null) }}>
        <Popover.Portal>
          <Popover.Positioner anchor={comment.anchor} align="start" side="bottom" sideOffset={8} collisionPadding={12} className="z-[90]">
            <Popover.Popup initialFocus={commentInput} finalFocus={false} className="max-h-[calc(100dvh-24px)] w-[30rem] max-w-[calc(100vw-24px)] space-y-3 overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 shadow-xl outline-none sm:p-5">
              <Popover.Title className="text-base font-semibold">Ghi chú lỗi</Popover.Title>
              <Popover.Description className="line-clamp-3 break-words text-sm text-slate-500">{comment.doc.textBetween(comment.from, comment.to, ' ')}</Popover.Description>
              <form className="space-y-3" onSubmit={event => { event.preventDefault(); applyComment() }}>
                <textarea ref={commentInput} value={commentText} onChange={event => setCommentText(event.target.value)} aria-label="Nội dung ghi chú" placeholder="Ví dụ: Dùng giới từ to thay cho for…" rows={5} maxLength={1000} required className="block w-full resize-y rounded-lg border border-slate-200 px-3 py-2.5 text-base leading-6" />
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  {comment.id && <Button type="button" variant="ghost" size="sm" className="mr-auto text-red-700" onClick={() => applyComment(true)}>Xóa ghi chú</Button>}
                  <Popover.Close render={<Button type="button" variant="outline" size="sm" />}>Hủy</Popover.Close>
                  <Button type="submit" size="sm" disabled={!commentText.trim()}>Lưu ghi chú</Button>
                </div>
              </form>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>}
      {assignment && <AssignReadingGrammarDialog ownerId={ownerId} onClose={() => setAssignment(null)} source={{
        quote: assignment.quote,
        onAssign: id => {
          if (!editor?.chain().setTextSelection({ from: assignment.from, to: assignment.to }).setMark('writingGrammar', { id }).run()) {
            throw new Error('Chưa gán được ngữ pháp cho đoạn đã chọn.')
          }
        },
      }} />}
      {noteId && <LinkedCardDialog portalContainer={root} selectedNoteId={noteId} onClose={() => setNoteId('')} />}
      {grammarId && <GrammarCardDialog portalContainer={root} id={grammarId} ownerId={ownerId} onClose={() => setGrammarId('')} />}
    </section>
  )
}
