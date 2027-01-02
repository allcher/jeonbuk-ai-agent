import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import type { Bot } from '#shared/bot-types'
import { botTidyUp, patchTidyUp } from '#shared/bots/soul-memory/bot-tidy-up'
import { newBotRecord } from '../bots/create/bot-new-record'
import { tidyUpOwed } from '../bots/soul-memory/bot-memory-tidy-up'
import { continueStructuredAgentSessionsAtLaunch } from '../runtime/agent-session/lifecycle/structured-agent-session-launch-continuation'
import { createQueuedMessageTestRig } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import { eventually } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'
import { HOST_TEST_SESSION as id } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { applySchoolDefaults } from './school-defaults'

afterEach(() => {
  vi.unstubAllEnvs()
})

function preferences(initial: boolean, bots: Bot[] = []) {
  let enabled = initial
  const stored = new Map(bots.map((bot) => [bot.id, bot]))
  return {
    getSettings: () => ({ nativeChatPermissionMode: 'ask' as const }),
    getBots: () => [...stored.values()],
    saveBot: (...changed: Bot[]) => {
      for (const bot of changed) {
        stored.set(bot.id, bot)
      }
    },
    resume: () => enabled,
    updateSettings: (update: {
      nativeChatResumeWorkOnRestart?: boolean
      nativeChatPermissionMode?: string
    }) => {
      enabled = update.nativeChatResumeWorkOnRestart ?? enabled
    },
    flushPendingOrThrowAsync: async () => {}
  }
}

it('기존 봇과 새 봇은 대화가 있어도 예약 정리를 시작하지 않고 나중에 켠 일정은 지킨다', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'school-memory-'))
  const now = new Date(2027, 0, 2, 10).getTime()
  const make = (name: string): Bot => ({
    ...newBotRecord({ name, agent: 'opencode', avatar: null }, 1),
    folder: name,
    folderWorkspaceId: name
  })
  try {
    vi.stubEnv('JEONBUK_DESKTOP', '0')
    const assistant = make('총괄')
    const folder = make('수업')
    folder.tidyUp = { on: true, at: '04:30', every: 'week' }
    const other: Bot = { ...make('원본'), agent: 'claude' }
    const settings = preferences(false, [assistant, folder, other])
    await applySchoolDefaults(profile, settings)
    expect(tidyUpOwed(assistant, { runs: [] }, now)).toBe(true)
    vi.stubEnv('JEONBUK_DESKTOP', '1')
    await applySchoolDefaults(profile, settings)
    const [stored, weekly, unrelated] = settings.getBots()
    for (const bot of [stored, weekly, make('새 폴더')]) {
      expect(tidyUpOwed(bot, { runs: [] }, now)).toBe(false)
    }
    expect(unrelated).toEqual(other)
    expect(weekly.tidyUp).toEqual({ on: false, at: '04:30', every: 'week' })
    const on = patchTidyUp(botTidyUp(weekly), { on: true }, now)
    settings.saveBot({ ...weekly, tidyUp: on })
    await applySchoolDefaults(profile, settings)
    expect(settings.getBots()[1].tidyUp).toEqual(on)
  } finally {
    rmSync(profile, { recursive: true, force: true })
  }
})

it('교사용에서만 한 번 끄며 그 뒤에 직접 켠 값은 유지한다', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'school-restart-'))
  try {
    const settings = preferences(true)
    vi.stubEnv('JEONBUK_DESKTOP', '0')
    await applySchoolDefaults(profile, settings)
    expect(settings.resume()).toBe(true)
    vi.stubEnv('JEONBUK_DESKTOP', '1')
    await applySchoolDefaults(profile, settings)
    expect(settings.resume()).toBe(false)
    settings.updateSettings({ nativeChatResumeWorkOnRestart: true })
    await applySchoolDefaults(profile, settings)
    expect(settings.resume()).toBe(true)
  } finally {
    rmSync(profile, { recursive: true, force: true })
  }
})

it('끊긴 대화를 다시 읽어도 이어서 하기를 누를 때까지 모델에 보내지 않는다', async () => {
  const rig = await createQueuedMessageTestRig({ restartable: true, recoveryCapsule: true })
  try {
    await rig.store.setSessionTabVisibility(id, true)
    await eventually(() =>
      expect(rig.host.collaboratorsForTests().sessions.get(id)?.child?.phase).toBe('ready')
    )
    await rig.workingSend()
    await rig.host.flushAllStreamedEvents({ trigger: 'quit' })
    await rig.crashRestartHostFromDisk()
    const settings = preferences(true)
    vi.stubEnv('JEONBUK_DESKTOP', '1')
    await applySchoolDefaults(rig.root, settings)
    vi.unstubAllEnvs()
    rig.dispatch.mockClear()
    rig.starts.mockClear()
    const launch = await continueStructuredAgentSessionsAtLaunch({
      restartResume: rig.host.restartResume,
      store: rig.store,
      startedAt: 0,
      previousRunStartedAt: async () => undefined,
      resumeWorkOnRestart: settings.resume
    })
    expect(launch.automatic).toBe(false)
    expect(await rig.restartOffers()).toHaveLength(1)
    expect(rig.starts).not.toHaveBeenCalled()
    expect(rig.dispatch).not.toHaveBeenCalled()
    const clicked = rig.host.restartResume.continueAfterRestart([id], 'click')
    await eventually(() => expect(rig.dispatch).toHaveBeenCalledTimes(1))
    await rig.settleAccepted(rig.dispatch.mock.calls[0]![0].clientMessageId, 'go-on')
    expect((await clicked).continued).toHaveLength(1)
  } finally {
    await rig.dispose()
  }
})
