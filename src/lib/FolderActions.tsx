import { useNavigate } from 'react-router-dom'
import { useAddVocabulary } from './AddVocabularyDialog'
import { useState } from 'react'
import { FolderOutput, FolderPlus, Pencil, Settings2, Trash2, List } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, DropdownMenuCheckboxItem } from '@/components/ui/dropdown-menu'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import FolderDialog from './FolderDialog'
import { deleteFolder, mergeFolderIntoParent, setFolderReverseCards } from './folder-storage'
import type { VocabularyFolder } from './folders'

export default function FolderActions({ folder, onCreated }: { folder?: VocabularyFolder; onCreated?: () => void }) {
  const addVocabulary = useAddVocabulary()
  const navigate = useNavigate()
  const [dialog, setDialog] = useState<'create' | 'rename' | 'delete' | 'merge' | null>(null)
  const [busy, setBusy] = useState(false)
  const owner = !folder?.permission || folder.permission === 'owner'
  const writable = folder?.permission !== 'viewer'
  async function reverse(checked: boolean) {
    if (!folder || busy) return
    setBusy(true)
    try { await setFolderReverseCards(folder.id, checked); toast.success(checked ? 'Đã bật đảo mặt cho bộ thẻ.' : 'Đã về chiều học ban đầu.') }
    catch { toast.error('Không thể lưu chiều học.') }
    finally { setBusy(false) }
  }
  async function remove() {
    if (!folder || busy) return
    setBusy(true)
    try {
      await deleteFolder(folder.id)
      setDialog(null)
      toast.success('Đã xóa thư mục. Thư mục con được giữ lại.')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể xóa thư mục.') }
    finally { setBusy(false) }
  }
  async function merge() {
    if (!folder || busy) return
    setBusy(true)
    try {
      const parentName = await mergeFolderIntoParent(folder.id)
      setDialog(null)
      toast.success('Đã chuyển thẻ về “' + parentName + '”.')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể gộp thư mục.') }
    finally { setBusy(false) }
  }
  return <>
    <DropdownMenu><DropdownMenuTrigger disabled={busy} aria-label={folder ? `Thao tác với ${folder.name}` : 'Thao tác bộ thẻ'} render={<Button type="button" size="icon" variant="ghost" className="h-8 w-8 rounded-lg" />}><Settings2 size={16} /></DropdownMenuTrigger><DropdownMenuContent align="end" className="w-52"><DropdownMenuItem onClick={() => navigate('/cards?folder=' + encodeURIComponent(folder?.id ?? 'all'))}><List size={16}/>Quản lý thẻ</DropdownMenuItem><DropdownMenuSeparator/><DropdownMenuItem disabled={!owner} onClick={() => setDialog('create')}><FolderPlus size={16} />{folder ? 'Tạo thư mục con' : 'Tạo thư mục gốc'}</DropdownMenuItem>{folder && <><DropdownMenuItem disabled={!writable} onClick={() => addVocabulary(folder.id)}><FolderPlus size={16} />Thêm từ vựng</DropdownMenuItem><DropdownMenuItem disabled={!owner} onClick={() => setDialog('rename')}><Pencil size={16} />Chỉnh sửa thư mục</DropdownMenuItem><DropdownMenuSeparator /><DropdownMenuCheckboxItem disabled={!owner} checked={!!folder.reverseCards} onCheckedChange={checked => void reverse(checked)}>Đảo mặt trước/sau</DropdownMenuCheckboxItem><DropdownMenuSeparator />{folder.parentId && <DropdownMenuItem disabled={!owner} onClick={() => setDialog('merge')}><FolderOutput size={16}/>Gộp vào thư mục cha</DropdownMenuItem>}<DropdownMenuItem disabled={!owner} variant="destructive" onClick={() => setDialog('delete')}><Trash2 size={16} />Xóa thư mục</DropdownMenuItem></>}</DropdownMenuContent></DropdownMenu>
    {dialog === 'merge' && <Dialog open onOpenChange={open => { if (!open && !busy) setDialog(null) }}>
      <DialogContent showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>Gộp vào thư mục cha?</DialogTitle>
          <DialogDescription>
            Chuyển tất cả thẻ và thư mục con bên trong “{folder?.name}” lên thư mục cha, rồi bỏ thư mục này. Lịch ôn và lịch sử của thẻ được giữ lại.
          </DialogDescription>
        </DialogHeader>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={() => setDialog(null)}>Hủy</Button>
          <Button type="button" disabled={busy} onClick={() => void merge()}>{busy ? 'Đang gộp…' : 'Gộp thư mục'}</Button>
        </div>
      </DialogContent>
    </Dialog>}
    {dialog === 'delete' && <Dialog open onOpenChange={open => { if (!open && !busy) setDialog(null) }}>
      <DialogContent showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>Xóa thư mục?</DialogTitle>
          <DialogDescription>
            Xóa “{folder?.name}” cùng toàn bộ thẻ, lịch ôn và lịch sử ôn của các thẻ trong thư mục này. Các thư mục con và thẻ của chúng được giữ lại.
          </DialogDescription>
        </DialogHeader>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={() => setDialog(null)}>Hủy</Button>
          <Button type="button" variant="destructive" disabled={busy} onClick={() => void remove()}>
            {busy ? 'Đang xóa…' : 'Xóa thư mục'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>}
    {(dialog === 'create' || dialog === 'rename') && <FolderDialog key={`${dialog}-${folder?.id ?? 'root'}`} open onOpenChange={open => { if (!open) setDialog(null) }} folder={dialog === 'create' ? undefined : folder} defaultParentId={folder?.id} onSaved={() => { if (dialog === 'create') onCreated?.() }} />}
  </>
}
