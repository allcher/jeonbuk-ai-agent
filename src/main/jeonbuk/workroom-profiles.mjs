import { randomUUID } from 'node:crypto'
import { mkdirSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { FolderCatalog, intakeName } from './catalog.mjs'
import { check, read, requireSafe, save } from './folder.mjs'
import { onTeam, workroomRoot } from './workroom.mjs'

function retryLater() {
  console.warn('작업실의 봇 목록을 모두 확인하지 못했습니다. 다음에 다시 확인합니다.')
}

// Called once before the first desk snapshot, never from a partial renderer list.
export async function restoreRoomBots(profile, rooms, folders, bots, lookup) {
  if (!bots?.list) {
    return
  }
  try {
    await rooms.settled
    const all = await bots.list()
    requireSafe(Array.isArray(all))
    await reconcile(profile, rooms, folders, bots, lookup, all)
  } catch {
    retryLater()
  }
}

async function reconcile(profile, rooms, folders, bots, lookup, all) {
  const { catalog } = rooms
  const byId = new Map(all.map((bot) => [bot.id, bot]))
  const rows = catalog.rows().filter(onTeam)
  const missing = rows.some((row) => !byId.has(row.botId))
  let changed = false
  async function restore(row) {
    const bot = byId.get(row.botId)
    if (bot) {
      if (lookup(bot.id)) {
        changed = (await bots.ensureHome(bot)) || changed
      }
      return
    }
    const assistant = row.role === 'assistant'
    let shared
    if (assistant) {
      const { archived, open } = workroomProfiles(profile)
      for (const id of archived) {
        const other = open(id).data.assistant
        if (other?.id === row.id && lookup(other.botId)?.agent === 'opencode') {
          shared = lookup(other.botId)
          break
        }
      }
      catalog.checkAssistant(row.name)
    } else {
      if (!check(row.root, true, true)) {
        return
      }
      await folders.verify(row.root)
      catalog.checkName(row.name, row.botId)
    }
    const replacement = shared ?? (await bots.create(row.name, assistant))
    const next = { ...row, botId: replacement.id }
    const { data } = catalog
    catalog.save(
      assistant
        ? { ...data, assistant: next }
        : {
            ...data,
            folders: data.folders.map((item) => (item === row ? next : item))
          }
    )
    changed = true
  }

  for (const row of rows) {
    await restore(row).catch(retryLater)
  }
  if (!all.length || missing) {
    const root = await folders.verify(workroomRoot())
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === intakeName) {
        continue
      }
      const path = join(root, entry.name)
      if (catalog.data.folders.some((item) => !relative(path, item.root))) {
        continue
      }
      const candidate = await rooms.candidate(path).catch(() => null)
      if (!candidate) {
        continue
      }
      try {
        const bot = await bots.create(candidate.name)
        catalog.attach(candidate.root, bot)
        changed = true
      } catch {
        retryLater()
      }
    }
  }
  if (changed) {
    bots.changed?.({ rows: catalog.rows(), intake: catalog.data.intake })
    catalog.publishMap?.()
  }
}

// The index is already committed. Repeating both passes repairs an interrupted switch.
export async function syncRoomBots(profile, lookup, rename) {
  const { current, archived, open } = workroomProfiles(profile)
  if (!archived.length) {
    return
  }
  async function match(id, name) {
    const bot = lookup(id)
    if (bot?.agent === 'opencode' && bot.name !== name) {
      await rename(id, name)
    }
  }
  for (const id of archived) {
    for (const row of open(id).data.folders) {
      if (!current.byBot(row.botId)) {
        // A colon cannot be in a workroom folder name.
        await match(row.botId, `보관:${row.id}`)
      }
    }
  }
  for (const row of current.rows()) {
    await match(row.botId, row.name)
  }
}

// The first room stays in place. Only the index changes when switching rooms.
export function workroomProfiles(profile) {
  const index = join(profile, 'school-workrooms.json')
  const ids = check(index, false, true) ? read(index) : ['original']
  requireSafe(Array.isArray(ids) && ids.length && new Set(ids).size === ids.length)
  function open(id) {
    if (id === 'original') {
      return new FolderCatalog(profile)
    }
    requireSafe(typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id))
    const path = join(profile, `school-room-${id}`)
    check(path, true)
    check(join(path, 'school-catalog.json'), false)
    return new FolderCatalog(path)
  }
  const current = open(ids[0])
  function activate(id) {
    if (ids[0] !== id) {
      save(index, [id, ...ids.filter((item) => item !== id)])
    }
  }
  function start(room) {
    const id = randomUUID()
    const path = join(profile, `school-room-${id}`)
    mkdirSync(path)
    const { assistant, named, askChanges } = current.data
    const catalog = new FolderCatalog(path)
    catalog.save({ folders: [], assistant, named, askChanges, workroom: room })
    activate(id)
    return catalog
  }
  return { current, archived: ids.slice(1), open, activate, start }
}
