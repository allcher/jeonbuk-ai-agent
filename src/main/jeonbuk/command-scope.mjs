import { lstat, readlink } from 'node:fs/promises'
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import { inside } from './locations.mjs'

export const protectedPlace = '설정과 열쇠, 프로그램, 다른 봇의 폴더는 열거나 바꿀 수 없습니다.'
export const outsideFolder = '작업 폴더 밖에 닿습니다'
const network = /^[/\\]{2}/

export async function emptiesFile(tool, args, paths, cwd, readScript) {
  if (tool === 'apply_patch') {
    for (const { name, length } of args.removals ?? []) {
      const path = resolve(cwd, name)
      if (paths.includes(path) && length) {
        const text = await readScript(path).catch(() => undefined)
        if (length < 0 || text === undefined || text.replace(/\s/g, '').length <= length) {
          return true
        }
      }
    }
    return false
  }
  if (tool === 'write') {
    return args.empty === true
  }
  if (tool !== 'edit' || !args.empty) {
    return false
  }
  if (!args.oldString) {
    return true
  }
  const text = await readScript(paths[0]).catch(() => undefined)
  if (text === undefined) {
    return true
  }
  const source = text.replaceAll('\r\n', '\n')
  const removed = args.oldString.replaceAll('\r\n', '\n')
  const rest = args.replaceAll ? source.replaceAll(removed, '') : source.replace(removed, '')
  return !rest.trim() || (!source.includes(removed) && source.trim() === removed.trim())
}

export function nativePaths(tool, args, scopeCwd) {
  if (tool === 'apply_patch') {
    return Array.from(
      (args.patchText ?? '').matchAll(
        /^\*\*\* (?:Add File|Delete File|Update File|Move to): (.+)$/gm
      ),
      (match) => match[1]
    )
  }
  const paths = [args.filePath ?? args.path ?? (['list', 'glob', 'grep'].includes(tool) ? '.' : '')]
  const pattern = tool === 'glob' ? args.pattern : tool === 'grep' ? args.include : undefined
  if (pattern) {
    const full = resolve(scopeCwd, args.path ?? '.', pattern)
    const wildcard = full.search(/[*?{[]/)
    paths.push(wildcard === -1 ? full : full.slice(0, wildcard))
  }
  return paths
}

export function commandScope({
  profile,
  home,
  repo,
  program,
  teacher,
  workroom,
  registered,
  folder,
  workspace
}) {
  const bots = join(profile, 'bots')
  const own = folder && !/[\\/]/.test(folder) ? join(bots, folder) : undefined
  const botHome = own && dirname(own) === bots ? own : undefined
  const root = (teacher && workroom) || registered
  const cwd = workspace && isAbsolute(workspace) ? resolve(workspace) : undefined
  const roots = [root, botHome].filter(Boolean)
  const privateRoots = [profile, home, repo].filter(Boolean)
  const blocked = (path) => {
    if (botHome && inside(botHome, path)) {
      return false
    }
    if (privateRoots.some((base) => inside(base, path))) {
      return true
    }
    return !!program && inside(program, path)
  }
  async function inspect(path, links = 0) {
    if (network.test(path)) {
      return { reason: '네트워크 폴더에 닿습니다', path }
    }
    if (blocked(path)) {
      return { deny: true, path }
    }
    if (!roots.some((base) => inside(base, path))) {
      return { reason: outsideFolder, path }
    }
    if (links > 8) {
      return { reason: '연결된 폴더의 위치를 확인할 수 없습니다', path }
    }
    let parent = parse(path).root
    const parts = relative(parent, path).split(sep)
    for (const [index, name] of parts.entries()) {
      parent = join(parent, name)
      if (/[*?]/.test(name)) {
        return index === parts.length - 1
          ? { path }
          : { reason: '여러 폴더에 닿을 수 있습니다', path }
      }
      try {
        const info = await lstat(parent)
        if (info.isSymbolicLink()) {
          const link = (await readlink(parent)).replace(/^\\\\\?\\(?=[a-z]:\\)/i, '')
          if (network.test(link)) {
            return { reason: '연결된 네트워크 폴더에 닿습니다', path }
          }
          const target = resolve(dirname(parent), link, ...parts.slice(index + 1))
          return inspect(target, links + 1)
        }
        if (info.isFile() && info.nlink > 1) {
          return { reason: '다른 곳에도 연결된 파일입니다', path }
        }
      } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
          break
        }
        return { reason: '실제 파일 위치를 확인할 수 없습니다', path }
      }
    }
    return { path }
  }
  return { teacher, root, registered, cwd, botHome, inspect, blocked }
}
