import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readdirSync } from 'node:fs'
import { check, digest, keepOriginal, read, requireSafe, restoreOriginal, save } from './folder.mjs'
import { inside } from './locations.mjs'

export const journal = (profile) => join(profile, 'school-command-originals.json')
const tooBig = '파일이 300개나 200MB를 넘어 보관하지 못합니다. 지우면 되돌릴 수 없습니다.'
const outside = '작업 폴더 밖이나 연결된 곳은 보관하지 못합니다. 지우면 되돌릴 수 없습니다.'
const current = (profile) => read(journal(profile)) ?? []

export function deletionTargets({ tool, args }, cwd) {
  if (tool === 'apply_patch') {
    return Array.from(args.patchText.matchAll(/^\*\*\* Delete File: (.+)$/gm), (m) =>
      resolve(cwd, m[1])
    )
  }
  const command = args.command.trim()
  if (
    !/^(?:cmd(?:\.exe)?\s+\/c\s+)?(?:Remove-Item|Clear-Content|del|erase|rd|rmdir|rm|ri|clc)\s/i.test(
      command
    ) ||
    /[;\r\n`$%|&<>(){}]/.test(command)
  ) {
    return []
  }
  const words = command.replace(/^cmd(?:\.exe)?\s+\/c\s+/i, '').match(/"[^"]*"|'[^']*'|[^\s,]+/g)
  const paths = []
  for (const token of words.slice(1)) {
    if (/^(?:-(?:recurse|force|literalpath|path|rf?|fr|f)|\/[sqf])$/i.test(token)) {
      continue
    }
    if (token.startsWith('-')) {
      return []
    }
    const value = token.replace(/^(["'])(.*)\1$/, '$2')
    if (!value || /[?*[]/.test(value)) {
      return []
    }
    paths.push(resolve(cwd, value))
  }
  return paths
}

export async function planCommandBackup(body, scope, folders, signal) {
  const cwd = resolve(scope.cwd, body.args.workdir ?? '.')
  const paths = deletionTargets(body, cwd)
  const targets = paths.length ? paths : [cwd]
  const root = [scope.botHome, scope.registered, scope.root].find(
    (dir) =>
      dir &&
      targets.every((path) => inside(dir, path)) &&
      (!scope.teacher || dir === scope.botHome || inside(scope.root, dir))
  )
  if (!root) {
    return { warning: outside }
  }
  for (const path of targets) {
    const check = await scope.inspect(path)
    if (check.reason || check.deny) {
      return { warning: outside }
    }
  }
  const plan = await folders.run(root, 'commandPlan', [targets], signal)
  return {
    ...plan,
    root,
    targets,
    label: paths.length
      ? paths.length === 1
        ? basename(paths[0])
        : `선택한 ${paths.length}곳`
      : '작업 폴더 전체'
  }
}

export function commandInventory(files, targets, stopped) {
  const root = files.root()
  const found = new Set()
  let bytes = 0
  let directories = 0
  let warning
  function visit(path) {
    requireSafe(!Atomics.load(stopped, 0) && inside(root, path))
    if (warning || found.has(path)) {
      return
    }
    const entry = lstatSync(path, { throwIfNoEntry: false })
    if (!entry) {
      return
    }
    if (entry.isSymbolicLink() || (entry.isFile() && entry.nlink !== 1)) {
      warning = outside
      return
    }
    check(path, entry.isDirectory())
    if (entry.isDirectory()) {
      if (++directories > 1000 || relative(root, path).split(sep).length > 64) {
        warning = '하위 폴더가 너무 많아 보관하지 못합니다. 지우면 되돌릴 수 없습니다.'
        return
      }
      for (const name of readdirSync(path)) {
        visit(join(path, name))
        if (warning) {
          break
        }
      }
    } else {
      found.add(path)
      bytes += entry.size
      if (found.size > 300 || bytes > 200 * 1024 * 1024) {
        warning = tooBig
      }
    }
  }
  for (const target of targets) {
    visit(target)
  }
  return { warning, paths: Array.from(found), bytes }
}

export function storeCommandOriginals(files, plan, stopped) {
  const root = files.root()
  const { paths, warning } = commandInventory(files, plan.targets, stopped)
  requireSafe(
    !warning && paths.length === plan.paths.length && paths.every((p) => plan.paths.includes(p)),
    '지울 파일이 달라져 멈췄습니다. 다시 확인해 주세요.'
  )
  if (!paths.length) {
    return
  }
  const batch = { id: randomUUID(), at: new Date().toISOString(), root, files: [] }
  for (const path of paths) {
    requireSafe(!Atomics.load(stopped, 0))
    const hash = digest(path, true)
    const backup = randomUUID()
    keepOriginal(files.profile, backup, path, hash)
    batch.files.push({ name: relative(root, path), backup, hash })
  }
  save(journal(files.profile), [...current(files.profile), batch])
  return batch.id
}

function summarize(batch) {
  return {
    id: batch.id,
    at: batch.at,
    remaining: 0,
    undoable: batch.files.some((item) => !item.restored),
    files: batch.files.map(({ name, restored, issue }) => ({
      name,
      restored,
      issue,
      location: '되돌리기 보관함',
      reason: '명령으로 지우기 전 원본'
    }))
  }
}

export function latestCommand(profile, sorting) {
  const batch = current(profile).findLast((b) => b.files.some((item) => !item.restored))
  return batch && (!sorting || batch.at >= sorting.at) ? summarize(batch) : sorting
}

export function commandRoot(profile, id) {
  return current(profile).find((batch) => batch.id === id)?.root
}

export function restoreCommandOriginals(files, id, stopped) {
  const root = files.root()
  const batches = current(files.profile)
  const batch = batches.find((row) => row.id === id)
  requireSafe(batch && batch.root === root)
  for (const item of batch.files) {
    if (item.restored) {
      continue
    }
    requireSafe(!Atomics.load(stopped, 0))
    try {
      const parts = item.name.split(sep)
      requireSafe(
        parts.every((part) => part && part !== '.' && part !== '..' && !/[\\/:]/.test(part))
      )
      let dir = root
      for (const part of parts.slice(0, -1)) {
        dir = join(dir, part)
        if (!check(dir, true, true)) {
          mkdirSync(dir)
        }
        check(dir, true)
      }
      let dest = join(dir, parts.at(-1))
      if (check(dest, false, true) && digest(dest, true) !== item.hash) {
        dest = join(dirname(dest), `원본 - ${basename(dest)}`)
        item.issue = `같은 이름이 있어 ${basename(dest)}로 복원했습니다.`
        restoreOriginal(files.profile, item.backup, item.hash, dest)
      } else if (!check(dest, false, true)) {
        restoreOriginal(files.profile, item.backup, item.hash, dest)
      }
      item.restored = true
    } catch {
      item.issue = '원본을 복원할 수 없습니다. 같은 이름이나 연결된 폴더가 있는지 확인해 주세요.'
    }
    save(journal(files.profile), batches)
  }
  return summarize(batch)
}
