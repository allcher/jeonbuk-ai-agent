import { randomUUID } from 'node:crypto'
import { readFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { guardedSafeStorage } from '../../host/safe-storage-availability'
import {
  durableWriteTempPath,
  removeStaleDurableWriteTempFiles,
  writeFileDurable
} from '../../filesystem/durable-file-write'
import type {
  PersonalTodo,
  TodoChange,
  TodoDraft,
  TodoHistory,
  TodoRef,
  TodoSnapshot
} from '#shared/jeonbuk-todos'

const retention = 30 * 86400000
const stamp = z.number().int().nonnegative()
const fields = z.object({
  title: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[^\r\n]+$/),
  kind: z.enum(['task', 'event']),
  due: z.union([z.literal(''), z.iso.date()]),
  dueTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$|^$/),
  author: z.string().trim().max(160),
  place: z.string().trim().max(300),
  memo: z.string().max(2000),
  source: z.string().max(60000)
})
const draft = fields.extend({
  dateWarning: z.boolean(),
  history: z.array(fields.extend({ at: stamp }))
})
const ref = z.object({ id: z.uuid(), updatedAt: stamp })
const todo = draft.extend({
  ...ref.shape,
  createdAt: stamp,
  doneAt: stamp.nullable(),
  deletedAt: stamp.nullable()
})
const change = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('save'),
    entries: z
      .array(
        z.object({
          draft: draft.refine((value) => value.due || !value.dueTime),
          target: ref.optional()
        })
      )
      .min(1)
      .max(100)
  }),
  z.object({
    action: z.enum(['done', 'reopen', 'delete', 'restore']),
    targets: z.array(ref).min(1)
  }),
  z.object({ action: z.literal('undo'), id: z.uuid() })
])
const fileFormat = z.object({
  version: z.literal(1),
  revision: stamp,
  items: z.array(todo),
  undo: z
    .object({
      id: z.uuid(),
      label: z.string(),
      at: stamp,
      added: z.array(z.uuid()),
      before: z.array(todo)
    })
    .optional()
})
type State = z.infer<typeof fileFormat>
type Storage = Pick<
  typeof guardedSafeStorage,
  'encryptString' | 'decryptString' | 'isEncryptionAvailable'
>

