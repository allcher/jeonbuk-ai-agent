import { useState } from 'react'
import { ClipboardList, ListChecks, PanelsTopLeft, Plus, ShieldCheck } from 'lucide-react'
import { emptyTodo, todoRef, type PersonalTodo, type TodoPreview } from '#shared/jeonbuk-todos'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { TodoFeedback, TodoList } from './TodoList'
import { TodoForm } from './TodoForm'
import { NoteReview } from './NoteReview'
import { todoError, useTodos } from './use-todos'
import './todos.css'

export function TodoLink({ active, open }: { active: boolean; open: () => void }) {
  return (
    <Button
      className="my-1 w-full justify-start"
      size="sm"
      variant="ghost-inset"
      data-current={active}
      aria-current={active ? 'page' : undefined}
      onClick={open}
    >
      <ListChecks />내 할 일
    </Button>
  )
}

export default function TodoPage() {
  const view = useTodos(window.api.app)
  const [text, setText] = useState('')
  const [role, setRole] = useState('')
  const [preview, setPreview] = useState<TodoPreview>()
  const [editing, setEditing] = useState<PersonalTodo | 'new'>()
  const [working, setWorking] = useState(false)
  const [issue, setIssue] = useState('')
  async function prepare() {
    if (!text.trim()) {
      setIssue('확인할 쪽지를 먼저 붙여 넣어 주세요.')
      return
    }
    setWorking(true)
    setIssue('')
    try {
      const result = await window.api.app.previewTodos?.(text, role)
      if (!result) {
        throw new Error('쪽지 확인을 시작하지 못했습니다.')
      }
      setPreview(result)
    } catch (error) {
      setIssue(todoError(error))
    } finally {
      setWorking(false)
    }
  }
  return (
    <section className="mx-auto max-w-3xl space-y-5 px-4 py-5 sm:px-8" data-todo-page="">
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-lg font-semibold">
          남은 일 {view.remaining === undefined ? '확인 중' : `${view.remaining}개`}
        </h1>
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            void view.run({
              action: 'mini',
              dark: document.documentElement.classList.contains('dark')
            })
          }
        >
          <PanelsTopLeft />
          작은 창으로 보기
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={!!editing || !!preview || working}
          onClick={() => setEditing('new')}
        >
          <Plus />
          손으로 넣기
        </Button>
      </header>
      {editing ? (
        <TodoForm
          key={editing === 'new' ? 'new' : editing.id}
          title={editing === 'new' ? '손으로 넣기' : '할 일 고치기'}
          initial={editing === 'new' ? emptyTodo() : editing}
          busy={view.busy}
          cancel={() => setEditing(undefined)}
          save={async (draft) => {
            const target = editing === 'new' ? undefined : todoRef(editing)
            if (await view.run({ action: 'save', entries: [{ draft, target }] })) {
              setEditing(undefined)
            }
          }}
        />
      ) : preview ? (
        <NoteReview
          preview={preview}
          view={view}
          close={(saved) => {
            setPreview(undefined)
            if (saved) {
              setText('')
            }
          }}
        />
      ) : (
        <div className="space-y-3 rounded-md border bg-card p-4 text-sm text-card-foreground">
          <label htmlFor="todo-notes" className="flex items-center gap-2 font-semibold">
            <ClipboardList className="size-4" />
            메신저 쪽지 붙여 넣기
          </label>
          <div className="flex items-start gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="size-4 shrink-0" />
            <span>
              <strong className="text-foreground">지어낸 글로만 써 주세요.</strong> 후보를 찾을 때
              전북AI에 보냅니다. 상담·성적·건강 이야기는 손으로 넣어 주세요.
            </span>
          </div>
          <Textarea
            id="todo-notes"
            value={text}
            rows={3}
            maxLength={60000}
            disabled={working}
            spellCheck={false}
            aria-invalid={!!issue}
            placeholder="쪽지가 여러 개면 빈 줄로 나눠 주세요. 고른 일만 저장합니다."
            onChange={(event) => {
              setText(event.target.value)
              setIssue('')
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="min-w-40 flex-1"
              aria-label="맡은 일"
              placeholder="맡은 일 (선택) · 5학년 3반 담임, 정보 담당"
              maxLength={80}
              value={role}
              disabled={working}
              onChange={(event) => setRole(event.target.value)}
            />
            <Button disabled={working || !view.snapshot} onClick={() => void prepare()}>
              {working ? '후보를 찾는 중…' : '후보 확인'}
            </Button>
          </div>
          {issue && <div role="alert">{issue}</div>}
        </div>
      )}
      <TodoFeedback view={view} />
      <TodoList view={view} edit={preview || working || editing ? undefined : setEditing} />
      <p className="text-xs text-muted-foreground">
        만능봇에게 “내일까지 준비물 확인 넣어 줘” 또는 “오늘 할 일 뭐야”라고 말해 보세요. 목록은 이
        컴퓨터의 Windows 계정으로 암호화해 저장합니다.
      </p>
    </section>
  )
}
