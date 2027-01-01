import { randomUUID } from 'node:crypto'
import { readdirSync, writeFileSync, renameSync } from 'node:fs'
import { basename, join } from 'node:path'
import { assignedFolders } from './activity.mjs'
import { check, requireSafe } from './folder.mjs'
import { changeRoom, identity, onTeam, roomMember } from './workroom.mjs'

export function publishMap(catalog, profile, lookup) {
  catalog.mentionsFile = (row, text) => {
    try {
      return [catalog.data.intake, row.root].some((root) => {
        if (!roomMember(root)) {
          return false
        }
        check(root, true)
        return readdirSync(root, { withFileTypes: true }).some(
          (entry) => entry.isFile() && text.toLowerCase().includes(entry.name.toLowerCase())
        )
      })
    } catch {
      return true
    }
  }
  for (const row of catalog.data.folders.filter(onTeam)) {
    if (row.introduction) {
      row.introduction = catalog.description(row, row.introduction)
    }
  }
  let previous
  catalog.publishMap = () => {
    try {
      const assistant = catalog.data.assistant
      const home = assistant && lookup(assistant.botId)?.folder
      if (
        !home ||
        basename(home) !== home ||
        home === '.' ||
        home === '..' ||
        /[\\/:]/.test(home)
      ) {
        return
      }
      const text = `${assignedFolders(catalog)}\n`
      const dir = join(profile, 'bots', home)
      const file = join(dir, '봇 지도.md')
      if (previous?.file === file && previous.text === text) {
        return
      }
      check(dir, true)
      check(file, false, true)
      const tmp = `${file}.${randomUUID()}`
      writeFileSync(tmp, text, { flag: 'wx', flush: true })
      renameSync(tmp, file)
      previous = { file, text }
    } catch {
      console.warn('봇 지도 파일을 저장하지 못했습니다. 봇 목록에서 다시 만듭니다.')
    }
  }
  catalog.publishMap()
}

const key = (name) =>
  name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')

export function folderMaker(workspaces, folders, bots, filesChanged) {
  const { catalog } = workspaces
  let last = Promise.resolve()
  async function make(turn, { name, introduction, difference }, verify) {
    verify()
    requireSafe(
      bots && typeof name === 'string' && key(name),
      '맡길 일에 맞는 폴더 이름을 적어 주세요.'
    )
    requireSafe(!/[\\/]/.test(name), '폴더 이름에서 경로를 빼 주세요.')
    const label = key(name)
    const similar = catalog.data.folders.filter(onTeam).filter((row) => {
      const other = key(row.name)
      return other && (label.includes(other) || other.includes(label))
    })
    if (similar.length) {
      const same = similar.find((row) => key(row.name) === label)
      const overlap = similar.map((row) => row.id).join(',')
      turn.offered ??= new Map()
      if (
        same ||
        turn.offered.get(name) !== overlap ||
        typeof difference !== 'string' ||
        !difference.trim()
      ) {
        turn.offered.set(name, overlap)
        return {
          created: false,
          recipient: (same ?? similar[0]).name,
          similar: similar.map((row) => row.name),
          notice: same
            ? '같은 이름의 봇에게 맡기세요.'
            : '같은 일이면 이 봇에게 맡기세요. 다른 일이면 difference에 차이를 적어 다시 부르세요.'
        }
      }
      turn.offered.delete(name)
    }
    turn.created ??= []
    if (turn.created.length >= 6) {
      return {
        created: false,
        limit: true,
        notice: '이번에 여섯 개를 만들었습니다. 더 만들지 선생님께 물어보세요.'
      }
    }
    const pending = new Map()
    const folder = await changeRoom(workspaces, folders, { action: 'createFolder', name }, pending)
    const original = identity(folder.root)
    let bot, row
    try {
      verify()
      bot = await bots.create(folder.name)
      turn.batchId ??= `folders:${randomUUID()}`
      row = await workspaces.attach(
        folder.root,
        bot.id,
        introduction,
        () => {
          verify()
          requireSafe(
            original && identity(folder.root) === original,
            '폴더가 달라져 만들기를 멈췄습니다.'
          )
        },
        { id: turn.batchId, original, at: new Date().toISOString(), contact: 'none' }
      )
      bots.changed?.({ rows: catalog.rows(), intake: catalog.data.intake })
      turn.created.push({ id: row.id, botId: row.botId, original })
    } catch (error) {
      try {
        if (row) {
          workspaces.remove(row.id)
        }
        if (bot) {
          await bots.remove(bot.id)
        }
      } finally {
        pending.get(folder.root)?.discard()
      }
      throw error
    }
    if (!turn.arranging) {
      filesChanged()
    }
    return {
      created: true,
      recipient: row.name,
      notice: '새 폴더와 봇을 만들었습니다. 지금 이 봇에게 맡기고 결과에 한 줄로 알리세요.'
    }
  }
  return (...args) => {
    const result = last.then(() => make(...args))
    last = result.catch(() => {})
    return result
  }
}