export function normalizedNote(text: string) {
  return text
    .normalize('NFC')
    .replace(/^\[\d+\]\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function previous(item: TodoDraft, at: number): TodoHistory {
  const { title, due, dueTime, author, place, memo, kind, source } = item
  return { title, due, dueTime, author, place, memo, kind, source, at }
}

function equalEntry(a: TodoDraft, b: TodoDraft): boolean {
  if (a.source && b.source) {
    return normalizedNote(a.source) === normalizedNote(b.source) && a.title === b.title
  }
  return (
    a.title === b.title &&
    a.due === b.due &&
    a.dueTime === b.dueTime &&
    a.author === b.author &&
    a.place === b.place &&
    a.kind === b.kind &&
    a.memo === b.memo
  )
}

function apply(state: State, input: TodoChange, now: number): State {
  const items = new Map(state.items.map((item) => [item.id, item]))
  const before: PersonalTodo[] = []
  const added: string[] = []
  const revision = Math.max(now, state.revision + 1)
  function current(target: TodoRef) {
    const found = items.get(target.id)
    if (!found || found.updatedAt !== target.updatedAt) {
      throw new Error('다른 창에서 이 일이 바뀌었습니다. 최신 내용을 보고 다시 골라 주세요.')
    }
    before.push(found)
    return found
  }
  let label: string
  if (input.action === 'undo') {
    const undo = state.undo
    if (!undo || undo.id !== input.id) {
      throw new Error('목록이 바뀌어 이전 작업을 되돌릴 수 없습니다.')
    }
    for (const id of undo.added) {
      items.delete(id)
    }
    for (const old of undo.before) {
      items.set(old.id, { ...old, updatedAt: revision })
    }
    return { version: 1, revision, items: [...items.values()] }
  }
  if (input.action === 'save') {
    for (const { draft: value, target } of input.entries) {
      if (target) {
        const old = current(target)
        if (old.deletedAt !== null) {
          throw new Error('지운 일은 먼저 되살려 주세요.')
        }
        const history = [...old.history, previous(old, now)]
        if (value.source && value.source !== old.source) {
          history.push(...value.history)
        }
        items.set(old.id, {
          ...old,
          ...value,
          history,
          source: value.source || old.source,
          updatedAt: revision
        })
      } else {
        if ([...items.values()].some((other) => equalEntry(other, value))) {
          throw new Error('이미 넣은 일이 있습니다. 끝난 일과 지운 일도 확인해 주세요.')
        }
        const id = randomUUID()
        items.set(id, {
          ...value,
          id,
          createdAt: now,
          updatedAt: revision,
          doneAt: null,
          deletedAt: null
        })
        added.push(id)
      }
    }
    label = [
      added.length && `${added.length}개를 넣었어요`,
      before.length && `${before.length}개를 고쳤어요`
    ]
      .filter(Boolean)
      .join(' · ')
  } else {
    for (const target of input.targets) {
      const old = current(target)
      if ((input.action === 'restore') !== (old.deletedAt !== null)) {
        throw new Error('목록을 다시 확인해 주세요.')
      }
      const patch =
        input.action === 'delete' || input.action === 'restore'
          ? { deletedAt: input.action === 'delete' ? now : null }
          : { doneAt: input.action === 'done' ? now : null }
      items.set(old.id, { ...old, ...patch, updatedAt: revision })
    }
    const action = {
      delete: '지웠어요',
      done: '끝냈어요',
      reopen: '되살렸어요',
      restore: '되살렸어요'
    }[input.action]
    label = `${before.length}개를 ${action}`
  }
  return {
    version: 1,
    revision,
    items: [...items.values()],
    undo: { id: randomUUID(), label, at: now, added, before }
  }
}

export class TodoStore {
  private state?: State
  private warning?: string
  private queue = Promise.resolve()
  private readonly file: string

  constructor(
    profile: string,
    private readonly storage: Storage,
    private readonly publish: (snapshot: TodoSnapshot) => void
  ) {
    this.file = join(profile, 'school-todos.bin')
  }

  private async load(): Promise<State> {
    if (!this.storage.isEncryptionAvailable()) {
      throw new Error('암호화할 수 없어 내 할 일을 열지 않았습니다. Windows 계정을 확인해 주세요.')
    }
    if (this.state) {
      return this.state
    }
    const empty: State = { version: 1, revision: 0, items: [] }
    await removeStaleDurableWriteTempFiles(this.file, { minimumAgeMs: 86400000 })
    let bytes
    try {
      bytes = await readFile(this.file)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return empty
      }
      throw new Error('내 할 일을 읽지 못했습니다. 파일을 그대로 두었습니다.')
    }
    try {
      return fileFormat.parse(JSON.parse(this.storage.decryptString(bytes)))
    } catch {
      try {
        await rename(this.file, `${this.file}.unreadable-${randomUUID()}`)
      } catch {
        throw new Error(
          '목록을 열거나 따로 보관하지 못해 저장을 멈췄습니다. 이전 파일은 그대로 있습니다.'
        )
      }
      this.warning =
        '이전 목록을 열지 못했습니다. 원래 파일을 프로그램의 자료 폴더에 따로 보관했습니다.'
      return empty
    }
  }

  private async transact(input?: TodoChange): Promise<TodoSnapshot> {
    const current = await this.load()
    const now = Date.now()
    const cutoff = now - retention
    const kept = current.items.filter((item) => item.deletedAt === null || item.deletedAt > cutoff)
    const expired =
      kept.length !== current.items.length || (current.undo && current.undo.at <= cutoff)
    let next: State = expired
      ? { version: 1, revision: current.revision + 1, items: kept }
      : current
    if (input) {
      const parsed = change.safeParse(input)
      if (!parsed.success) {
        throw new Error('할 일은 1~200자로 적고 마감 날짜와 시각을 확인해 주세요.')
      }
      next = apply(next, parsed.data, now)
    }
    if (next !== current) {
      try {
        const bytes = this.storage.encryptString(JSON.stringify(next))
        await writeFileDurable(durableWriteTempPath(this.file), this.file, bytes, 0o600)
      } catch {
        throw new Error(
          '목록을 저장하지 못했습니다. 이전 목록을 유지했습니다. 저장 공간과 암호화를 확인해 주세요.'
        )
      }
    }
    this.state = next
    const snapshot: TodoSnapshot = {
      revision: next.revision,
      items: next.items,
      warning: this.warning,
      undo: next.undo && { id: next.undo.id, label: next.undo.label }
    }
    if (next !== current) {
      this.publish(snapshot)
    }
    return snapshot
  }

  run(input?: TodoChange): Promise<TodoSnapshot> {
    const result = this.queue.then(() => this.transact(input))
    this.queue = result.then(
      () => {},
      () => {}
    )
    return result
  }
}
