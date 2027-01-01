import { extname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { lstatSync, readdirSync, unlinkSync } from 'node:fs'
import {
  activeEdits,
  editHistory,
  folder,
  keepOriginal,
  restoreOriginal,
  backupFile,
  read,
  save,
  requireSafe,
  movablePath,
  digest,
  transfer,
  check
} from './folder.mjs'
import { explain } from './locations.mjs'
import { roomMember } from './workroom.mjs'

export function journal(profile) {
  return join(profile, 'school-sorting.json')
}
function summarize(batch) {
  return {
    id: batch.id,
    at: batch.at,
    workroom: batch.workroom,
    counts: batch.counts,
    remaining: batch.remaining ?? 0,
    files: batch.files.map(
      ({ name, savedAs, location, reason, restored, issue, uncertain, suggestion }) => ({
        name,
        savedAs,
        suggestion,
        location,
        reason,
        restored,
        uncertain,
        issue
      })
    ),
    undoable: batch.files.some((f) => f.location && !f.restored)
  }
}
export function report(profile) {
  const batches = read(journal(profile)) ?? []
  const ready = batches.findLast((batch) => batch.complete)
  return ready ? summarize(ready) : undefined
}
export function sortingRoot(profile, id) {
  const batches = read(journal(profile)) ?? []
  return (id ? batches.find((batch) => batch.id === id) : batches.at(-1))?.root
}
function checkBatch(batch, targets, stopped) {
  if (!batch.workroom || !roomMember(batch.root)) {
    return
  }
  const counts = { before: batch.files.length, after: 0, same: 0 }
  delete batch.counts
  let entries
  for (const file of batch.files) {
    if (stopped && Atomics.load(stopped, 0)) {
      return
    }
    try {
      entries ??= new Set(
        readdirSync(folder(batch.root), { withFileTypes: true })
          .filter((entry) => entry.isFile())
          .map((entry) => entry.name)
      )
      const atHome = entries.has(file.name)
      if (atHome) {
        counts.after++
      }
      if (!file.hash) {
        continue
      }
      let current = movablePath(batch.root, [], file.name)
      if (file.location && !file.restored) {
        if (!roomMember(file.destination) || !targets.some((t) => t.root === file.destination)) {
          continue
        }
        current = movablePath(file.destination, file.parts, file.savedAs ?? file.name)
        if (!check(current, false, true)) {
          continue
        }
        counts.after++
      } else if (!atHome) {
        continue
      }
      if (digest(current) === file.hash) {
        counts.same++
      }
    } catch {
      // 확인하지 못한 파일은 일치한 수에 넣지 않는다.
    }
  }
  batch.counts = counts
}
function freeName(root, name) {
  const ext = extname(name)
  const stem = name.slice(0, -ext.length)
  for (let i = 1; i <= 10000; i++) {
    const suffix = i === 1 ? ext : ` (${i})${ext}`
    const base = stem.slice(0, 150 - suffix.length).replace(/[\uD800-\uDBFF]$/, '')
    const candidate = base + suffix
    if (!lstatSync(movablePath(root, [], candidate), { throwIfNoEntry: false })) {
      return candidate
    }
  }
  throw new Error('같은 이름이 너무 많아요.')
}
function move(source, target, hash, stopped) {
  requireSafe(!Atomics.load(stopped, 0), '목록이 바뀌었습니다. 다시 확인해 주세요.')
  transfer(source, target, hash)
}
export function scanFiles(files, skip = []) {
  const last = report(files.profile)
  const seen =
    last?.remaining && sortingRoot(files.profile, last.id) === files.root()
      ? last.files.map((item) => item.name)
      : []
  seen.push(...skip)
  return { ...files.inspect([], true, seen), previous: last?.id }
}
export async function arrange(files, scan, choices, targets, verify, stopped) {
  const { remaining, previous, answer, workroom } = scan
  const root = files.root()
  const file = journal(files.profile)
  const batches = read(file) ?? []
  const last = batches.at(-1)
  requireSafe(last?.id === previous, '정리 결과가 바뀌었습니다. 다시 확인해 주세요.')
  if (workroom) {
    requireSafe(roomMember(root), '작업실 안의 정리할 파일 폴더를 확인해 주세요.')
  }
  if (answer) {
    requireSafe(
      workroom && last?.workroom && last.complete && last.root === root && !last.undone,
      '정리 기록이 바뀌었어요. 다시 확인해 주세요.'
    )
  }
  const inspected = answer
    ? last.files.filter((item) => item.hash && item.uncertain && !item.location)
    : scan.files
  requireSafe(
    Array.isArray(choices) &&
      choices.length <= 40 &&
      choices.every(
        (choice) =>
          typeof choice?.name === 'string' &&
          typeof choice.reason === 'string' &&
          choice.reason.trim() &&
          choice.reason.length <= 160 &&
          inspected.some((item) => item.name === choice.name)
      ),
    '읽은 파일 이름과 정리할 까닭을 확인해 주세요.'
  )
  requireSafe(
    new Set(choices.map((c) => c.name)).size === choices.length,
    '같은 파일을 두 번 지정할 수 없습니다.'
  )
  const fresh = answer
    ? inspected.filter((item) => choices.some((choice) => choice.name === item.name))
    : inspected.map(({ name, hash, reason }) => ({
        name,
        hash,
        reason:
          workroom && !hash
            ? name.includes('~')
              ? '이름에서 물결표를 빼 주세요'
              : '원본을 확인할 수 없어요'
            : (reason ?? '분류를 정하지 못했습니다.')
      }))
  const batch = answer
    ? last
    : {
        id: scan.batchId ?? randomUUID(),
        root,
        workroom,
        at: new Date().toISOString(),
        remaining,
        files: fresh
      }
  if (!answer) {
    if (last?.remaining && last.root === root && !!last.workroom === !!workroom && !last.undone) {
      batch.files = [...last.files, ...fresh]
      batches.pop()
    }
    batches.push(batch)
  }
  batch.complete = false
  save(file, batches)
  for (const item of fresh) {
    if (!item.hash) {
      continue
    }
    const decision = choices.find((c) => c.name === item.name)
    if (!decision) {
      item.uncertain = true
      continue
    }
    item.reason = decision.reason
    if (answer) {
      delete item.uncertain
      delete item.suggestion
    }
    if (!decision.recipient) {
      if (!answer) {
        item.uncertain = true
        item.suggestion = decision.suggestion
      }
      continue
    }
    const row = targets.find((t) => t.name === decision.recipient)
    try {
      requireSafe(row, '그 폴더를 추가하면 할 수 있습니다.')
      const to = await verify(row.root)
      const source = files.root()
      requireSafe(source === root && (!workroom || (roomMember(to) && to !== root)))
      const name = workroom ? freeName(to, item.name) : item.name
      const target = movablePath(to, [], name)
      requireSafe(!check(target, false, true), '같은 이름이 있어 그대로 두었습니다.')
      if (name !== item.name) {
        item.savedAs = name
      }
      item.destination = to
      item.parts = []
      item.label = row.name
      const id = randomUUID()
      keepOriginal(files.profile, id, movablePath(source, [], item.name), item.hash)
      item.backup = id
      save(file, batches)
      move(movablePath(source, [], item.name), target, item.hash, stopped)
      item.location = row.name
    } catch (error) {
      delete item.destination
      delete item.savedAs
      item.reason = workroom ? movementIssue(error) : explain(error)
      if (item.backup) {
        const src = movablePath(files.root(), [], item.name)
        const backup = backupFile(files.profile, item.backup)
        if (
          check(backup, false, true) &&
          check(src, false, true) &&
          digest(src) === item.hash &&
          digest(backup, true) === item.hash
        ) {
          unlinkSync(backup)
        }
        delete item.backup
      }
    }
    save(file, batches)
  }
  checkBatch(batch, targets, stopped)
  batch.complete = true
  save(file, batches)
  return summarize(workroom ? batch : { ...batch, files: fresh })
}
function movementIssue(error) {
  const reason = explain(error)
  if (/달라|바뀌/.test(reason)) {
    return '파일이 바뀌어 그대로 뒀어요'
  }
  if (/공간|보관/.test(reason)) {
    return '원본 보관 공간을 확인해 주세요'
  }
  if (/같은 이름/.test(reason)) {
    return '옮길 자리에 같은 이름이 있어 그대로 두었어요'
  }
  if (/열려/.test(reason)) {
    return '다른 곳에서 열려 있어요'
  }
  return '파일이나 폴더를 확인해 주세요'
}
export async function recover(files, targets, verify) {
  const file = journal(files.profile)
  const batches = read(file) ?? []
  const batch = batches.at(-1)
  if (!batch || batch.complete) {
    return []
  }
  requireSafe(files.root() === batch.root)
  const found = []
  for (const item of batch.files) {
    if (!item.destination || item.restored) {
      continue
    }
    if (!item.location) {
      try {
        requireSafe(
          targets.some((t) => t.root === item.destination),
          '목록에서 빠진 폴더를 다시 추가해 주세요.'
        )
        const root = await verify(item.destination)
        requireSafe(!batch.workroom || (roomMember(root) && roomMember(batch.root)))
        const dest = movablePath(root, item.parts, item.savedAs ?? item.name)
        requireSafe(
          !check(movablePath(files.root(), [], item.name), false, true) &&
            digest(dest) === item.hash,
          '정리 도중 중단됐습니다. 파일 위치를 확인해 주세요.'
        )
        item.location = [item.label, ...item.parts].join(' / ')
      } catch (error) {
        item.issue = batch.workroom ? '정리 도중 멈춰 위치 확인이 필요해요' : explain(error)
        continue
      }
    }
    found.push({ name: item.name, location: item.location })
  }
  checkBatch(batch, targets)
  batch.complete = true
  save(file, batches)
  return found
}
export function relocate(files, parts, name, destination, stopped, approvedHash) {
  const root = files.root()
  requireSafe(Array.isArray(destination), '옮길 하위 폴더 이름을 목록으로 넣어 주세요.')
  const src = movablePath(root, parts, name)
  const hash = digest(src)
  requireSafe(
    !approvedHash || hash === approvedHash,
    '확인하는 동안 파일이 달라졌습니다. 다시 요청해 주세요.'
  )
  const file = journal(files.profile)
  const batches = read(file) ?? []
  const item = batches
    .toReversed()
    .flatMap((batch) => batch.files)
    .find(
      (x) =>
        x.location &&
        !x.restored &&
        x.destination === root &&
        x.hash === hash &&
        (x.savedAs ?? x.name) === name &&
        JSON.stringify(x.parts) === JSON.stringify(parts)
    )
  const dest = movablePath(root, destination, name)
  requireSafe(!check(dest, false, true), '같은 이름이 있어 그대로 두었습니다.')
  const id = randomUUID()
  const backup = keepOriginal(files.profile, id, src, hash)
  const history = editHistory(files.profile, root)
  const entries = activeEdits(files.profile, root)
  save(history, [
    ...entries,
    {
      id,
      category: parts,
      name,
      hash,
      action: 'move',
      destination,
      at: Date.now()
    }
  ])
  try {
    move(src, dest, hash, stopped)
  } catch (error) {
    if (check(src, false, true) && digest(src) === hash) {
      save(history, entries)
      check(backup, false)
      unlinkSync(backup)
    }
    throw error
  }
  if (item) {
    item.relocations ??= []
    item.relocations.push({ id, parts })
    item.parts = destination
    item.location = [item.label, ...destination].join(' / ')
    save(file, batches)
  }
  return '옮겼습니다.'
}
export function restore(files, id) {
  const result = files.restore(id)
  const log = journal(files.profile)
  const batches = read(log) ?? []
  const item = batches
    .flatMap((batch) => batch.files)
    .find(
      (entry) =>
        !entry.restored &&
        entry.destination === files.directory &&
        entry.relocations?.at(-1)?.id === id
    )
  if (item) {
    item.parts = item.relocations.pop().parts
    item.location = [item.label, ...item.parts].join(' / ')
    save(log, batches)
  }
  return result
}
export async function undo(files, id, targets, verify, stopped) {
  const file = journal(files.profile)
  const batches = read(file) ?? []
  const batch = batches.find((b) => b.id === id)
  requireSafe(batch && batch.root === files.root(), '정리 기록과 폴더를 다시 확인해 주세요.')
  if (batch.workroom) {
    requireSafe(roomMember(batch.root), '정리할 파일 폴더가 작업실 안에 있어야 해요.')
    batch.undone = true
    batch.remaining = 0
    for (const item of batch.files) {
      delete item.uncertain
      delete item.suggestion
    }
    save(file, batches)
  }
  for (const item of batch.files) {
    if (!item.location || item.restored) {
      continue
    }
    try {
      requireSafe(
        targets.some((t) => t.root === item.destination),
        '목록에서 빠진 폴더를 다시 추가해 주세요.'
      )
      const from = await verify(item.destination)
      requireSafe(!batch.workroom || roomMember(from))
      const root = files.root()
      const src = movablePath(from, item.parts, item.savedAs ?? item.name)
      const dest = movablePath(root, [], item.name)
      requireSafe(!Atomics.load(stopped, 0), '목록이 바뀌었습니다. 다시 확인해 주세요.')
      if (item.backup && !check(src, false, true)) {
        restoreOriginal(files.profile, item.backup, item.hash, dest)
      } else {
        // Undo the move alone. transfer verifies these exact bytes again before removing the source.
        move(src, dest, batch.workroom ? digest(src) : item.hash, stopped)
      }
      item.issue = undefined
      item.restored = true
      const ids = new Set(item.relocations?.map((entry) => entry.id))
      if (ids.size) {
        const history = activeEdits(files.profile, from)
        save(
          editHistory(files.profile, from),
          history.filter((entry) => !ids.has(entry.id))
        )
      }
      if (item.backup) {
        ids.add(item.backup)
      }
      for (const id of ids) {
        const copy = backupFile(files.profile, id)
        if (check(copy, false, true) && digest(copy, true) === item.hash) {
          unlinkSync(copy)
        }
      }
    } catch (error) {
      item.issue = batch.workroom ? movementIssue(error) : explain(error)
    }
    save(file, batches)
  }
  if (batch.workroom) {
    checkBatch(batch, targets, stopped)
    save(file, batches)
  }
  return summarize(batch)
}
