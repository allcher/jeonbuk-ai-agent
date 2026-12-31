import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Pencil,
  RotateCcw,
  Trash2,
  Undo2
} from 'lucide-react'
import {
  dueLabel,
  todoGroup,
  todoRef,
  type PersonalTodo,
  type TodoDraft
} from '#shared/jeonbuk-todos'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import type { TodoView } from './use-todos'

const groups = ['늦은 일', '오늘', '이번 주', '나중', '마감 없음', '끝난 일', '지운 일']

export function TodoDetails({ item }: { item: TodoDraft }) {
  return (
    <div className="space-y-2 rounded-md bg-muted p-3 text-sm wrap-anywhere">
      {item.memo && <div className="whitespace-pre-wrap">{item.memo}</div>}
      {item.source && (
        <div>
          <strong>원문</strong>
          <div className="whitespace-pre-wrap select-text">{item.source}</div>
        </div>
      )}
      {item.history.length > 0 && <strong className="block">고치기 전</strong>}
      {item.history.toReversed().map((past, i) => (
        <div key={i} className="border-l-2 pl-3">
          <div>
            {[past.title, dueLabel(past), past.author, past.place, past.memo]
              .filter(Boolean)
              .join(' · ')}
          </div>
          {past.source && <div className="whitespace-pre-wrap select-text">{past.source}</div>}
        </div>
      ))}
      {!item.memo && !item.source && !item.history.length && '손으로 넣은 일입니다.'}
    </div>
  )
}

export function TodoSummary({ item }: { item: TodoDraft }) {
  return (
    <span className="block min-w-0 space-y-1 text-left whitespace-normal wrap-anywhere">
      <span className="block font-semibold">
        {item.kind === 'event' && '행사 · '}
        {item.title}
      </span>
      <span className="block text-xs font-normal text-muted-foreground">
        {[
          dueLabel(item),
          item.author && `보낸 사람 ${item.author}`,
          item.place && `내는 곳 ${item.place}`
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
      {item.dateWarning && (
        <span className="flex items-center gap-1 text-xs">
          <AlertTriangle className="size-3.5" />
          날짜 확인
        </span>
      )}
    </span>
  )
}

function TodoRow({
  item,
  view,
  edit
}: {
  item: PersonalTodo
  view: TodoView
  edit?: (item: PersonalTodo) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const deleted = item.deletedAt !== null
  const done = item.doneAt !== null
  const targets = [todoRef(item)]
  const Arrow = expanded ? ChevronDown : ChevronRight
  return (
    <li className="space-y-1 py-2">
      <div className="flex items-start gap-2">
        {!deleted && (
          <Checkbox
            className="mt-2"
            strongEdge
            checked={done}
            disabled={view.busy}
            aria-label={item.title + (done ? ' 되살리기' : ' 끝내기')}
            onCheckedChange={() => void view.run({ action: done ? 'reopen' : 'done', targets })}
          />
        )}
        <Button
          variant="ghost"
          className="h-auto min-w-0 flex-1 justify-start gap-1 px-1 py-1"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          <Arrow className="size-4 self-start" />
          <TodoSummary item={item} />
        </Button>
        <div className="flex shrink-0 flex-wrap items-center gap-1">
          {deleted || done ? (
            <Button
              size="xs"
              variant="outline"
              disabled={view.busy}
              onClick={() => void view.run({ action: deleted ? 'restore' : 'reopen', targets })}
            >
              <RotateCcw />
              되살리기
            </Button>
          ) : (
            edit && (
              <Button variant="ghost" size="sm" onClick={() => edit(item)}>
                <Pencil />
                고치기
              </Button>
            )
          )}
          {!deleted && (
            <Button
              size={edit ? 'sm' : 'icon-sm'}
              variant="ghost"
              aria-label={`${item.title} 지우기`}
              disabled={view.busy}
              onClick={() => void view.run({ action: 'delete', targets })}
            >
              <Trash2 />
              {edit && '지우기'}
            </Button>
          )}
        </div>
      </div>
      {expanded && <TodoDetails item={item} />}
    </li>
  )
}

export function TodoFeedback({ view }: { view: TodoView }) {
  const undo = view.snapshot?.undo
  return (
    <>
      {view.snapshot?.warning && (
        <div role="alert" className="rounded-md border p-2">
          {view.snapshot.warning}
        </div>
      )}
      {view.error && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-md border p-2">
          <AlertTriangle className="size-4" />
          {view.error}
          {!view.snapshot && (
            <Button size="sm" variant="outline" onClick={() => void view.run({ action: 'read' })}>
              다시 열기
            </Button>
          )}
        </div>
      )}
      {undo && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-accent px-3 py-1 text-sm text-accent-foreground"
          role="status"
        >
          {undo.label}
          <Button
            size="sm"
            variant="ghost"
            disabled={view.busy}
            onClick={() => void view.run({ action: 'undo', id: undo.id })}
          >
            <Undo2 />
            되돌리기
          </Button>
        </div>
      )}
    </>
  )
}

export function TodoList({ view, edit }: { view: TodoView; edit?: (item: PersonalTodo) => void }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30000)
    return () => window.clearInterval(timer)
  }, [])
  const items = view.snapshot?.items
  if (!items) {
    return view.error ? null : <p role="status">목록을 여는 중입니다.</p>
  }
  return (
    <div className="space-y-5">
      {!view.remaining && (
        <p className="py-5 text-center text-muted-foreground">남은 일이 없습니다.</p>
      )}
      {groups.map((group) => {
        const rows = items.filter((item) => todoGroup(item, now) === group)
        if (!rows.length) {
          return null
        }
        rows.sort(
          (a, b) =>
            (b.deletedAt ?? 0) - (a.deletedAt ?? 0) ||
            (b.doneAt ?? 0) - (a.doneAt ?? 0) ||
            a.due.localeCompare(b.due) ||
            (a.dueTime || 'z').localeCompare(b.dueTime || 'z')
        )
        return (
          <section key={group} aria-label={group}>
            <h2 className="flex items-center gap-2 border-b pb-2 text-sm font-semibold">
              {group === '늦은 일' && <AlertTriangle className="size-4" />}
              {group} · {rows.length}개
              {group === '지운 일' && (
                <span className="text-xs font-normal text-muted-foreground">
                  지운 뒤 30일 동안 보관
                </span>
              )}
            </h2>
            <ul className="divide-y">
              {rows.map((item) => (
                <TodoRow key={item.id} item={item} view={view} edit={edit} />
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
