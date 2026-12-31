import { useState } from 'react'
import { History } from 'lucide-react'
import type { SchoolEvent } from '#shared/jeonbuk-folders'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogHeader,
  DialogDescription
} from '@/components/ui/dialog'
import { messageOf, school } from './use-school-folders'
export function SharedHistory() {
  const [events, setEvents] = useState<SchoolEvent[]>()
  const [warning, setWarning] = useState('')
  async function read() {
    try {
      setEvents((await school({ action: 'history' })).history ?? [])
      setWarning('')
    } catch (error) {
      setWarning(messageOf(error))
    }
  }
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => void read()}>
        <History />
        함께 보는 기록
      </Button>
      {warning && (
        <p className="jb-warning p-2 text-xs" role="status">
          {warning}
        </p>
      )}
      <Dialog
        open={events !== undefined}
        onOpenChange={(open) => {
          if (!open) {
            setEvents(undefined)
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>함께 보는 기록</DialogTitle>
            <DialogDescription>최근 30건을 새 작업부터 보여 줍니다.</DialogDescription>
          </DialogHeader>
          {!events?.length ? (
            <p>아직 작업 기록이 없습니다.</p>
          ) : (
            <ol className="max-h-[55vh] divide-y overflow-y-auto">
              {events.map(({ at, actor, action, detail }, i) => (
                <li key={at + i} className="grid gap-1 py-2 text-sm">
                  <time className="text-xs text-muted-foreground" dateTime={at}>
                    {new Date(at).toLocaleString('ko-KR')}
                  </time>
                  <span className="break-all">
                    <strong>{actor}</strong> · {action} · {detail}
                  </span>
                </li>
              ))}
            </ol>
          )}
          <Button size="sm" variant="outline" onClick={() => void read()}>
            기록 새로고침
          </Button>
        </DialogContent>
      </Dialog>
    </>
  )
}
