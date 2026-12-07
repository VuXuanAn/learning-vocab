import { Popover } from '@base-ui/react/popover'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, Eye, EyeOff, ImagePlus, MapPin, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type ChangeEvent, type MouseEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { managedNotes } from '../lib/card-manager'
import type { Note } from '../lib/cards'
import { db } from '../lib/db'
import { saveNotesToFolder } from '../lib/folder-storage'
import type { VocabularyFolder } from '../lib/folders'
import LinkedCardDialog from '../lib/LinkedCardDialog'
import { noteWord } from '../lib/related-words'
import VocabularyEditDialog from '../lib/VocabularyEditDialog'
import VocabularyFolderSelect from '../lib/VocabularyFolderSelect'
import type { ImagePinTarget, VocabularyImagePin } from '../lib/vocabulary-image'
import {
  getVocabularyImage, listVocabularyImages, migrateVocabularyImages, renameVocabularyImage,
  setVocabularyImagePin, signVocabularyImage, type CloudVocabularyImage,
} from '../lib/vocabulary-image-cloud'

type PinEditorMode = 'new' | 'find'

type PinDraft = Pick<VocabularyImagePin, 'id' | 'x' | 'y'> & { target?: ImagePinTarget }

const imageTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif']
const galleryPath = '/vocab/images'
const galleryMonth = new Intl.DateTimeFormat('vi-VN', {
  month: 'long',
  year: 'numeric',
  timeZone: 'Asia/Saigon',
})

export default function VocabularyImagePage() {
  const { imageId } = useParams()
  return (
    <main className="workspace-page px-4 py-5 sm:px-6">
      <section key={imageId ?? 'gallery'} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl space-y-5 pb-5">
          {imageId ? <ImageDetail imageId={imageId} /> : <ImageGallery />}
        </div>
      </section>
    </main>
  )
}

