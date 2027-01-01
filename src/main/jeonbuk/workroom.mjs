import { schoolWorkroom as workroomRoot } from './workroom-root.mjs'
import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, renameSync, rmdirSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { intakeName } from './catalog.mjs'

function same(a, b) {
  return a.toLowerCase() === b.toLowerCase()
}

export { workroomRoot }

export function roomMember(root, room = workroomRoot()) {
  return (
    !!room && typeof root === 'string' && isAbsolute(root) && same(dirname(resolve(root)), room)
  )
}

export function onTeam(row) {
  return row.role !== 'folder' || !workroomRoot() || roomMember(row.root)
}

function child(room, name) {
  if (
    typeof name !== 'string' ||
    !name ||
    name.trim() !== name ||
    name.length > 60 ||
    /^[.= ]|[. ]$|[<>:"/\\|?*]|^(con|prn|aux|nul|com[1-9]|lpt[1-9])([. ]|$)/i.test(name) ||
    /[\p{Cc}\p{Cf}]/u.test(name)
  ) {
    throw new Error('폴더 이름은 1~60자로 적고 경로나 특수문자는 빼 주세요.')
  }
  const path = join(room, name)
  if (!roomMember(path, room) || basename(path) !== name) {
    throw new Error('작업실 안에 폴더 한 개만 만들 수 있습니다.')
  }
  return path
}

function occupied(path) {
  return !!lstatSync(path, { throwIfNoEntry: false })
}

function create(path) {
  try {
    mkdirSync(path)
  } catch (error) {
    if (error.code === 'EEXIST') {
      throw new Error('같은 이름의 폴더나 파일이 있어요. 다른 이름을 적어 주세요.')
    }
    throw new Error('작업실에 폴더를 만들 수 없어요. 작업실에 쓰기 권한이 있는지 확인해 주세요.')
  }
}

/** The folder itself, whatever it is called now. */
export function identity(dir) {
  const stat = lstatSync(dir, { bigint: true, throwIfNoEntry: false })
  return stat && [stat.dev, stat.ino, stat.birthtimeNs].join(':')
}

// A rename is written in the list before it starts and stays there until its records have followed.
function keepMove(catalog, move, rest = {}) {
  const others = (catalog.data.moving ?? []).filter((item) => item.key !== move.key)
  catalog.save({ ...catalog.data, ...rest, moving: [...others, move] })
}
function endMove(catalog, move) {
  const others = (catalog.data.moving ?? []).filter((item) => item.key !== move.key)
  catalog.save({ ...catalog.data, moving: others.length ? others : undefined })
}
function followFolder(catalog, move) {
  keepMove(
    catalog,
    { ...move, moved: true },
    {
      folders: catalog.data.folders.map((item) =>
        item.id === move.id && item.root === move.from
          ? { ...item, name: move.name, root: move.to }
          : item
      )
    }
  )
}
async function followRecords(catalog, folders, room, move) {
  await folders.run(room, 'moveRecords', [move.from, move.to, move.name])
  endMove(catalog, move)
}

/** Finishes renames the app was closed in the middle of, then links what older versions left. */
export async function settleRecords(catalog, folders) {
  const room = workroomRoot()
  if (!room || !catalog.data.folders.length) {
    return
  }
  for (const move of catalog.data.moving ?? []) {
    if (!move.moved) {
      if (identity(move.to) === move.identity) {
        followFolder(catalog, move)
      } else {
        // Not renamed yet. A folder that is nowhere now is asked about again at the next start.
        if (identity(move.from) === move.identity) {
          endMove(catalog, move)
        }
        continue
      }
    }
    await followRecords(catalog, folders, room, move)
  }
  const rows = catalog.data.folders.filter((row) => roomMember(row.root, room))
  await folders.run(room, 'adoptRecords', [rows])
}

export async function prepareRoom(workspaces, folders) {
  const room = workroomRoot()
  if (!room || workspaces.nativeWorkspace) {
    throw new Error('작업실을 찾지 못했어요. 폴더 위치와 드라이브 연결을 확인해 주세요.')
  }
  const verified = await folders.verify(room)
  const { catalog } = workspaces
  if (!catalog.data.intake) {
    const intake = child(verified, intakeName)
    catalog.checkRoot(intake)
    if (!occupied(intake)) {
      create(intake)
    }
    const root = await folders.verify(intake)
    if (!catalog.data.intake) {
      catalog.setIntake(root)
    }
  }
  return verified
}

function discardEmpty(catalog, path, created) {
  try {
    catalog.checkRoot(path)
    if (created && roomMember(path) && identity(path) === created) {
      rmdirSync(path)
    }
  } catch {
    // Only the original, still empty, unregistered directory can be removed.
  }
}

export async function changeRoom(workspaces, folders, input, pending) {
  const room = await prepareRoom(workspaces, folders)
  const { catalog, tickets } = workspaces
  const path = child(room, input.name)
  if (input.name === intakeName) {
    throw new Error('정리할 파일은 만능봇이 쓰는 폴더입니다. 다른 이름을 적어 주세요.')
  }
  if (input.action === 'createFolder') {
    if (catalog.data.folders.some((row) => same(row.name, input.name))) {
      throw new Error('같은 이름의 폴더봇이 있습니다. 다른 이름을 적어 주세요.')
    }
    catalog.candidate(path)
    if (!occupied(path)) {
      await folders.run(room, 'setAside', [path])
      catalog.candidate(path)
    }
    create(path)
    const created = identity(path)
    try {
      const candidate = await workspaces.candidate(path)
      const creation = randomUUID()
      pending.set(path, { creation, discard: () => discardEmpty(catalog, path, created) })
      return { ...candidate, creation }
    } catch (error) {
      discardEmpty(catalog, path, created)
      throw error
    }
  }
  const row = workspaces.binding(input.id)
  if (row.role !== 'folder' || !roomMember(row.root, room)) {
    throw new Error('작업실 밖의 폴더는 이름을 바꾸지 않습니다.')
  }
  if (row.name === input.name) {
    return
  }
  function checkFree() {
    if (
      workspaces.binding(input.id) !== row ||
      tickets.busy(row.botId) ||
      tickets.busy(catalog.data.assistant?.botId)
    ) {
      throw new Error('봇의 일이 끝나면 다시 시도해 주세요.')
    }
    catalog.checkName(input.name, row.botId)
    catalog.checkRoot(path)
    if (occupied(path)) {
      throw new Error('같은 이름의 폴더나 파일이 있어요. 다른 이름을 적어 주세요.')
    }
  }
  await folders.verify(row.root)
  checkFree()
  await folders.run(room, 'setAside', [path])
  checkFree()
  const move = {
    key: randomUUID(),
    id: row.id,
    from: row.root,
    to: path,
    name: input.name,
    identity: identity(row.root)
  }
  keepMove(catalog, move)
  try {
    renameSync(row.root, path)
  } catch {
    endMove(catalog, move)
    throw new Error('폴더 이름을 바꾸지 못했습니다. 사용 중인 파일을 닫아 주세요.')
  }
  try {
    followFolder(catalog, move)
  } catch {
    if (!occupied(row.root)) {
      renameSync(path, row.root)
      endMove(catalog, move)
    }
    throw new Error('새 폴더 이름을 기록하지 못했습니다. 작업실의 폴더를 확인해 주세요.')
  }
  try {
    await followRecords(catalog, folders, room, move)
  } catch (error) {
    // The folder is renamed; the list keeps this move, so the next start brings the records along.
    console.warn('[school] undo records will follow the renamed folder later', error)
  }
}
