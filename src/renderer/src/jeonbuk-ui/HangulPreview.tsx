import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription
} from '@/components/ui/dialog'
import { school, messageOf } from './use-school-folders'
import type { SchoolDesk } from '#shared/jeonbuk-folders'

export function HangulPreview({
  id,
  folders,
  name,
  close
}: {
  id: string
  folders: string[]
  name: string
  close: () => void
}) {
  const [index, setIndex] = useState(0)
  const [page, setPage] = useState<SchoolDesk['picture']>()
  const [warning, setWarning] = useState('')
  useEffect(() => {
    let live = true
    void school({ action: 'hangul', id, folders, name, index })
      .then((result) => {
        if (live) {
          setPage(result.picture)
          setWarning('')
        }
      })
      .catch((error) => {
        if (live) {
          setWarning(messageOf(error))
        }
      })
    return () => {
      live = false
    }
  }, [id, folders, name, index])
  const ready = page && page.index === index
  return (
    <Dialog
      open
      onOpenChange={(visible) => {
        if (!visible) {
          close()
        }
      }}
    >
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="break-all">{name}</DialogTitle>
          <DialogDescription>한글 문서 미리보기</DialogDescription>
        </DialogHeader>
        {warning ? (
          <p role="status" className="jb-warning">
            {warning}
          </p>
        ) : ready ? (
          <div key={index} className="max-h-[68vh] overflow-auto rounded-md border bg-white">
            <img className="mx-auto block h-auto w-full" alt={`${index + 1}쪽`} src={page.image} />
          </div>
        ) : (
          <p role="status">한글 문서를 읽고 있습니다.</p>
        )}
        <div className="flex items-center justify-center gap-3">
          <Button size="sm" variant="outline" disabled={!index} onClick={() => setIndex(index - 1)}>
            이전 쪽
          </Button>
          {page && (
            <span className="text-sm">
              {index + 1} / {page.count}쪽
            </span>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={!ready || index + 1 >= page.count}
            onClick={() => setIndex(index + 1)}
          >
            다음 쪽
          </Button>
          <Button size="sm" onClick={close}>
            닫기
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
