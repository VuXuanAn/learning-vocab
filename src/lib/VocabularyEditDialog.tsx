import { useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { Note } from './cards'
import NoteEditor from './NoteEditor'

export default function VocabularyEditDialog({ note, onClose }: { note: Note | null; onClose: () => void }) {
  const [busy, setBusy] = useState(false)

  return (
    <Dialog open={!!note} onOpenChange={open => { if (!open && !busy) onClose() }}>
      <DialogContent showCloseButton={!busy} className="max-h-[90dvh] overflow-y-auto p-0 sm:max-w-3xl">
        <DialogHeader className="border-b px-6 py-5 pr-12">
          <DialogTitle>Chỉnh sửa từ vựng</DialogTitle>
          <DialogDescription>Lưu nội dung, giữ nguyên lịch ôn.</DialogDescription>
        </DialogHeader>
        {note && <NoteEditor key={note.id} note={note} onBusy={setBusy} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}
