import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { NewChatPermissionSettings } from '#shared/agent-launch/permissions/agent-chat-permission-mode'
import type { Bot } from '#shared/bot-types'
import { botTidyUp, patchTidyUp } from '#shared/bots/soul-memory/bot-tidy-up'
import { writeFileAtomically } from '../filesystem/atomic-file-publication'
import { syncDirectoryDurablySync } from '../filesystem/durable-file-write'
import { isTeacherMode } from './mode'

const resumeMarker = 'school-resume-v1.json'
const tidyMarker = 'school-tidy-up-v1.json'
export const permissionMarker = 'school-permissions-v1.json'

// The permission marker belongs to userData, the two automation markers to the active profile.
export function invalidateSchoolDefaults(userData: string, profile: string): void {
  rmSync(join(userData, permissionMarker), { force: true })
  syncDirectoryDurablySync(userData)
  for (const file of [resumeMarker, tidyMarker]) {
    rmSync(join(profile, file), { force: true })
  }
  syncDirectoryDurablySync(profile)
}

type PermissionStore = {
  getSettings(): NewChatPermissionSettings
  updateSettings(update: NewChatPermissionSettings): void
}

export function setSchoolPermissionDefault(store: PermissionStore): boolean {
  const { agentPermissionDefault, agentPermissionOverrides, nativeChatPermissionMode } =
    store.getSettings()
  if (
    agentPermissionOverrides?.opencode ||
    (!agentPermissionDefault && nativeChatPermissionMode === 'ask')
  ) {
    return false
  }
  store.updateSettings(
    agentPermissionDefault
      ? { agentPermissionOverrides: { ...agentPermissionOverrides, opencode: 'ask' } }
      : { nativeChatPermissionMode: 'ask' }
  )
  return true
}

type SchoolSettingsStore = PermissionStore & {
  getBots(): readonly Bot[]
  saveBot(...bots: Bot[]): void
  updateSettings(update: { nativeChatResumeWorkOnRestart: boolean }): void
  flushPendingOrThrowAsync(): Promise<void>
}

// The launch continuation reads the preference before the window or its IPC handlers exist.
export async function applySchoolDefaults(
  profile: string,
  store: SchoolSettingsStore,
  userData = profile
): Promise<void> {
  if (!isTeacherMode()) {
    return
  }
  const permission = join(userData, permissionMarker)
  let done = false
  try {
    done = existsSync(permission) && JSON.parse(readFileSync(permission, 'utf8'))?.done === true
  } catch {
    // An unreadable marker does not establish that a teacher picked full access.
  }
  const changedPermission = !done && setSchoolPermissionDefault(store)
  const resume = join(profile, resumeMarker)
  const tidy = join(profile, tidyMarker)
  const pending: string[] = []
  if (!existsSync(resume)) {
    store.updateSettings({ nativeChatResumeWorkOnRestart: false })
    pending.push(resume)
  }
  if (!existsSync(tidy)) {
    const now = Date.now()
    const changed = store
      .getBots()
      .filter((bot) => bot.hostId === 'local' && bot.agent === 'opencode' && botTidyUp(bot).on)
      .map((bot) => ({
        ...bot,
        tidyUp: patchTidyUp(botTidyUp(bot), { on: false }, now),
        updatedAt: now
      }))
    if (changed.length) {
      store.saveBot(...changed)
    }
    pending.push(tidy)
  }
  if (!pending.length && !changedPermission) {
    return
  }
  try {
    await store.flushPendingOrThrowAsync()
    if (changedPermission) {
      writeFileAtomically(permission, JSON.stringify({ done: false }), { mode: 0o600 })
    }
    for (const file of pending) {
      writeFileAtomically(file, JSON.stringify({ done: true }), { mode: 0o600 })
    }
  } catch {
    console.warn('허락 방식과 자동 재개, 메모리 정리 설정을 저장하지 못해 다음에 다시 확인합니다.')
  }
}
