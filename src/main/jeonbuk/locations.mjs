import { lstatSync, realpathSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import path from 'node:path'
import { DraftError } from './hwpx-draft.mjs'
import product from '../../shared/jeonbuk-product.json' with { type: 'json' }

export const localOnly =
  '네트워크나 연결 드라이브는 고를 수 없습니다. 이 PC나 USB의 폴더를 골라 주세요.'
export class MissingFolder extends Error {}
const child = '그 안에 폴더를 하나 만들어 골라 주세요.'
const guidance = '바탕 화면, 문서, 다운로드 또는 OneDrive 안의 폴더를 골라 주세요.'

// A Windows worker receives a case-sensitive copy of the environment.
export function systemRoot() {
  return process.env.SystemRoot || process.env.SYSTEMROOT
}

export function locations(known, appPaths = []) {
  const env = process.env
  const homes = [...new Set([userInfo().homedir, homedir(), env.USERPROFILE].filter(Boolean))]
  const ordinary =
    known ??
    homes.flatMap((home) =>
      ['Desktop', 'Documents', 'Downloads'].map((dir) => path.join(home, dir))
    )
  return {
    homes,
    known: [...ordinary, env.OneDrive, env.OneDriveCommercial, env.OneDriveConsumer].filter(
      Boolean
    ),
    reserved: [
      ...homes.map((home) => [path.join(home, 'AppData'), '사용자 설정(AppData)']),
      [env.APPDATA, '사용자 설정(AppData)'],
      [env.LOCALAPPDATA, '사용자 설정(AppData)'],
      [env.WINDIR, 'Windows'],
      [systemRoot(), 'Windows'],
      [env.ProgramFiles, '프로그램'],
      [env['ProgramFiles(x86)'], '프로그램'],
      [env.ProgramW6432, '프로그램'],
      [env.PROGRAMDATA, '공용 설정(ProgramData)'],
      ...appPaths.map((p) => [p, `${product.name} 앱과 자료`])
    ]
  }
}
export function inside(root, target) {
  const rel = path.relative(root, target)
  return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${path.sep}`)
}
export function driveOf(raw) {
  if (typeof raw !== 'string' || process.platform !== 'win32' || !/^[a-z]:[\\/]/i.test(raw)) {
    throw new Error(
      typeof raw === 'string' && /^[\\/]{2}/.test(raw)
        ? localOnly
        : '폴더 위치가 올바르지 않습니다. 찾아보기에서 폴더를 골라 주세요.'
    )
  }
  return raw[0].toUpperCase()
}
export function safeRoot(raw, profile, places = locations(), { allowMissingLeaf = false } = {}) {
  driveOf(raw)
  const parts = raw.slice(3).split(/[\\/]/).filter(Boolean)
  if (!parts.length) {
    throw new Error(`드라이브 전체는 고를 수 없습니다. ${child}`)
  }
  for (const part of parts) {
    if (part.startsWith('.')) {
      throw new Error(`점으로 시작하는 폴더와 그 안은 고를 수 없습니다. ${guidance}`)
    }
    if (
      part.length > 255 ||
      /^[= ]|[. ]$|[<>:"|?*]|^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part) ||
      Array.from(part).some((c) => c.charCodeAt(0) < 32)
    ) {
      throw new Error(
        'Windows에서 사용할 수 없는 폴더 이름입니다. 이름을 바꾸거나 다른 폴더를 골라 주세요.'
      )
    }
  }
  const root = path.resolve(raw)
  if (places.homes.some((home) => inside(root, home))) {
    throw new Error(`사용자 폴더 전체나 상위 폴더는 고를 수 없습니다. ${guidance}`)
  }
  for (const [p, label] of [[profile, `${product.name} 앱과 자료`], ...places.reserved]) {
    if (p && (inside(root, p) || inside(p, root))) {
      throw new Error(`${label} 폴더나 이를 포함하는 위치는 고를 수 없습니다. ${guidance}`)
    }
  }
  if (places.known.some((p) => inside(root, p))) {
    throw new Error(
      `바탕 화면, 문서, 다운로드, OneDrive 전체나 상위 폴더는 고를 수 없습니다. ${child}`
    )
  }
  if (
    places.homes.some((home) => inside(home, root)) &&
    !places.known.some((p) => inside(p, root))
  ) {
    throw new Error(`개인 폴더의 이 위치는 사용할 수 없습니다. ${guidance}`)
  }
  let current = path.parse(root).root
  for (const part of parts) {
    const next = path.join(current, part)
    const stat = lstatSync(next, { throwIfNoEntry: false })
    if (!stat && allowMissingLeaf && next.toLowerCase() === root.toLowerCase()) {
      return next
    }
    if (!stat) {
      throw new MissingFolder('폴더를 찾지 못했습니다. 위치와 드라이브 연결을 확인해 주세요.')
    }
    if (stat.isSymbolicLink()) {
      throw new Error('연결된 폴더는 고를 수 없습니다. 원래 폴더를 직접 골라 주세요.')
    }
    if (!stat.isDirectory()) {
      throw new Error('파일을 선택했습니다. 작업할 폴더를 골라 주세요.')
    }
    current = realpathSync.native(next)
    if (current.toLowerCase() !== next.toLowerCase()) {
      throw new Error('연결되었거나 다른 이름으로 열린 폴더입니다. 원래 위치에서 직접 골라 주세요.')
    }
  }
  return current
}
export function explain(error) {
  if (error instanceof DraftError) {
    return error.message
  }
  if (error?.code === 'EEXIST') {
    return '같은 이름의 파일이나 폴더가 이미 있습니다. 덮어쓰지 않았습니다.'
  }
  if (error?.code === 'EACCES' || error?.code === 'EPERM' || error?.code === 'EROFS') {
    return '이 위치에 접근할 수 없습니다. 쓰기 권한이 있는 폴더를 골라 주세요.'
  }
  if (error?.code === 'ENOSPC') {
    return '저장 공간이 부족합니다. 공간을 확보한 뒤 다시 시도해 주세요.'
  }
  if (error?.code === 'ENAMETOOLONG') {
    return '경로가 너무 깁니다. 이름이나 경로를 줄여 주세요.'
  }
  return !error?.code && /^[가-힣A-Za-z][^\\/\r\n]*[가-힣].*요?\.$/.test(error?.message)
    ? error.message
    : '파일이나 폴더를 열지 못했습니다. 드라이브 연결과 OneDrive 다운로드 상태를 확인해 주세요.'
}
