import {
  dueLabel,
  emptyTodo,
  isTodoQuestion,
  todoRef,
  type PersonalTodo,
  type TodoRef,
  type TodoReply,
  type TodoChange
} from '#shared/jeonbuk-todos'
import { deadline } from './deadline'
import { holdReason } from './notes'
import type { TodoStore } from './store'

const help =
  '“내일까지 설문 제출 넣어 줘”, “오늘 할 일 뭐야”, “내 할 일 중 설문 지워 줘”처럼 한 번에 하나씩 말해 주세요.'
const label = (item: PersonalTodo) =>
  [item.title, dueLabel(item), item.author].filter(Boolean).join(' · ')

export async function askTodos(
  store: TodoStore,
  input: string,
  choice?: TodoRef,
  now = new Date()
): Promise<TodoReply> {
  if (typeof input !== 'string' || input.length > 500 || !isTodoQuestion(input)) {
    return { text: help }
  }
  const text = input
    .trim()
    .replace(/[.!?。]+$/, '')
    .trim()
  const reason = holdReason(text.replace(/모두\s*지워|전부\s*삭제/g, ''))
  if (reason) {
    return { text: '이 내용은 내 할 일에서 손으로 넣어 주세요. 다른 곳으로 보내지 않았습니다.' }
  }
  const state = await store.run()
  async function change(request: TodoChange): Promise<TodoReply> {
    const next = await store.run(request)
    return { text: next.undo?.label ?? '방금 한 일을 되돌렸어요.', undoId: next.undo?.id }
  }
  const plain = text.replace(
    /^(?:비서(?:야|님)?[, ]+)?(?:내\s*)?할\s*일(?:에|로|을|에서|은|이)?\s*(?:중(?:에서)?\s*)?/,
    ''
  )
  const dates = deadline(text, now)
  if (
    /(?:말고|아니|금지|하지\s*마|지\s*마|말아|마세요|대신|파일|폴더|명령|보내\s*줘)/.test(plain)
  ) {
    return { text: help }
  }
  if (/되돌려|되돌리기|실행\s*취소/.test(plain)) {
    return state.undo
      ? change({ action: 'undo', id: state.undo.id })
      : { text: '되돌릴 일이 없습니다.' }
  }
  const add = plain.match(
    /(?:넣어|추가(?:해)?|등록(?:해)?|기억해)(?:\s*(?:줘|주세요|줄래|주실래요))?$/
  )
  if (add) {
    const title = plain
      .slice(0, add.index)
      .replace(dates.dateText, '')
      .replace(dates.timeText, '')
      .replace(/(?:내\s*)?할\s*일(?:에|로|을)?/g, '')
      .replace(/^\s*(?:까지|에)\s*/, '')
      .trim()
      .replace(/[을를]$/, '')
    if (!title || title.length > 200 || dates.dateWarning) {
      return { text: `할 일과 마감을 확인해 주세요. ${help}` }
    }
    const draft = { ...emptyTodo(), title, due: dates.due, dueTime: dates.dueTime }
    const result = await change({ action: 'save', entries: [{ draft }] })
    return { ...result, text: `${title} · ${dueLabel(draft)} — ${result.text}` }
  }

  const operation = plain.match(
    /(지워|삭제(?:해)?|완료(?:해|로\s*해)?|끝내|끝냈어|되살려|복구(?:해)?|바꿔|고쳐|미뤄)(?:\s*(?:줘|주세요|줄래|주실래요))?$/
  )
  const action =
    operation &&
    (/지워|삭제/.test(operation[1])
      ? 'delete'
      : /완료|끝/.test(operation[1])
        ? 'done'
        : /되살|복구/.test(operation[1])
          ? 'restore'
          : 'save')
  let items = state.items.filter((item) =>
    action === 'restore'
      ? item.deletedAt !== null || item.doneAt !== null
      : item.doneAt === null && item.deletedAt === null
  )
  if (!action) {
    if (dates.due) {
      items = items.filter((item) => item.due === dates.due)
    }
    items.sort(
      (a, b) => (a.due || 'z').localeCompare(b.due || 'z') || a.dueTime.localeCompare(b.dueTime)
    )
    return {
      text: items.length
        ? `남은 일 ${items.length}개\n${items.map(label).join('\n')}`
        : '해당하는 할 일이 없습니다.'
    }
  }
  if (action !== 'save' && dates.due) {
    items = items.filter((item) => item.due === dates.due)
  }
  if (dates.dateWarning) {
    return { text: '날짜와 시각을 확인해 다시 말해 주세요.' }
  }
  const rename = plain.match(/(?:이름|제목)을?\s*(.+?)(?:으)?로\s*(?:바꿔|고쳐)/)
  const key = plain
    .slice(0, operation?.index)
    .replace(rename?.[0].split(/바꿔|고쳐/)[0] ?? '', '')
    .replace(dates.dateText, '')
    .replace(dates.timeText, '')
    .replace(
      /(?:내\s*)?할\s*일(?:에서|에|을|은|이)?|(?:마감|기한|날짜)(?:을|를|일)?|그거|그것|그 일|방금 (?:넣은|추가한) (?:일|거)|모두|전부|다\s*$/g,
      ''
    )
    .trim()
    .replace(/(?:으로|까지|로|만|을|를)$/, '')
    .replace(/\s/g, '')
  const all = /(?:모두|전부|다)\s*(?:지워|삭제|완료|끝내)/.test(plain)
  if (key) {
    items = items.filter((item) => item.title.replace(/\s/g, '').includes(key))
  }
  if (choice) {
    items = items.filter((item) => item.id === choice.id && item.updatedAt === choice.updatedAt)
  }
  if (!items.length) {
    return { text: '일치하는 일이 없습니다. 목록에서 제목을 확인해 주세요.' }
  }
  if (items.length > 1 && !all) {
    return {
      text: '어느 일인가요?',
      choices: items.map((item) => ({ ...todoRef(item), label: label(item) }))
    }
  }
  const item = items[0]
  if (action === 'save') {
    if (!rename && !dates.due) {
      return { text: '바꿀 제목이나 마감 날짜를 함께 적어 주세요.' }
    }
    const draft = rename
      ? { ...item, title: rename[1] }
      : { ...item, due: dates.due, dueTime: dates.dueTime || item.dueTime, dateWarning: false }
    const result = await change({ action: 'save', entries: [{ draft, target: todoRef(item) }] })
    return { ...result, text: `${label(draft)} · ${result.text}` }
  }
  return change({
    action: action === 'restore' && item.deletedAt === null ? 'reopen' : action,
    targets: items.map(todoRef)
  })
}
