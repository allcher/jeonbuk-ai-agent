export type TodoFields = {
  title: string
  due: string
  dueTime: string
  kind: 'task' | 'event'
  author: string
  place: string
  memo: string
}

export type TodoRef = { id: string; updatedAt: number }
export type TodoHistory = TodoFields & { source: string; at: number }
export type TodoDraft = TodoFields & {
  source: string
  dateWarning: boolean
  history: TodoHistory[]
}
export type PersonalTodo = TodoDraft &
  TodoRef & {
    createdAt: number
    doneAt: number | null
    deletedAt: number | null
  }

export type TodoSnapshot = {
  revision: number
  items: PersonalTodo[]
  warning?: string
  undo?: { id: string; label: string }
}

export type TodoCandidate = TodoDraft & {
  targets: (TodoRef & Pick<TodoFields, 'title' | 'due' | 'author'>)[]
  correction: boolean
}
export type TodoPreview = {
  candidates: TodoCandidate[]
  manual: { number: number; source: string; author: string; reason: string }[]
  skipped: number
  duplicates: number
  error?: string
}

export type TodoSave = { draft: TodoDraft; target?: TodoRef }
export type TodoChange =
  | { action: 'save'; entries: TodoSave[] }
  | { action: 'done' | 'reopen' | 'delete' | 'restore'; targets: TodoRef[] }
  | { action: 'undo'; id: string }
export type TodoRequest = TodoChange | { action: 'read' } | { action: 'mini'; dark: boolean }
export type TodoReply = {
  text: string
  choices?: (TodoRef & { label: string })[]
  undoId?: string
}

export type TodoApi = {
  todos: (request: TodoRequest) => Promise<TodoSnapshot>
  onTodos: (callback: (value: TodoSnapshot) => void) => () => void
}
export type TeacherTodoApi = TodoApi & {
  previewTodos: (text: string, role: string) => Promise<TodoPreview>
  askTodos: (session: string, text: string, choice?: TodoRef) => Promise<TodoReply>
}

const pad = (n: number) => String(n).padStart(2, '0')
export function localDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function dayAfter(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12)
}

export function dueLabel({ due, dueTime }: Pick<TodoFields, 'due' | 'dueTime'>): string {
  if (!due) {
    return '마감 없음'
  }
  const date = new Date(`${due}T12:00:00`)
  return `${due.replaceAll('-', '.')} (${'일월화수목금토'[date.getDay()]})${dueTime ? ` ${dueTime}` : ''}`
}

export function todoGroup(item: PersonalTodo, now: Date): string {
  if (item.deletedAt !== null) {
    return '지운 일'
  }
  if (item.doneAt !== null) {
    return '끝난 일'
  }
  if (!item.due) {
    return '마감 없음'
  }
  const today = localDay(now)
  if (
    item.due < today ||
    (item.due === today && item.dueTime && item.dueTime < now.toTimeString().slice(0, 5))
  ) {
    return '늦은 일'
  }
  if (item.due === today) {
    return '오늘'
  }
  return item.due <= localDay(dayAfter(now, (7 - now.getDay()) % 7)) ? '이번 주' : '나중'
}

export function emptyTodo(): TodoDraft {
  return {
    title: '',
    due: '',
    dueTime: '',
    kind: 'task',
    author: '',
    place: '',
    memo: '',
    source: '',
    dateWarning: false,
    history: []
  }
}

export function todoRef({ id, updatedAt }: TodoRef): TodoRef {
  return { id, updatedAt }
}

export function withoutTodoGreeting(text: string): string {
  return text.trim().replace(/^(?:비서(?:야|님)?|만능봇(?:아|님)?)[, ]+/, '')
}

export function isTodoQuestion(input: string): boolean {
  const text = withoutTodoGreeting(input)
  return (
    !/[\r\n]/.test(input) &&
    (/(?:^|\s)(?:내\s*)?할\s*일(?:[을이가에은도로만중들]|\s|[?!.,]|$)/.test(text) ||
      /^(?:그거|그것|그 일|방금 (?:넣은|추가한) (?:일|거))(?:를|은|을)?\s*(?:삭제|지워|끝|완료|되살|복구)/.test(
        text
      ) ||
      /^(?:오늘|내일|모레|(?:\d{1,2}월\s*)?\d{1,2}일|이번\s*주|다음\s*주).{0,18}까지\s*.+(?:넣어|추가|등록|기억)(?:\s*해)?(?:\s*줘|\s*주세요)?[.!? ]*$/.test(
        text
      ))
  )
}
