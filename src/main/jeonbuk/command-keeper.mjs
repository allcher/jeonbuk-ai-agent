import { join } from 'node:path'
import { commandRoot, pendingCommands, planOverwriteBackup } from './command-backup.mjs'

const lost = '되돌릴 수 없습니다.'

export async function permitChange(
  { teacher, catalog, commands, approve, signal },
  request,
  change,
  alive
) {
  const always = catalog.data.askChanges
  const replace = teacher && request.action === 'replace'
  const empty = replace && !change.after.trim()
  const overwrite =
    replace && !always
      ? await commands?.checkOverwrites?.(
          [join(change.root, ...change.category, change.name)],
          empty
        )
      : undefined
  if (overwrite === 'deny') {
    return false
  }
  const mustAsk = always || (teacher && (request.action === 'delete' || empty))
  if (mustAsk && overwrite !== 'confirmed' && !(await approve?.(request, signal))) {
    return false
  }
  if (!alive()) {
    throw new Error('대화 연결이 끊겨 작업을 중단했습니다.')
  }
  return true
}

// Keeps the originals an approved command overwrites, and closes the record once the command is over.
export function createCommandKeeper({ profile, folders, filesChanged }) {
  const open = new Map()
  // Taken now, so a command of this run is never mistaken for one a crash left behind.
  const left = pendingCommands(profile)

  async function settle(id, options) {
    const root = commandRoot(profile, id)
    const state = root ? await folders.run(root, 'commandSettle', [id, options]) : 'same'
    if (state === 'changed') {
      filesChanged?.()
    }
    return state
  }
  async function close(key, sure) {
    const id = open.get(key)
    if (!id) {
      return
    }
    try {
      if ((await settle(id, { sure })) !== 'waiting') {
        open.delete(key)
      }
    } catch (error) {
      console.warn('[school] the record of an overwriting command is checked again later', error)
    }
  }
  return {
    /** What to keep and what to tell the teacher before asking. `refusal` means it must not run. */
    async plan({ targets, wide, outside, loose }, scope, signal) {
      const notes = []
      let plan
      if (targets.length) {
        plan = await planOverwriteBackup(targets, scope, folders, signal)
        if (plan.warning) {
          const [why] = plan.warning.split(' 지우면')
          if (!wide) {
            return { refusal: `${why} 원본을 지키려고 덮어쓰기를 멈췄습니다.` }
          }
          notes.push(`${why} 덮어쓰면 ${lost}`)
          plan = undefined
        } else if (plan.paths.length) {
          const [first] = plan.paths
          notes.push(
            plan.paths.length === 1
              ? `‘${first.split(/[\\/]/).at(-1)}’의 원본을 먼저 보관합니다.`
              : `파일 ${plan.paths.length}개의 원본을 먼저 보관합니다.`
          )
        } else {
          plan = undefined
        }
      }
      if (outside) {
        notes.push(`작업 폴더 밖이나 연결된 곳의 파일은 덮어쓰면 ${lost}`)
      }
      if (loose) {
        notes.push(`${plan ? '그 밖에 바뀐' : '이 명령으로 바뀐'} 파일은 ${lost}`)
      }
      return { plan, note: notes.join(' ') }
    },
    /** `turn` is over when the conversation's answer is; a command that failed to start ends there. */
    async keep(key, plan, turn, signal) {
      const id = await folders.run(plan.root, 'commandStore', [plan], signal)
      if (id) {
        open.set(key, id)
        const ended = async () => {
          for (const waiting of open.keys()) {
            await close(waiting, false)
          }
        }
        if (turn.aborted) {
          await ended()
        } else {
          turn.addEventListener('abort', () => void ended(), { once: true })
        }
      }
      return !!id
    },
    finished: (key) => close(key, true),
    async settleLeft() {
      for (const id of left) {
        await settle(id, { sure: true, seen: false }).catch((error) =>
          console.warn('[school] an interrupted overwrite is checked again later', error)
        )
      }
    }
  }
}
