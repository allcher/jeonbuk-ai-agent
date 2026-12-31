import { useState } from 'react'
import type { TodoDraft } from '#shared/jeonbuk-todos'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { TodoDetails } from './TodoList'

export function TodoForm({
  initial,
  title,
  busy,
  save,
  cancel
}: {
  initial: TodoDraft
  title: string
  busy: boolean
  save: (value: TodoDraft) => void
  cancel: () => void
}) {
  const [draft, setDraft] = useState(initial)
  const [error, setError] = useState('')
  const field = (name: 'title' | 'due' | 'dueTime' | 'author' | 'place' | 'memo') => ({
    value: draft[name],
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const value = event.target.value
      setDraft((previous) => ({
        ...previous,
        [name]: value,
        ...(name === 'due' && !value ? { dueTime: '' } : {})
      }))
      setError('')
    }
  })
  return (
    <form
      className="space-y-3 rounded-md border bg-card p-4 text-sm text-card-foreground"
      onSubmit={(event) => {
        event.preventDefault()
        if (!draft.title.trim()) {
          setError('할 일을 한 글자 이상 적어 주세요.')
          return
        }
        save({ ...draft, title: draft.title.trim(), dateWarning: false })
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          cancel()
        }
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        <label className="flex items-center gap-2">
          <Checkbox
            strongEdge
            checked={draft.kind === 'event'}
            onCheckedChange={(checked) => setDraft({ ...draft, kind: checked ? 'event' : 'task' })}
          />
          행사
        </label>
      </div>
      <label className="block space-y-1">
        할 일<Input autoFocus maxLength={200} aria-invalid={!!error} {...field('title')} />
      </label>
      {error && <div role="alert">{error}</div>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="min-w-0 space-y-1">
          마감 날짜
          <Input type="date" {...field('due')} />
        </label>
        <label className="min-w-0 space-y-1">
          시각
          <Input type="time" disabled={!draft.due} {...field('dueTime')} />
        </label>
        <label className="min-w-0 space-y-1">
          보낸 사람
          <Input maxLength={160} {...field('author')} />
        </label>
        <label className="min-w-0 space-y-1">
          내는 곳<Input maxLength={300} {...field('place')} />
        </label>
      </div>
      <label className="block space-y-1">
        덧붙일 말<Textarea maxLength={2000} rows={2} {...field('memo')} />
      </label>
      {initial.source && <TodoDetails item={initial} />}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="mr-auto text-xs text-muted-foreground">
          손으로 적은 내용은 이 컴퓨터에만 남습니다.
        </span>
        <Button type="button" variant="ghost" size="sm" onClick={cancel}>
          취소
        </Button>
        <Button type="submit" size="sm" disabled={busy}>
          저장
        </Button>
      </div>
    </form>
  )
}
