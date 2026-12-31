import { useState } from 'react'
import { AlertTriangle, CheckCheck, ChevronDown, ChevronRight } from 'lucide-react'
import {
  emptyTodo,
  todoRef,
  type TodoCandidate,
  type TodoDraft,
  type TodoPreview,
  type TodoSave
} from '#shared/jeonbuk-todos'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { TodoForm } from './TodoForm'
import { TodoDetails, TodoSummary } from './TodoList'
import type { TodoView } from './use-todos'

export function NoteReview({
  preview,
  view,
  close
}: {
  preview: TodoPreview
  view: TodoView
  close: (saved: boolean) => void
}) {
  const [manual, setManual] = useState(preview.manual)
  const [writing, setWriting] = useState<number>()
  const [editing, setEditing] = useState<number>()
  const [expanded, setExpanded] = useState<number>()
  const [rows, setRows] = useState<
    { candidate: TodoCandidate; draft: TodoDraft; checked: boolean; target: string }[]
  >(() =>
    preview.candidates.map((candidate) => ({
      candidate,
      draft: candidate,
      checked: false,
      target: !candidate.targets.length ? 'new' : ''
    }))
  )
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const selected = rows.filter((row) => row.checked)
  const update = (index: number, value: Partial<(typeof rows)[number]>) => {
    setError('')
    setRows((old) => old.map((row, i) => (i === index ? { ...row, ...value } : row)))
  }
  function chooseTarget(index: number, target: string) {
    const { candidate } = rows[index]
    const original = view.snapshot?.items.find((item) => item.id === target)
    const draft = original
      ? {
          ...candidate,
          title: original.title,
          due: candidate.due || original.due,
          dueTime: candidate.dueTime || original.dueTime,
          author: candidate.author || original.author,
          place: candidate.place || original.place,
          memo: candidate.memo || original.memo,
          kind: original.kind
        }
      : candidate
    update(index, { target, draft })
  }
  async function commit() {
    if (selected.some((row) => !row.target)) {
      setError('같은 일인지 확인하고 고칠 일이나 새로 넣기를 골라 주세요.')
      return
    }
    const entries: TodoSave[] = selected.map(({ candidate, target, draft }) => {
      const match = candidate.targets.find((item) => item.id === target)
      return { draft, target: match && todoRef(match) }
    })
    if (await view.run({ action: 'save', entries })) {
      setSaved(true)
      if (!manual.length) {
        close(true)
      } else {
        setRows([])
      }
    }
  }
  return (
    <section className="space-y-3 rounded-md border p-4 text-sm" aria-label="쪽지 확인">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">목록에 넣을 일을 골라 주세요</h2>
        <Button variant="ghost" size="sm" onClick={() => close(saved)}>
          닫기
        </Button>
      </div>
      <div role="status" className="text-muted-foreground">
        후보 {rows.length}개 · 안내 등 제외 {preview.skipped}개 · 중복 {preview.duplicates}개 ·
        손으로 넣기 {manual.length}개
      </div>
      {preview.error && <div role="alert">{preview.error}</div>}
      {saved && !rows.length && (
        <div role="status">고른 일을 저장했습니다. 닫기를 누르면 목록이 보입니다.</div>
      )}
      {manual.length > 0 && (
        <div className="space-y-2 rounded-md border p-3">
          <strong className="flex items-center gap-2">
            <AlertTriangle className="size-4" />
            보내지 않은 쪽지
          </strong>
          <div>상담·성적·건강 이야기나 지시가 보이면 필요한 일만 손으로 적어 주세요.</div>
          {manual.map((note) => (
            <div key={note.number}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {note.number}번 · {note.reason}
                  {note.author && ` · ${note.author}`}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={`${note.number}번 손으로 넣기`}
                  disabled={writing !== undefined || editing !== undefined}
                  onClick={() => setWriting(note.number)}
                >
                  손으로 넣기
                </Button>
              </div>
              {writing === note.number && (
                <TodoForm
                  title={`${note.number}번 쪽지`}
                  busy={view.busy}
                  initial={{ ...emptyTodo(), author: note.author, source: note.source }}
                  cancel={() => setWriting(undefined)}
                  save={async (draft) => {
                    if (await view.run({ action: 'save', entries: [{ draft }] })) {
                      setWriting(undefined)
                      setSaved(true)
                      setManual((old) => old.filter((item) => item !== note))
                    }
                  }}
                />
              )}
            </div>
          ))}
        </div>
      )}
      {rows.length > 0 && (
        <>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setRows(rows.map((r) => ({ ...r, checked: rows.length !== selected.length })))
              setError('')
            }}
          >
            <CheckCheck />
            {rows.length === selected.length ? '모두 선택 해제' : '모두 선택'}
          </Button>
          <div className="divide-y">
            {rows.map(({ candidate, draft, checked, target }, index) => (
              <div key={index} className="space-y-2 py-2">
                <div className="flex items-start gap-2">
                  <Checkbox
                    strongEdge
                    checked={checked}
                    className="mt-2"
                    aria-label={`${draft.title} 선택`}
                    onCheckedChange={(value) => update(index, { checked: value === true })}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-auto min-w-0 flex-1 justify-start px-1 py-1"
                    aria-expanded={expanded === index}
                    onClick={() => setExpanded(expanded === index ? undefined : index)}
                  >
                    {expanded === index ? <ChevronDown /> : <ChevronRight />}
                    <TodoSummary item={draft} />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!target || editing !== undefined || writing !== undefined}
                    onClick={() => setEditing(index)}
                  >
                    고치기
                  </Button>
                </div>
                {candidate.correction && (
                  <div className="ml-6 text-xs font-semibold">
                    정정 쪽지 · 바뀐 내용을 확인해 주세요.
                  </div>
                )}
                {candidate.targets.length > 0 && (
                  <Select
                    value={target}
                    disabled={editing !== undefined}
                    onValueChange={(value) => chooseTarget(index, value)}
                  >
                    <SelectTrigger className="w-full" aria-label="고칠 일 고르기">
                      <SelectValue placeholder="고칠 일이나 새로 넣기 선택" />
                    </SelectTrigger>
                    <SelectContent>
                      {candidate.targets.map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          고치기 · {[item.title, item.due, item.author].filter(Boolean).join(' · ')}
                        </SelectItem>
                      ))}
                      <SelectItem value="new">새로 넣기</SelectItem>
                    </SelectContent>
                  </Select>
                )}
                {expanded === index && editing !== index && <TodoDetails item={draft} />}
                {editing === index && (
                  <TodoForm
                    title="후보 고치기"
                    initial={draft}
                    busy={view.busy}
                    cancel={() => setEditing(undefined)}
                    save={(next) => {
                      update(index, { draft: next })
                      setEditing(undefined)
                    }}
                  />
                )}
              </div>
            ))}
          </div>
          {error && <div role="alert">{error}</div>}
          <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t bg-background py-3">
            <span className="mr-auto">{selected.length}개 선택</span>
            <Button
              size="sm"
              disabled={
                !selected.length || view.busy || editing !== undefined || writing !== undefined
              }
              onClick={() => void commit()}
            >
              고른 일만 목록에 넣기
            </Button>
          </div>
        </>
      )}
    </section>
  )
}
