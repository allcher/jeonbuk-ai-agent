import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { closeSync, lstatSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { intakeName } from './catalog.mjs'
import { workroomProfiles } from './workroom-profiles.mjs'
import { check, requireSafe } from './folder.mjs'
import { moveRecords, owns } from './folder-records.mjs'
import { MissingFolder, systemRoot } from './locations.mjs'
import { identity, roomMember } from './workroom.mjs'
import { workroomMarker } from './workroom-root.mjs'

export class MissingDrive extends Error {}
const uncertain =
  '쓰던 작업실인지 확인하지 못했습니다. 앞에서 쓰던 작업실 폴더를 직접 고르거나 새로 시작해 주세요.'
const same = (a, b) =>
  typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase()

// Only a missing path on a verified local drive can mean a move.
async function existing(path, verify) {
  try {
    return await verify(path)
  } catch (error) {
    if (!(error instanceof MissingFolder)) {
      throw error
    }
  }
}

function readMark(file) {
  if (!check(file, false, true)) {
    return
  }
  requireSafe(lstatSync(file).size === 36, uncertain)
  const mark = readFileSync(file, 'utf8')
  requireSafe(/^[0-9a-f-]{36}$/.test(mark), uncertain)
  return mark
}

async function rememberRoom(root, file, mark) {
  const room = { root, identity: identity(root), mark }
  try {
    if (mark) {
      closeSync(openSync(file, 'r+'))
    } else {
      const id = randomUUID()
      writeFileSync(file, id, { flag: 'wx', flush: true })
      room.mark = id
    }
  } catch (error) {
    if (!['EACCES', 'EPERM', 'EROFS'].includes(error.code)) {
      throw error
    }
    return { room, readOnly: true }
  }
  const windows = systemRoot()
  if (process.platform === 'win32' && windows) {
    const attrib = join(windows, 'System32', 'attrib.exe')
    // Updating only the attribute preserves an older marker and works on an already hidden file.
    await promisify(execFile)(attrib, ['+H', file], { windowsHide: true, timeout: 3000 }).catch(
      () => {}
    )
  }
  return { room }
}

function relocate(catalog, from, room) {
  const { profile, data } = catalog
  const members = new Set([join(from, intakeName)])
  function follow(path) {
    if (!roomMember(path, from)) {
      return path
    }
    requireSafe(resolve(path) === path, uncertain)
    members.add(path)
    return join(room.root, basename(path))
  }
  const folders = data.folders.map((row) => ({ ...row, root: follow(row.root) }))
  const moving = data.moving?.map((move) => ({
    ...move,
    from: follow(move.from),
    to: follow(move.to)
  }))
  // Move records first. A restart before the atomic catalog save repeats this safely.
  moveRecords(profile, from, room.root, undefined, Infinity, [...members])
  catalog.save({ ...data, workroom: room, intake: follow(data.intake), folders, moving })
}

async function source(data, launch, verify) {
  const from =
    data.workroom?.root ?? (typeof data.intake === 'string' ? dirname(data.intake) : launch)
  try {
    requireSafe(basename(from) === '작업실' && resolve(from) === from, uncertain)
    requireSafe(!data.intake || same(data.intake, join(from, intakeName)), uncertain)
    return { from, previous: await existing(from, verify) }
  } catch (error) {
    return { from, blocked: !(error instanceof MissingDrive), unavailable: true }
  }
}

async function identify(catalog, origin, root, mark, registered, verify, launch) {
  const { data, profile } = catalog
  const { from, previous } = origin
  const saved = data.workroom
  if (saved) {
    return mark ? saved.mark === mark : saved.identity === identity(root)
  }
  // Only an in-place upgrade can rely on the verified legacy intake alone.
  if (!data.intake || !(await existing(join(root, intakeName), verify))) {
    return false
  }
  if (!mark && same(from, launch) && same(root, launch)) {
    return true
  }
  const listed = (row, path) =>
    previous &&
    same(root, previous) &&
    row &&
    registered.some(
      ({ id, folderPath }) => id === `school-room-${row.id}` && same(folderPath, path)
    )
  if (listed(data.assistant, data.intake)) {
    return true
  }
  for (const row of data.folders) {
    if (roomMember(row.root, from)) {
      const path = await existing(join(root, basename(row.root)), verify)
      if (path && (listed(row, row.root) || owns(profile, row.root, { root: path }, true))) {
        return true
      }
    }
  }
  return false
}

const marker = (root) => join(root, workroomMarker)

async function candidate(catalog, origin, path, registered, verify, launch) {
  const root = await verify(path)
  requireSafe(basename(root) === '작업실', uncertain)
  const mark = readMark(marker(root))
  const initial = launch && !catalog.data.workroom && !catalog.data.intake
  if (initial || (await identify(catalog, origin, root, mark, registered, verify, launch))) {
    return { root, mark }
  }
}

function finish(catalog, launch, root, moved, readOnly) {
  const label = readOnly
    ? '읽기 전용 작업실'
    : moved
      ? '옮긴 작업실'
      : same(launch, root)
        ? undefined
        : '앞 작업실을 이어 씁니다'
  const parent = basename(dirname(root))
  const notice = label ? { text: parent ? `${label} · ${parent}` : label, path: root } : undefined
  return { root, records: catalog.profile, notice }
}

async function returnedRoom(profiles, launch, verify, registered) {
  const root = await verify(launch)
  requireSafe(basename(root) === '작업실', uncertain)
  const mark = readMark(marker(root))
  if (mark && mark === profiles.current.data.workroom?.mark) {
    return
  }
  for (const id of profiles.archived) {
    const catalog = profiles.open(id)
    const saved = catalog.data.workroom
    const path = saved?.root ?? (catalog.data.intake && dirname(catalog.data.intake))
    const moved = !same(path, root)
    if (moved && (!mark || mark !== saved?.mark)) {
      continue
    }
    const origin = await source(catalog.data, root, verify)
    if (origin.blocked) {
      continue
    }
    // A recreated directory at the old path need not be the old room.
    if (moved && origin.previous && readMark(marker(origin.previous)) === mark) {
      continue
    }
    if (await identify(catalog, origin, root, mark, registered, verify)) {
      return { catalog, id, origin, match: { root, mark } }
    }
  }
}

export async function resumeWorkroom(profile, launch, verify, registered = [], choice) {
  const profiles = workroomProfiles(profile)
  let catalog = profiles.current
  let origin = await source(catalog.data, launch, verify)
  const recovery = (issue = uncertain) => ({
    recovery: { from: origin.from, blocked: !!origin.blocked, issue }
  })
  if (choice?.action === 'new') {
    const root = await verify(launch)
    requireSafe(basename(root) === '작업실', uncertain)
    const file = marker(root)
    const { room, readOnly } = await rememberRoom(root, file, readMark(file))
    return finish(profiles.start(room), launch, root, false, readOnly)
  }
  if (origin.blocked) {
    return recovery('이 위치는 작업실로 쓸 수 없습니다. 새로 시작하거나 닫아 주세요.')
  }
  const picked = choice?.action === 'pick'
  let match
  let archived
  if (!picked && profiles.archived.length) {
    const found = await returnedRoom(profiles, launch, verify, registered).catch(() => undefined)
    if (found) {
      catalog = found.catalog
      origin = found.origin
      archived = found.id
      match = found.match
    }
  }
  if (!match && origin.unavailable && !picked) {
    return recovery('드라이브를 다시 연결한 뒤 앞 작업실 폴더를 골라 주세요.')
  }
  if (!match) {
    try {
      match = await candidate(
        catalog,
        origin,
        picked ? choice.path : (origin.previous ?? launch),
        registered,
        verify,
        picked ? undefined : launch
      )
    } catch {
      return recovery()
    }
  }
  if (!match) {
    return recovery()
  }
  const { root, mark } = match
  const { room, readOnly } = await rememberRoom(root, marker(root), mark)
  const moved = !same(root, origin.from)
  if (moved) {
    relocate(catalog, origin.from, room)
  } else if (JSON.stringify(catalog.data.workroom) !== JSON.stringify(room)) {
    catalog.save({ ...catalog.data, workroom: room })
  }
  if (archived) {
    profiles.activate(archived)
  }
  return finish(catalog, launch, root, moved, readOnly)
}
