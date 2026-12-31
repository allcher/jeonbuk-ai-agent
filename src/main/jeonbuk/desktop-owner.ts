import { readFileSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'

function desktopProfile() {
  const { JBAI_DESKTOP_EXE, JBAI_DESKTOP_PROFILE, ORCA_USER_DATA_PATH, JBAI_OWNER } = process.env
  if (
    process.platform !== 'win32' ||
    !JBAI_OWNER ||
    !JBAI_DESKTOP_EXE ||
    !JBAI_DESKTOP_PROFILE ||
    !isAbsolute(JBAI_DESKTOP_EXE) ||
    !isAbsolute(JBAI_DESKTOP_PROFILE) ||
    !ORCA_USER_DATA_PATH ||
    relative(process.execPath, JBAI_DESKTOP_EXE) ||
    relative(ORCA_USER_DATA_PATH, JBAI_DESKTOP_PROFILE)
  ) {
    return
  }
  return JBAI_DESKTOP_PROFILE
}

export function publishDesktopOwner() {
  const profile = desktopProfile()
  if (profile) {
    writeFileSync(join(profile, 'school-owner'), String(process.env.JBAI_OWNER))
  }
}

// Only this daemon can stop itself and its own children. Never kill a process found by name.
export function watchSchoolDesktop(
  runtimeDir: string,
  shutdown: (reason: string) => Promise<void>
) {
  const profile = desktopProfile()
  const parent = Number(process.env.JBAI_OWNER_PID)
  if (
    !profile ||
    relative(join(profile, 'daemon'), runtimeDir) ||
    !Number.isSafeInteger(parent) ||
    parent < 1
  ) {
    return
  }
  const timer = setInterval(() => {
    let ended = false
    try {
      process.kill(parent, 0)
      ended = readFileSync(join(profile, 'school-owner'), 'utf8') !== process.env.JBAI_OWNER
    } catch (err) {
      ended = (err as NodeJS.ErrnoException).code === 'ESRCH'
    }
    if (ended) {
      clearInterval(timer)
      void shutdown('school-desktop-closed')
    }
  }, 500)
  timer.unref()
}
