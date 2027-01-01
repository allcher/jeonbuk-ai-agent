import { createHash, randomUUID } from 'node:crypto'
import type { JeonbukCredits, SchoolKeyPreview } from '#shared/jeonbuk'

function fingerprint(text: string) {
  return createHash('sha256').update(text.trim()).digest('hex')
}

type ClearCopy = (unchanged: () => Promise<boolean>) => Promise<void>

export async function clearSavedCopy(
  state: JeonbukCredits,
  expected: string,
  read: () => Promise<string>,
  clear: ClearCopy,
  active = () => true
) {
  if (state.status !== 'ready' || !expected || !active()) {
    return
  }
  // Compare in Orca's clipboard write queue, after any earlier copy.
  await clear(async () => active() && (await read()) === expected && active()).catch(() => {})
}

export function keyConnection(
  read: () => Promise<string>,
  save: (key: string) => Promise<JeonbukCredits>,
  clear: ClearCopy
) {
  const initial = read().then(fingerprint, () => undefined)
  const offered = new Set<string>()
  let revision = 0
  let pending: { hash: string; id: string } | undefined
  let saving = false
  let closed = false

  return {
    async preview(): Promise<SchoolKeyPreview | undefined> {
      if (closed || saving) {
        return
      }
      const at = ++revision
      const [before, text] = await Promise.all([initial, read()])
      if (at !== revision) {
        return
      }
      if (!before) {
        throw new Error('처음 복사한 글을 확인할 수 없습니다.')
      }
      const hash = fingerprint(text)
      const key = text.trim()
      if (pending?.hash === hash) {
        return { id: pending.id, suffix: key.slice(-4) }
      }
      pending = undefined
      if (hash === before || offered.has(hash) || !/^[A-Za-z0-9_-]{20,200}$/.test(key)) {
        return
      }
      offered.add(hash)
      pending = { hash, id: randomUUID() }
      return { id: pending.id, suffix: key.slice(-4) }
    },
    async confirm(id: string): Promise<JeonbukCredits> {
      if (!pending || pending.id !== id) {
        return { status: 'invalid' }
      }
      const { hash } = pending
      pending = undefined
      // Clicking the confirmation can itself focus the window. Supersede the focus read.
      const at = ++revision
      saving = true
      try {
        const current = await read().catch(() => '')
        if (at !== revision || fingerprint(current) !== hash) {
          return { status: 'invalid' }
        }
        const state = await save(current.trim())
        await clearSavedCopy(state, current, read, clear, () => !closed)
        return state
      } finally {
        saving = false
      }
    },
    close() {
      closed = true
      revision++
      offered.clear()
      pending = undefined
    }
  }
}
