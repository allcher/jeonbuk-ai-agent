import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Bot } from '#shared/bot-types'
import { botTidyUp, patchTidyUp } from '#shared/bots/soul-memory/bot-tidy-up'
import { writeFileAtomically } from '../filesystem/atomic-file-publication'
import { isTeacherMode } from './mode'

type SchoolSettingsStore = {
  getBots(): readonly Bot[]
  saveBot(...bots: Bot[]): void
  updateSettings(update: { nativeChatResumeWorkOnRestart: boolean }): void
  flushPendingOrThrowAsync(): Promise<void>
}

// The launch continuation reads the preference before the window or its IPC handlers exist.
export async function applySchoolDefaults(
  profile: string,
  store: SchoolSettingsStore
): Promise<void> {
  if (!isTeacherMode()) {
    return
  }
  const resume = join(profile, 'school-resume-v1.json')
  const tidy = join(profile, 'school-tidy-up-v1.json')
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
  if (!pending.length) {
    return
  }
  try {
    await store.flushPendingOrThrowAsync()
    for (const file of pending) {
      writeFileAtomically(file, JSON.stringify({ done: true }), { mode: 0o600 })
    }
  } catch {
    console.warn('자동 재개와 메모리 정리 설정을 저장하지 못해 다음에 다시 확인합니다.')
  }
}
