import { schoolWorkroom as workroomRoot } from './workroom-root.mjs'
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
    throw new Error(
      '작업실에 폴더를 만들 수 없어요. 프로그램 옆에 파일을 저장할 수 있는지 확인해 주세요.'
    )
  }
}

export async function prepareRoom(workspaces, folders) {
  const room = workroomRoot()
  if (!room || workspaces.nativeWorkspace) {
    throw new Error('프로그램 옆의 작업실을 확인할 수 없어요. 작업실 폴더가 있는지 확인해 주세요.')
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

export async function changeRoom(workspaces, folders, input) {
  const room = await prepareRoom(workspaces, folders)
  const { catalog, tickets } = workspaces
  const path = child(room, input.name)
  if (input.name === intakeName) {
    throw new Error('정리할 파일은 비서가 쓰는 폴더입니다. 다른 이름을 적어 주세요.')
  }
  if (input.action === 'createFolder') {
    catalog.candidate(path)
    create(path)
    try {
      return await workspaces.candidate(path)
    } catch (error) {
      try {
        rmdirSync(path)
      } catch {
        /* Keep any files added after creation. */
      }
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
  await folders.verify(row.root)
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
  try {
    renameSync(row.root, path)
  } catch {
    throw new Error('폴더 이름을 바꾸지 못했습니다. 사용 중인 파일을 닫아 주세요.')
  }
  try {
    catalog.save({
      ...catalog.data,
      folders: catalog.data.folders.map((item) =>
        item === row ? { ...row, name: input.name, root: path } : item
      )
    })
  } catch {
    if (!occupied(row.root)) {
      renameSync(path, row.root)
    }
    throw new Error('새 폴더 이름을 기록하지 못했습니다. 작업실의 폴더를 확인해 주세요.')
  }
}
