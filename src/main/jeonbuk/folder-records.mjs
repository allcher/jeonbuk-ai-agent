import { existsSync, lstatSync, unlinkSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { basename, dirname, join, relative, sep } from 'node:path'
import {
  activeEdits,
  backupFile,
  check,
  digest,
  editHistory,
  movablePath,
  read,
  save
} from './folder.mjs'
import { journal as sortingJournal } from './arrange.mjs'
import { journal as commandJournal } from './command-backup.mjs'

// Undo records name their folder by its path, so they follow it when the folder is renamed.
const time = (at) => (typeof at === 'number' ? at : Date.parse(at)) || 0

function rewrite(file, change) {
  const batches = read(file)
  if (!batches) {
    return
  }
  const before = JSON.stringify(batches)
  change(batches)
  if (JSON.stringify(batches) !== before) {
    save(file, batches)
  }
}

function moveEdits(profile, from, to, before) {
  const source = editHistory(profile, from)
  const all = read(source) ?? []
  // A copy whose original is gone was undone already, or can no longer be.
  const moving = all.filter(
    (entry) =>
      time(entry.at) < before &&
      (typeof entry.category === 'string' || existsSync(backupFile(profile, entry.id)))
  )
  if (moving.length) {
    const target = editHistory(profile, to)
    const ids = new Set(moving.map((entry) => entry.id))
    const own = (read(target) ?? []).filter((entry) => !ids.has(entry.id))
    save(
      target,
      [...moving, ...own].sort((a, b) => time(a.at) - time(b.at))
    )
  }
  const staying = all.filter((entry) => time(entry.at) >= before)
  if (staying.length) {
    if (staying.length !== all.length) {
      save(source, staying)
    }
  } else if (existsSync(source)) {
    unlinkSync(source)
  }
}

/**
 * Points every undo record of folder `from` at `to`: edits, sorting and deletions by command.
 * Doing it again changes nothing more, so a stop halfway is finished by calling it once more.
 */
export function moveRecords(profile, from, to, name, before = Infinity, members = []) {
  const swap = (path) =>
    path === from || path?.startsWith(from + sep) ? to + path.slice(from.length) : path
  moveEdits(profile, from, to, before)
  for (const member of members) {
    moveEdits(profile, member, swap(member), before)
  }
  rewrite(sortingJournal(profile), (batches) => {
    for (const batch of batches.filter((item) => time(item.at) < before)) {
      if (members.length && batch.workroom) {
        batch.root = swap(batch.root)
        for (const file of batch.files) {
          if (file.destination) {
            file.destination = swap(file.destination)
          }
        }
        continue
      }
      for (const file of batch.files.filter((item) => item.destination === from)) {
        file.destination = to
        if (name) {
          file.label = name
          if (file.location) {
            file.location = [name, ...file.parts].join(' / ')
          }
        }
      }
    }
  })
  rewrite(commandJournal(profile), (batches) => {
    for (const batch of batches.filter((item) => time(item.at) < before)) {
      const { root } = batch
      batch.root = swap(root)
      if (batch.root === root) {
        // Deleted from the workroom itself: the folder is the first part of each file's name.
        for (const file of batch.files) {
          file.name = relative(root, swap(join(root, file.name)))
        }
      }
    }
  })
}

/** Records kept under a path that a new folder is about to take are another folder's. */
export function setAside(profile, path, before) {
  const aside = `${path} (옛 기록 ${randomUUID().slice(0, 8)})`
  moveRecords(profile, path, aside, undefined, before)
  return aside
}

function born(path) {
  return lstatSync(path).birthtimeMs
}

function holds(root, parts, name, hash, from, until) {
  try {
    const file = movablePath(root, parts, name)
    if (!check(file, false, true)) {
      return false
    }
    const made = born(file)
    return made >= from && made <= until && digest(file) === hash
  } catch {
    return false
  }
}

// Only the renamed folder has the same document since the time it was written; a copy is younger.
export function owns(profile, from, row, anyAge = false) {
  const finals = new Map()
  for (const entry of activeEdits(profile, from)) {
    finals.set(JSON.stringify([entry.category, entry.name]), entry)
  }
  const mine = row.root === from ? [] : activeEdits(profile, row.root)
  for (const [key, { category, name, action, written, at }] of finals) {
    if (action !== 'replace' || !Array.isArray(category)) {
      continue
    }
    const until = anyAge ? Infinity : at + 10_000
    const next = mine.find((entry) => JSON.stringify([entry.category, entry.name]) === key)
    if (
      next
        ? next.hash === written && holds(row.root, category, name, next.written, 0, until)
        : holds(row.root, category, name, written, 0, until)
    ) {
      return true
    }
  }
  return (read(sortingJournal(profile)) ?? []).some((batch) =>
    batch.files.some(
      (item) =>
        item.destination === from &&
        item.location &&
        !item.restored &&
        holds(
          row.root,
          item.parts,
          item.savedAs ?? item.name,
          item.hash,
          anyAge ? 0 : time(batch.at) - 1000,
          anyAge ? Infinity : time(batch.at) + 600_000
        )
    )
  )
}

/** Links records an earlier version left under an old name, only where one folder proves its own. */
export function adoptRecords(profile, room, rows) {
  const lost = new Set()
  for (const row of rows) {
    // A folder made after its own records took the name of a renamed one.
    const made = existsSync(row.root) ? born(row.root) - 10_000 : 0
    const older =
      activeEdits(profile, row.root).some((entry) => time(entry.at) < made) ||
      (read(sortingJournal(profile)) ?? []).some(
        (batch) =>
          time(batch.at) + 600_000 < made &&
          batch.files.some((item) => item.destination === row.root)
      )
    if (older && !owns(profile, row.root, row, true)) {
      lost.add(setAside(profile, row.root, made))
    }
  }
  const names = (read(join(profile, 'school-activity.json')) ?? []).map((entry) => entry.actor)
  const paths = [
    ...names
      .filter((name) => typeof name === 'string' && name && basename(name) === name)
      .map((name) => join(room, name)),
    ...(read(sortingJournal(profile)) ?? []).flatMap((batch) =>
      batch.files.map((item) => item.destination)
    ),
    ...(read(commandJournal(profile)) ?? []).map((batch) => batch.root)
  ]
  for (const path of paths) {
    if (path && dirname(path) === room && !existsSync(path)) {
      lost.add(path)
    }
  }
  for (const path of lost) {
    if (rows.some((row) => row.root === path)) {
      continue
    }
    const owners = rows.filter((row) => owns(profile, path, row))
    if (owners.length === 1) {
      moveRecords(profile, path, owners[0].root, owners[0].name)
    }
  }
}
