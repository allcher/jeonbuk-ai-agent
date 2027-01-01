import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { FolderCatalog } from './catalog.mjs'
import { check, read, requireSafe, save } from './folder.mjs'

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
