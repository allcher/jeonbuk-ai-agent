import { useState } from 'react'
import { Undo2 } from 'lucide-react'
import scenes from '../../../shared/jeonbuk-scenes.json'
import type { NativeChatBlock, NativeChatMessage } from '#shared/native-chat/native-chat-types'
import { Button } from '@/components/ui/button'
import { jeonbukUI } from './mode'
import { messageOf, school } from './use-school-folders'

type Change = {
  undoId: string
  name: string
  before: string
  after: string
  inTable?: boolean
  header?: boolean
  notice?: string
}

function changedFile(output: string): Change | undefined {
  if (!output.includes('hwpx-edit') || output.length > 32000) {
    return
  }
  try {
    const result = JSON.parse(output)
    if (
      result?.kind === 'hwpx-edit' &&
      result.status === 'changed' &&
      typeof result.name === 'string' &&
      typeof result.before === 'string' &&
      typeof result.after === 'string' &&
      typeof result.undoId === 'string' &&
      /^hwpx:[0-9a-f-]{36}$/.test(result.undoId) &&
      (result.notice === undefined || typeof result.notice === 'string')
    ) {
      return result
    }
  } catch {
    // An incomplete tool result is not actionable.
  }
  return undefined
}

function ChangeCard({ change }: { change: Change }) {
  const [busy, setBusy] = useState(false)
  const [restored, setRestored] = useState(false)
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
      setRestored(true)
    } catch (reason) {
      setError(messageOf(reason))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      aria-label="한글 문서 고친 곳"
      className="my-2 rounded-lg border border-border bg-card p-3 text-sm text-card-foreground"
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

export function HwpxEditCard({
  message,
  blocks
}: {
  message: NativeChatMessage
  blocks?: readonly NativeChatBlock[]
}) {
  if (!jeonbukUI || !scenes.edit || message.role !== 'assistant') {
    return null
  }
  const changes: Change[] = []
  for (const block of blocks ?? message.blocks) {
    if (block.type !== 'tool-result' || block.isError) {
      continue
    }
    const change = changedFile(block.output)
    if (change) {
      changes.push(change)
    }
  }
  return changes.length
    ? changes.map((change) => <ChangeCard key={change.undoId} change={change} />)
    : null
}