function ImageGallery() {
  const { data: images, error, refresh } = useCloudImages(listVocabularyImages, '')
  const [uploading, setUploading] = useState(false)
  const months = new Map<string, CloudVocabularyImage[]>()
  for (const image of images ?? []) {
    const month = galleryMonth.format(image.createdAt)
    const group = months.get(month)
    if (group) group.push(image)
    else months.set(month, [image])
  }

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!imageTypes.includes(file.type) || file.size > 15 * 1024 * 1024) {
      toast.error('Chọn ảnh JPG, PNG, WebP, AVIF hoặc GIF tối đa 15 MB.')
      return
    }

    setUploading(true)
    const url = URL.createObjectURL(file)
    try {
      const preview = new Image()
      preview.src = url
      await preview.decode()
      const id = crypto.randomUUID()
      await db.vocabularyImages.add({ id, name: file.name, image: file, createdAt: Date.now(), pins: [] })
      refresh()
    } catch {
      toast.error('Không đọc hoặc lưu được ảnh. Hãy thử chọn ảnh khác.')
    } finally {
      URL.revokeObjectURL(url)
      setUploading(false)
    }
  }

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Học từ qua ảnh</h1>
        <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 focus-within:ring-2 focus-within:ring-emerald-500 focus-within:ring-offset-2">
          <ImagePlus size={18} />
          {uploading ? 'Đang lưu ảnh…' : 'Tải ảnh lên'}
          <input type="file" className="sr-only" accept={imageTypes.join(',')} disabled={uploading} onChange={upload} />
        </label>
      </header>
      {error && <CloudImageError message={error} onRetry={refresh} />}
      {images?.length ? (
        <div className="space-y-6">
          {Array.from(months, ([month, group]) => (
            <section key={month} aria-label={month} className="space-y-3">
              <h2 className="flex items-center gap-3 text-sm font-semibold text-slate-700 after:h-px after:flex-1 after:bg-slate-200">
                <span className="first-letter:uppercase">{month}</span>
              </h2>
              <ul className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
                {group.map(image => <li key={image.id} className="min-w-0"><GalleryCard record={image} /></li>)}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        !error && <p role="status" className="rounded-2xl border border-dashed border-emerald-300 bg-emerald-50 p-10 text-center text-sm text-emerald-900">
          {images ? 'Tải ảnh lên để đặt ghim lên những đồ vật bạn muốn học.' : 'Đang tải ảnh…'}
        </p>
      )}
    </>
  )
}

function GalleryCard({ record }: { record: CloudVocabularyImage }) {
  const imageRef = useImageSource(record.id)
  return (
    <Link to={`${galleryPath}/${encodeURIComponent(record.id)}`}
      className="block overflow-hidden rounded-xl border bg-white shadow-sm hover:border-emerald-500 focus-visible:ring-2 focus-visible:ring-emerald-500">
      <img ref={imageRef} alt="" loading="lazy" decoding="async" className="aspect-[4/3] w-full bg-slate-100 object-cover" />
      <div className="space-y-1 p-3">
        <p title={record.name} className="truncate text-sm font-semibold">{record.name}</p>
        <p className="text-xs text-slate-500">{record.pins.length} ghim</p>
      </div>
    </Link>
  )
}

function ImageDetail({ imageId }: { imageId: string }) {
  const { data: result, error, refresh } = useCloudImages(loadImageDetail, imageId)
  const [renaming, setRenaming] = useState(false)
  return (
    <>
      <Link to={galleryPath} className="inline-flex items-center gap-2 text-sm font-medium text-emerald-700 hover:underline">
        <ArrowLeft size={16} />Thư viện ảnh
      </Link>
      {error && <CloudImageError message={error} onRetry={refresh} />}
      {result?.image ? <>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 break-words text-3xl font-bold">{result.image.name}</h1>
          <Button type="button" variant="outline" size="sm" onClick={() => setRenaming(true)}><Pencil size={15} />Đổi tên ảnh</Button>
        </div>
        <ImageWorkspace record={result.image} onChange={refresh} />
        {renaming && <ImageRenameDialog record={result.image} onSaved={refresh} onClose={() => setRenaming(false)} />}
      </> : !error && <p role="status" className="text-sm text-slate-600">{result ? 'Không tìm thấy ảnh trong thư viện.' : 'Đang tải ảnh…'}</p>}
    </>
  )
}

function ImageRenameDialog({ record, onSaved, onClose }: { record: CloudVocabularyImage; onSaved: () => void; onClose: () => void }) {
  const [name, setName] = useState(record.name)
  const [busy, setBusy] = useState(false)
  const trimmedName = name.trim()

  async function save() {
    if (!trimmedName || busy) return
    setBusy(true)
    try {
      await renameVocabularyImage(record.id, trimmedName)
      onSaved()
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không lưu được tên ảnh.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
      <DialogContent showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>Đổi tên ảnh</DialogTitle>
        </DialogHeader>
        <form className="space-y-3" onSubmit={event => { event.preventDefault(); void save() }}>
          <label htmlFor="vocabulary-image-name" className="block text-sm font-medium">Tên ảnh</label>
          <Input id="vocabulary-image-name" value={name} onChange={event => setName(event.target.value)} required disabled={busy} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Hủy</Button>
            <Button type="submit" disabled={busy || !trimmedName || trimmedName === record.name}>{busy ? 'Đang lưu…' : 'Lưu tên'}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

async function loadImageDetail(imageId: string) {
  return { image: await getVocabularyImage(imageId) }
}

function useCloudImages<T>(load: (imageId: string) => Promise<T>, imageId: string) {
  const [state, setState] = useState<{ data?: T; error?: string }>({})
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let active = true
    async function refreshLibrary() {
      try {
        await migrateVocabularyImages(imageId || undefined)
        const data = await load(imageId)
        if (active) setState({ data })
      } catch (error) {
        if (active) setState(previous => ({
          ...previous, error: error instanceof Error ? error.message : 'Lỗi kết nối Supabase.',
        }))
      }
    }
    void refreshLibrary()
    return () => { active = false }
  }, [load, imageId, revision])

  return { ...state, refresh: () => setRevision(value => value + 1) }
}

function CloudImageError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
    <p>Không đồng bộ được ảnh với Supabase. {message}</p>
    <Button type="button" variant="outline" size="sm" onClick={onRetry}>Thử lại</Button>
  </div>
}

function useImageSource(imageId: string) {
  const imageRef = useRef<HTMLImageElement>(null)
  useEffect(() => {
    let active = true
    void signVocabularyImage(imageId).then(url => {
      if (active && imageRef.current) imageRef.current.src = url
    }).catch(() => {
      if (active) toast.error('Không tải được ảnh từ Supabase.')
    })
    return () => { active = false }
  }, [imageId])
  return imageRef
}

function ImageWorkspace({ record, onChange }: { record: CloudVocabularyImage; onChange: () => void }) {
  const imageRef = useImageSource(record.id)
  const [placing, setPlacing] = useState(false)
  const [draft, setDraft] = useState<PinDraft | null>(null)
  const [editor, setEditor] = useState<PinEditorMode | null>(null)
  const [selected, setSelected] = useState('')
  const [showWords, setShowWords] = useState(false)
  const [editingNote, setEditingNote] = useState<Note | null>(null)
  const [openNote, setOpenNote] = useState('')
  const notes = useLiveQuery(() => db.notes.toArray(), [], [])
  const folders = useLiveQuery(() => db.folders.orderBy('createdAt').toArray(), [], [])

  function place(event: MouseEvent<HTMLImageElement>) {
    if (!placing) { setSelected(''); return }
    const bounds = event.currentTarget.getBoundingClientRect()
    setSelected('')
    setDraft({ id: crypto.randomUUID(), x: (event.clientX - bounds.left) / bounds.width, y: (event.clientY - bounds.top) / bounds.height })
    setPlacing(false)
  }

  async function savePin(target: ImagePinTarget) {
    if (!draft) return
    const updated: VocabularyImagePin = { ...draft, target }
    await setVocabularyImagePin(record.id, updated.id, updated)
    onChange()
    setEditor(null)
    setSelected('')
    setDraft(null)
  }

  async function removePin(id: string) {
    try {
      await setVocabularyImagePin(record.id, id, null)
      onChange()
      setSelected('')
    } catch {
      toast.error('Không xóa được ghim.')
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant={placing ? 'default' : 'outline'} onClick={() => { if (draft) setDraft(null); else setPlacing(!placing) }}>
          <MapPin size={16} />{placing || draft ? 'Hủy đặt ghim' : 'Đặt ghim'}
        </Button>
        <Button type="button" variant={showWords ? 'default' : 'outline'} aria-pressed={showWords}
          disabled={!record.pins.some(pin => pin.target.kind === 'note')}
          onClick={() => { setSelected(''); setShowWords(value => !value) }}>
          {showWords ? <EyeOff size={16} /> : <Eye size={16} />}
          {showWords ? 'Ẩn tất cả từ' : 'Hiện tất cả từ'}
        </Button>
        {placing && <p role="status" className="text-sm text-slate-600">Bấm vào vị trí muốn gắn từ hoặc bộ thẻ.</p>}
      </div>
      <div>
        <div className="rounded-2xl border bg-white p-2">
          <div className="relative mx-auto w-fit max-w-full rounded-xl">
            <img ref={imageRef} alt={record.name} draggable={false} onClick={place} className={`block max-h-[68vh] max-w-full rounded-xl ${placing ? 'cursor-crosshair' : ''}`} />
            {record.pins.map(item => {
              const note = item.target.kind === 'note' ? notes.find(row => row.id === item.target.id) : undefined
              const folder = item.target.kind === 'folder' ? folders.find(row => row.id === item.target.id) : undefined
              const name = note ? noteWord(note) : folder?.name ?? 'Liên kết không còn khả dụng'
              return (
                <Popover.Root key={item.id} open={selected === item.id && !placing && !draft}
                  onOpenChange={open => setSelected(current => open ? item.id : current === item.id ? '' : current)}>
                  <Popover.Trigger
                    className={`absolute grid size-9 -translate-x-1/2 -translate-y-full place-items-end justify-items-center rounded-lg focus-visible:ring-2 focus-visible:ring-amber-400 ${selected === item.id ? 'z-10 text-emerald-950' : 'text-emerald-700'} ${placing ? 'pointer-events-none' : ''}`}
                    style={{ left: `${item.x * 100}%`, top: `${item.y * 100}%` }}
                    aria-label={`Ghim: ${name}`} disabled={!!draft || placing}>
                    <PinMarker />
                  </Popover.Trigger>
                  {showWords && note && name && !placing && !draft && <div
                    className="pointer-events-none absolute z-10 w-max max-w-[min(12rem,100%)] whitespace-pre-wrap break-words rounded-lg border border-emerald-200 bg-white px-2 py-1 text-xs font-medium text-slate-800 shadow"
                    style={{
                      left: `${item.x * 100}%`,
                      top: `calc(${item.y * 100}% - 2.5rem)`,
                      transform: `translate(-${item.x * 100}%, -100%)`,
                    }}>
                    {name}
                  </div>}
                  <Popover.Portal>
                    <Popover.Positioner side="top" sideOffset={6} collisionPadding={12} className="z-40">
                      <Popover.Popup aria-label={`Thông tin ghim: ${name}`} className="flex max-w-[min(20rem,calc(100vw-1.5rem))] items-center gap-1 rounded-xl border bg-white p-1.5 shadow-lg">
                        {note ? <button type="button" className="min-w-0 break-words px-2 text-left text-sm font-semibold hover:underline"
                          onClick={() => { setSelected(''); setOpenNote(note.id) }}>{name}</button>
                          : folder ? <Link className="min-w-0 break-words px-2 text-sm font-semibold hover:underline"
                            to={`/review?folder=${encodeURIComponent(folder.id)}`}>{name}</Link>
                            : <span className="min-w-0 break-words px-2 text-sm">{name}</span>}
                        <Button type="button" variant="ghost" size="icon-sm" className="shrink-0"
                          title={note ? 'Sửa từ vựng' : 'Sửa liên kết'} aria-label={note ? 'Sửa từ vựng' : 'Sửa liên kết'}
                          disabled={note?.readOnly || (!!note && folders.some(row => row.id === note.folderId && row.permission === 'viewer'))}
                          onClick={() => {
                            setSelected('')
                            if (note) setEditingNote(note)
                            else { setDraft(item); setEditor('find') }
                          }}><Pencil size={15} /></Button>
                        <Button type="button" variant="ghost" size="icon-sm" className="shrink-0 text-red-600"
                          title="Xóa ghim" aria-label="Xóa ghim" onClick={() => void removePin(item.id)}><Trash2 size={15} /></Button>
                      </Popover.Popup>
                    </Popover.Positioner>
                  </Popover.Portal>
                </Popover.Root>
              )
            })}
            {draft && !draft.target && <>
              <span className="pointer-events-none absolute -translate-x-1/2 -translate-y-full text-amber-600" style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%` }}><PinMarker /></span>
              {!editor && <div
                role="group" aria-label="Chọn nội dung cho ghim"
                className={`absolute z-20 grid w-48 max-w-full gap-1 rounded-xl border bg-white p-1.5 shadow-lg ${draft.y > 0.5 ? '-mt-9 -translate-y-full' : 'mt-2'}`}
                style={{ left: `clamp(0px, calc(${draft.x * 100}% - 6rem), calc(100% - min(12rem, 100%)))`, top: `${draft.y * 100}%` }}
                onKeyDown={event => { if (event.key === 'Escape') setDraft(null) }}>
                <Button type="button" variant="ghost" className="justify-start" onClick={() => setEditor('new')}><Plus size={16} />Tạo mới</Button>
                <Button type="button" variant="ghost" className="justify-start" onClick={() => setEditor('find')}><Search size={16} />Tìm thẻ có sẵn</Button>
              </div>}
            </>}
          </div>
        </div>
      </div>
      {draft && editor && <PinEditor mode={editor} draft={draft} notes={notes} folders={folders} onSave={savePin} onCancel={() => {
        setEditor(null)
        if (draft.target) setDraft(null)
      }} />}
      <VocabularyEditDialog note={editingNote} onClose={() => setEditingNote(null)} />
      {openNote && <LinkedCardDialog selectedNoteId={openNote} onClose={() => setOpenNote('')} />}
    </>
  )
}

function PinMarker() {
  return <MapPin aria-hidden="true" className="size-8 fill-current stroke-white drop-shadow-md" />
}

function PinEditor({ mode, draft, notes, folders, onSave, onCancel }: {
  mode: PinEditorMode
  draft: PinDraft
  notes: Note[]
  folders: VocabularyFolder[]
  onSave: (target: ImagePinTarget) => Promise<void>
  onCancel: () => void
}) {
  const [noteId, setNoteId] = useState(draft.target?.kind === 'note' ? draft.target.id : '')
  const [folderId, setFolderId] = useState('')
  const [searchFolderId, setSearchFolderId] = useState(draft.target?.kind === 'folder' ? draft.target.id : 'all')
  const [query, setQuery] = useState('')
  const [word, setWord] = useState('')
  const [meaning, setMeaning] = useState('')
  const [busy, setBusy] = useState(false)
  const [createdNoteId, setCreatedNoteId] = useState('')
  const writable = folders.filter(folder => folder.permission !== 'viewer')
  const matches = mode === 'find' ? managedNotes(notes, folders, searchFolderId || 'all', true, query) : []
  const valid = mode === 'find' ? matches.some(note => note.id === noteId)
    : !!(word.trim() && meaning.trim() && writable.some(folder => folder.id === folderId))

  async function save() {
    if (!valid || busy) return
    setBusy(true)
    try {
      if (mode === 'new') {
        const id = createdNoteId || crypto.randomUUID()
        if (!createdNoteId) {
          await saveNotesToFolder([{ id, kind: 'basic', front: word.trim(), back: meaning.trim(), extra: '', tags: '', folderId, createdAt: Date.now() }], folderId)
          setCreatedNoteId(id)
        }
        await onSave({ kind: 'note', id })
      } else {
        await onSave({ kind: 'note', id: noteId })
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không lưu được ghim.')
    } finally {
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) onCancel() }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" showCloseButton={!busy}>
      <DialogHeader className="pr-8">
        <DialogTitle>{mode === 'new' ? 'Tạo từ vựng mới' : 'Tìm thẻ có sẵn'}</DialogTitle>
        <DialogDescription>{mode === 'new' ? 'Tạo thẻ trong bộ thẻ bạn chọn và gắn vào vị trí trên ảnh.' : 'Chọn một thẻ từ vựng để gắn vào vị trí trên ảnh.'}</DialogDescription>
      </DialogHeader>
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); void save() }}>
        <fieldset disabled={busy || !!createdNoteId} className="min-w-0 space-y-3">
          {mode === 'find' ? <>
            <label htmlFor="image-pin-search-folder" className="block text-sm">Thư mục tìm kiếm</label>
            <VocabularyFolderSelect id="image-pin-search-folder" value={searchFolderId} onChange={setSearchFolderId}
              folders={folders} allowAll allowCreate={false} disabled={busy} />
            <Input type="search" aria-label="Tìm từ vựng" placeholder="Tìm từ hoặc nghĩa" value={query} onChange={event => setQuery(event.target.value)} />
            {matches.length ? <ul aria-label="Danh sách từ vựng" className="max-h-[min(16rem,35vh)] divide-y overflow-y-auto rounded-lg border">
              {matches.map(note => <li key={note.id}>
                <button type="button" aria-pressed={noteId === note.id} onClick={() => setNoteId(note.id)}
                  className="flex w-full items-baseline justify-between gap-3 px-3 py-2.5 text-left hover:bg-emerald-50 focus-visible:outline-emerald-600 aria-pressed:bg-emerald-100">
                  <span className="min-w-0 break-words font-medium">{noteWord(note)}</span>
                  <span className="max-w-[45%] break-words text-right text-xs text-slate-600">{folderLabel(note.folderId, folders)}</span>
                </button>
              </li>)}
            </ul> : <p role="status" className="rounded-lg border px-3 py-4 text-sm text-slate-500">Không tìm thấy thẻ.</p>}
          </> : <>
            <Input aria-label="Từ tiếng Anh" placeholder="Từ tiếng Anh" maxLength={200} value={word} onChange={event => setWord(event.target.value)} />
            <Input aria-label="Nghĩa tiếng Việt" placeholder="Nghĩa tiếng Việt" maxLength={500} value={meaning} onChange={event => setMeaning(event.target.value)} />
            <label htmlFor="image-pin-folder" className="block text-sm">Lưu từ vào bộ thẻ</label>
            <VocabularyFolderSelect id="image-pin-folder" value={folderId} onChange={setFolderId} folders={writable} disabled={busy || !!createdNoteId} />
          </>}
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={!valid || busy}>{busy ? 'Đang lưu…' : mode === 'new' ? 'Tạo từ và gắn ghim' : 'Gắn vào ghim'}</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>Hủy</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>
}

function folderLabel(id: string | undefined, folders: VocabularyFolder[]) {
  return folders.find(folder => folder.id === id)?.name ?? 'Không có bộ thẻ'
}
