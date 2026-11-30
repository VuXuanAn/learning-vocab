import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ChevronDown, ChevronRight, FilePenLine, FileText, Folder, FolderPlus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useAuth } from '../lib/AuthProvider'
import WritingDocumentEditor from '../lib/WritingDocumentEditor'
import { createWritingArticle, createWritingFolder, loadWritingLibrary, type WritingArticle, type WritingFolder } from '../lib/writing-storage'

type EditorDialog = { kind: 'folder' } | { kind: 'article'; folderId: string }

export default function WritingPage() {
  const { session } = useAuth()
  const ownerId = session?.user.id ?? ''
  const [folders, setFolders] = useState<WritingFolder[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const { articleId } = useParams()
  const navigate = useNavigate()
  const [collapsed, setCollapsed] = useState(() => new Set<string>())
  const [search, setSearch] = useState('')
  const [dialog, setDialog] = useState<EditorDialog | null>(null)
  const [name, setName] = useState('')
  const [saveError, setSaveError] = useState('')
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    let active = true
    void loadWritingLibrary(ownerId).then(rows => {
      if (active) setFolders(rows)
    }).catch(error => {
      if (active) setLoadError(error instanceof Error ? error.message : 'Chưa tải được kho Writing.')
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [ownerId, attempt])

  const folder = folders.find(item => item.articles.some(row => row.id === articleId))
  const article = folder?.articles.find(item => item.id === articleId)
  const query = search.trim().toLocaleLowerCase('vi')
  const rows = folders.map(item => ({
    folder: item,
    articles: !query || item.name.toLocaleLowerCase('vi').includes(query)
      ? item.articles
      : item.articles.filter(row => row.title.toLocaleLowerCase('vi').includes(query)),
  })).filter(({ folder, articles }) => !query || folder.name.toLocaleLowerCase('vi').includes(query) || articles.length)
  const total = folders.reduce((count, item) => count + item.articles.length, 0)

  function openDialog(next: EditorDialog) {
    setName('')
    setSaveError('')
    setDialog(next)
  }

  function toggleFolder(id: string) {
    setCollapsed(previous => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function create(event: FormEvent) {
    event.preventDefault()
    const value = name.trim()
    if (!dialog || !value || creating) return
    setCreating(true)
    setSaveError('')
    try {
      if (dialog.kind === 'folder') {
        const row = await createWritingFolder(ownerId, value)
        setFolders(previous => [...previous, row])
        setSearch('')
      } else {
        const target = dialog.folderId
        const row = await createWritingArticle(ownerId, target, value)
        setFolders(previous => previous.map(item => item.id === target
          ? { ...item, articles: [...item.articles, row] }
          : item))
        setCollapsed(previous => {
          const next = new Set(previous)
          next.delete(target)
          return next
        })
        setSearch('')
        navigate('/writing/' + encodeURIComponent(row.id))
      }
      setDialog(null)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Chưa lưu được lên Supabase.')
    } finally { setCreating(false) }
  }

  function updateArticle(row: WritingArticle) {
    const metadata = { id: row.id, folder_id: row.folder_id, title: row.title, updated_at: row.updated_at }
    setFolders(previous => previous.map(item => item.id === row.folder_id
      ? { ...item, articles: item.articles.map(article => article.id === row.id ? metadata : article) }
      : item))
  }

  return (
    <main key={articleId ?? 'list'} className="flex min-h-0 flex-1 flex-col overflow-hidden px-4 pb-4 pt-5 sm:px-6 sm:pt-7">
      <div className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 flex-col">
        <header className="mb-5 flex shrink-0 flex-wrap items-center gap-3">
          <span className="rounded-xl bg-emerald-100 p-2.5 text-emerald-800"><FilePenLine size={23} /></span>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Writing</h1>
          {!articleId && <Button type="button" variant="outline" className="ml-auto" disabled={loading || !!loadError} onClick={() => openDialog({ kind: 'folder' })}><FolderPlus size={16} />Thêm thư mục</Button>}
        </header>
        {loading ? <p role="status" className="panel p-8 text-center text-sm text-slate-500">Đang tải thư viện Writing…</p> :
          loadError ? <div className="panel space-y-3 p-6">
            <p role="alert" className="text-sm text-red-700">{loadError}</p>
            <Button type="button" variant="outline" onClick={() => { setLoading(true); setLoadError(''); setAttempt(value => value + 1) }}>Thử lại</Button>
          </div> : !articleId ? (
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain">
            <Input aria-label="Tìm bài Writing" placeholder="Tìm tên bài hoặc thư mục…" value={search} onChange={event => setSearch(event.target.value)} />
            <section aria-label="Danh sách bài Writing" className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex justify-between gap-3 border-b bg-slate-50 px-5 py-4 text-sm font-semibold"><span>Thư mục / Bài viết</span><span>{total} bài</span></div>
              {rows.map(({ folder: item, articles }) => {
                const open = !!query || !collapsed.has(item.id)
                return (
                  <div key={item.id} className="border-b border-slate-100 last:border-b-0">
                    <div className="flex items-center gap-2 bg-slate-50/60 px-4 py-2">
                      <button type="button" aria-expanded={open} aria-controls={open ? 'writing-folder-' + item.id : undefined} disabled={!!query} className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left text-sm font-medium text-slate-700" onClick={() => toggleFolder(item.id)}>
                        {open ? <ChevronDown size={15} className="shrink-0" /> : <ChevronRight size={15} className="shrink-0" />}
                        <Folder size={17} className="shrink-0 text-emerald-700" /><span className="min-w-0 break-words">{item.name}</span>
                      </button>
                      <span className="text-xs tabular-nums text-slate-500">{item.articles.length}</span>
                      <Button type="button" variant="ghost" size="icon" aria-label={'Thêm bài vào ' + item.name} title="Thêm bài" onClick={() => openDialog({ kind: 'article', folderId: item.id })}><Plus size={16} /></Button>
                    </div>
                    {open && <div id={'writing-folder-' + item.id}>
                      {articles.map(row => <Link key={row.id} to={'/writing/' + encodeURIComponent(row.id)} className="flex items-center gap-3 border-t border-slate-100 py-4 pl-14 pr-5 text-sm hover:bg-slate-50">
                        <FileText size={16} className="shrink-0 text-slate-400" />
                        <span className="min-w-0 break-words font-medium text-slate-700">{row.title}</span>
                      </Link>)}
                      {!articles.length && <p className="border-t border-slate-100 py-4 pl-14 text-sm text-slate-500">Chưa có bài viết.</p>}
                    </div>}
                  </div>
                )
              })}
              {!rows.length && <p className="p-8 text-center text-sm text-slate-500">{query ? 'Không tìm thấy bài hoặc thư mục.' : 'Tạo thư mục để thêm bài viết đầu tiên.'}</p>}
            </section>
          </div>
        ) : (
          <section className="@container flex min-h-0 min-w-0 flex-1 flex-col">
            <nav aria-label="Đường dẫn Writing" className="mb-4 flex shrink-0 flex-wrap items-center gap-2 text-sm text-slate-500">
              <Link to="/writing" className="hover:text-emerald-700 hover:underline">Danh sách Writing</Link>
              {folder && <><span aria-hidden="true">/</span><span>{folder.name}</span></>}
              {article && <><span aria-hidden="true">/</span><span aria-current="page" className="text-slate-800">{article.title}</span></>}
            </nav>
            <WritingDocumentEditor key={articleId} ownerId={ownerId} id={articleId} onSaved={updateArticle} />
          </section>
        )}
      </div>

      <Dialog open={!!dialog} onOpenChange={open => { if (!open && !creating) setDialog(null) }}>
        <DialogContent showCloseButton={!creating}>
          <DialogHeader>
            <DialogTitle>{dialog?.kind === 'folder' ? 'Thêm thư mục Writing' : 'Thêm bài Writing'}</DialogTitle>
            <DialogDescription>{dialog?.kind === 'folder' ? 'Đặt tên cho nhóm bài viết.' : 'Bài mới có hai phần riêng để soạn bài làm và nhập bài chữa.'}</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={event => void create(event)}>
            <div className="space-y-2">
              <label htmlFor="writing-item-name" className="text-sm font-medium">{dialog?.kind === 'folder' ? 'Tên thư mục' : 'Tên bài'}</label>
              <Input id="writing-item-name" autoFocus required maxLength={120} disabled={creating} value={name} onChange={event => setName(event.target.value)} />
            </div>
            {saveError && <p role="alert" className="text-sm text-red-700">{saveError}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={creating} onClick={() => setDialog(null)}>Hủy</Button>
              <Button type="submit" disabled={creating || !name.trim()}>{creating ? 'Đang lưu…' : dialog?.kind === 'folder' ? 'Tạo thư mục' : 'Tạo bài'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </main>
  )
}
