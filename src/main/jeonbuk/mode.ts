import { join } from 'node:path'
import type { SchoolMode } from '#shared/jeonbuk'
import { writeFileAtomically } from '../filesystem/atomic-file-publication'
import { readSchoolMode } from './desktop-mode.mjs'

let startup: { file: string; mode: SchoolMode } | undefined

export function initializeSchoolMode(profile: string, earlyMode?: string): void {
  if (process.env.JEONBUK_DESKTOP !== '1' || startup) {
    return
  }
  const file = join(profile, 'school-mode.json')
  const mode = earlyMode === 'orca' || earlyMode === 'teacher' ? earlyMode : readSchoolMode(profile)
  startup = { file, mode }
}

export function schoolMode(): SchoolMode {
  return startup?.mode ?? 'teacher'
}

export function isTeacherMode(): boolean {
  return process.env.JEONBUK_DESKTOP === '1' && schoolMode() === 'teacher'
}

export function saveNextSchoolMode(mode: SchoolMode): void {
  if (!startup || process.env.JEONBUK_DESKTOP !== '1' || (mode !== 'orca' && mode !== 'teacher')) {
    throw new Error('설정에서 사용 방식을 다시 골라 주세요.')
  }
  try {
    writeFileAtomically(startup.file, JSON.stringify({ mode }), { mode: 0o600 })
  } catch {
    throw new Error('사용 방식을 저장하지 못했습니다. 저장 공간과 쓰기 권한을 확인해 주세요.')
  }
}
