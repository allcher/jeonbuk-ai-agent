import { useState, useSyncExternalStore } from 'react'
import { Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { HwpxEdit } from './hwpx-edits'
import { messageOf, school } from './use-school-folders'

const restoredHere = new Set<string>()
function subscribe(onChange: () => void) {
  window.addEventListener('school-hwpx-restored', onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener('school-hwpx-restored', onChange)
    window.removeEventListener('storage', onChange)
  }
}

function wasRestored(id: string) {
  if (restoredHere.has(id)) {
    return true
  }
  try {
    return localStorage.getItem(`jeonbuk:restored:${id}`) === '1'
  } catch {
    return false
  }
}

function markRestored(id: string) {
  restoredHere.add(id)
  try {
    localStorage.setItem(`jeonbuk:restored:${id}`, '1')
  } catch {
    // Keep the confirmed undo visible for this session when storage is unavailable.
  }
  window.dispatchEvent(new Event('school-hwpx-restored'))
}

export function HwpxEditCard({ change }: { change: HwpxEdit }) {
  const [busy, setBusy] = useState(false)
  const restored = useSyncExternalStore(subscribe, () => wasRestored(change.undoId))
  const [error, setError] = useState('')
  async function undo() {
    if (busy || restored) {
      return
    }
    setBusy(true)
    setError('')
    try {
      const { sorting } = await school({ action: 'undo', id: change.undoId })
      if (!sorting?.files[0]?.restored) {
        throw new Error(sorting?.files[0]?.issue || '파일을 되돌리지 못했습니다.')
      }
      markRestored(change.undoId)
    } catch (reason) {
      setError(messageOf(reason))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      aria-label="한글 문서 고친 곳"
      className="rounded-lg border border-border bg-card p-3 text-sm text-card-foreground"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate font-medium" title={change.name}>
          {change.name}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {change.header ? '머리말' : change.inTable ? '표 안' : '본문'}
        </span>
      </div>
      <dl className="my-2 grid grid-cols-2 gap-3">
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">고치기 전</dt>
          <dd className="mt-1 whitespace-pre-wrap break-words">{change.before}</dd>
        </div>
        <div className="min-w-0 border-l border-border pl-3">
          <dt className="text-xs text-muted-foreground">고친 뒤</dt>
          <dd className="mt-1 whitespace-pre-wrap break-words font-medium">
            {change.after || '지움'}
          </dd>
        </div>
      </dl>
      {change.notice && !restored && <p className="mb-2 text-xs">{change.notice}</p>}
      {error && (
        <p role="alert" className="mb-2 text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex items-center justify-between gap-2">
        <span role="status" className="text-xs text-muted-foreground">
          {restored ? '처음 문서로 되돌렸습니다.' : '고치기 전 문서를 보관했습니다.'}
        </span>
        {!restored && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void undo()}>
            <Undo2 />
            {busy ? '되돌리는 중' : '되돌리기'}
          </Button>
        )}
      </div>
    </section>
  )
}
