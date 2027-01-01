import { useCallback, useEffect, useState } from 'react'
import { Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { SchoolDesk } from '#shared/jeonbuk-folders'
import type { HwpxEdit } from './hwpx-edits'
import { messageOf, school } from './use-school-folders'

type EditState = SchoolDesk['hwpx']
// The last answer, so a card scrolled back into view doesn't blink.
const answers = new Map<string, EditState>()

const notes = {
  kept: '고치기 전 문서를 보관했습니다.',
  restored: '처음 문서로 되돌렸습니다.',
  gone: '보관한 고치기 전 문서가 없습니다.'
}

/** What the document and its kept original say now; the card keeps no mark of its own. */
function useEditState(id: string) {
  const [state, setState] = useState(() => answers.get(id))
  const [checked, setChecked] = useState(false)
  const read = useCallback(async () => {
    try {
      const { hwpx } = await school({ action: 'hwpxState', id })
      answers.set(id, hwpx)
      setState(hwpx)
      return hwpx
    } catch {
      // Unknown: the button stays, and pressing it says why.
      return undefined
    } finally {
      setChecked(true)
    }
  }, [id])
  useEffect(() => {
    void read()
    return window.api.app.onSchoolFilesChanged?.(() => void read())
  }, [read])
  return { state, checked: checked || state !== undefined, read }
}

export function HwpxEditCard({ change }: { change: HwpxEdit }) {
  const [busy, setBusy] = useState(false)
  const { state = 'kept', checked, read } = useEditState(change.undoId)
  const [error, setError] = useState('')
  async function undo() {
    if (busy || !checked || state !== 'kept') {
      return
    }
    setBusy(true)
    setError('')
    try {
      const { sorting } = await school({ action: 'undo', id: change.undoId })
      if (!sorting?.files[0]?.restored) {
        throw new Error(sorting?.files[0]?.issue || '파일을 되돌리지 못했습니다.')
      }
      await read()
    } catch (reason) {
      if ((await read()) !== 'restored') {
        setError(messageOf(reason))
      }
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
          {change.changedCount
            ? `고친 곳 ${change.changedCount}곳`
            : change.header
              ? '머리말'
              : change.inTable
                ? '표 안'
                : '본문'}
        </span>
      </div>
      {change.changedLocations?.length ? (
        <p className="mt-1 break-words text-xs">{change.changedLocations.join(', ')}</p>
      ) : null}
      {change.unchangedCount && change.unchangedLocations ? (
        <p className="mt-1 break-words text-xs text-muted-foreground">
          그대로 둔 곳 {change.unchangedCount}곳 · {change.unchangedLocations.join(', ')}
          {change.unchangedLocations.length < change.unchangedCount ? ' 외' : ''}
        </p>
      ) : null}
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
      {change.notice && state === 'kept' && <p className="mb-2 text-xs">{change.notice}</p>}
      {error && (
        <p role="alert" className="mb-2 text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex items-center justify-between gap-2">
        <span role="status" className="text-xs text-muted-foreground">
          {notes[state]}
        </span>
        {state === 'kept' && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !checked}
            onClick={() => void undo()}
          >
            <Undo2 />
            {busy ? '되돌리는 중' : '되돌리기'}
          </Button>
        )}
      </div>
    </section>
  )
}
