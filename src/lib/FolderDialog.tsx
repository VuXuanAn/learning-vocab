import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { toast } from 'sonner'
import { db } from './db'
import { saveVocabularyFolder } from './folder-storage'
import { folderIds, folderRows, type VocabularyFolder } from './folders'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

export default function FolderDialog({ open, onOpenChange, folder, defaultParentId = '', onSaved }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  folder?: VocabularyFolder
  defaultParentId?: string
  onSaved: (id: string) => void
}) {
  const folders = useLiveQuery(() => db.folders.orderBy('createdAt').toArray())
  const [name, setName] = useState(folder?.name ?? '')
  const [parentId, setParentId] = useState(folder ? folder.parentId ?? '' : defaultParentId)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const excluded = folder ? folderIds(folder.id, folders) : new Set<string>()
  const destinations = folderRows(folders ?? [], new Set()).filter(({ folder: item }) =>
    !excluded.has(item.id) && (!item.permission || item.permission === 'owner'))

  async function save(event: FormEvent) {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) {
      setError('Hãy nhập tên thư mục.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const id = folder?.id ?? crypto.randomUUID()
      const nameKey = trimmed.toLocaleLowerCase('vi')
      await saveVocabularyFolder({ id, name: trimmed, nameKey, parentId, createdAt: folder?.createdAt ?? Date.now() }, !!folder)
      onSaved(id)
      onOpenChange(false)
      toast.success(folder ? 'Đã cập nhật thư mục.' : 'Đã tạo thư mục.')
    } catch (cause) {
      setError(cause instanceof Error ? (cause.name === 'ConstraintError' ? 'Tên thư mục đã tồn tại. Hãy chọn tên khác.' : cause.message)
        : 'Không thể lưu thư mục. Vui lòng thử lại.')
    } finally {
      setBusy(false)
    }
  }

  return <Dialog open={open} onOpenChange={next => { if (!busy) onOpenChange(next) }}>
    <DialogContent showCloseButton={!busy} className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{folder ? 'Chỉnh sửa thư mục' : 'Tạo thư mục mới'}</DialogTitle>
        <DialogDescription>{folder ? 'Cập nhật tên hoặc chọn thư mục cha.' : 'Sắp xếp từ vựng theo chủ đề hoặc mục tiêu học tập.'}</DialogDescription>
      </DialogHeader>
      <form onSubmit={save} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="dialog-folder-name">Tên thư mục</Label>
          <Input id="dialog-folder-name" autoFocus required maxLength={80} disabled={busy} value={name}
            onChange={event => { setName(event.target.value); setError('') }}/>
        </div>
        <div className="space-y-2">
          <Label htmlFor="dialog-folder-parent">Thư mục cha</Label>
          <Select value={parentId || 'root'} disabled={busy || !folders} onValueChange={value => {
            setParentId(!value || value === 'root' ? '' : value)
            setError('')
          }}>
            <SelectTrigger id="dialog-folder-parent" className="w-full">
              <SelectValue>{parentId ? folders?.find(item => item.id === parentId)?.name ?? 'Chọn thư mục cha' : 'Cấp gốc'}</SelectValue>
            </SelectTrigger>
            <SelectContent className="max-h-[min(20rem,var(--available-height))] overflow-y-auto">
              <SelectItem value="root">Cấp gốc</SelectItem>
              {destinations.map(({ folder: item, depth }) => <SelectItem key={item.id} value={item.id}
                style={{ paddingLeft: 12 + depth * 16 }}>{item.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Hủy</Button>
          <Button type="submit" disabled={busy || !folders}>{busy ? 'Đang lưu…' : folder ? 'Lưu thay đổi' : 'Tạo thư mục'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
