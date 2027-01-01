import { OrchestrationDb } from '../../runtime/orchestration/db/orchestration-db'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { migrateSchoolPermissions } from '../../jeonbuk/school-permissions'
import { botEffectivePermissionMode } from '../chats/bot-start-options'
import type { NewChatPermissionSettings } from '#shared/agent-launch/permissions/agent-chat-permission-mode'
import { describe, expect, it, vi } from 'vitest'
import type { Bot } from '#shared/bot-types'
import { setAgentFullAccessPolicy } from '#shared/agent-launch/permissions/agent-full-access-policy'
import { BOT_WORK_CHOICE_DEFAULTS } from '#shared/bots/settings/bot-work-choices'
import { applyBotUpdates, type BotHostUpdates } from '#shared/rpc-contract/bots-params'
import { folderWorkspaceKey } from '#shared/workspace/identity/workspace-scope'
import { setStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { updateBot } from '../../runtime/rpc/methods/bots-update'
import { syncDefaultBotHomePermissions } from './bot-home-permission-sync'
import { homesFollowed, type BotHomeFollowChanges } from '../core/bot-controller-store'
import type { RpcContext } from '../../runtime/rpc/core'
import type { StructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-host'
import { makeTestBot } from '../core/bot.test-fixture'
import { createQueuedMessageTestRig } from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import {
  HOST_TEST_LOCATION,
  HOST_TEST_NOW
} from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'

/** Home chats by session; moving `home-b` waits for `releaseB`. */
function heldHomeHost(modes: Record<string, string>, workspaces?: Record<string, string>) {
  const records = new Map(
    Object.entries(modes).map(([id, permissionMode]) => [
      id,
      {
        provider: workspaces ? 'opencode' : 'claude',
        permissionMode,
        lease: { runtimeFence: null }
      }
    ])
  )
  let releaseB = (): void => {}
  const bHeld = new Promise<void>((resolve) => {
    releaseB = resolve
  })
  const host = {
    deps: {
      store: {
        readOnly: false,
        listConversations: () =>
          Object.entries(workspaces ?? {}).map(([sessionId, id]) => ({
            sessionId,
            location: { executionHostId: 'local', workspaceId: folderWorkspaceKey(id) }
          })),
        deletedChats: { hasSession: () => false },
        isSessionUnreadable: () => false,
        getRecord: (id: string) => records.get(id)
      }
    },
    mutations: {
      setOption: async (
        _caller: unknown,
        params: { envelope: { sessionId: string }; value: string }
      ) => {
        if (params.envelope.sessionId === 'home-b') {
          await bHeld
        }
        records.get(params.envelope.sessionId)!.permissionMode = params.value
        return { ok: true }
      }
    }
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the host subset the sync reads.
  setStructuredAgentSessionHost(host as unknown as StructuredAgentSessionHost)
  return { records, releaseB: () => releaseB() }
}

describe("a bot's Permissions pick applies to its existing Home chat", () => {
  it('교사용 첫 실행에만 기본 허락을 좁히고, 다시 켜면 직접 고른 값과 대화를 그대로 둔다', async () => {
    const profile = mkdtempSync(join(tmpdir(), 'school-default-'))
    const catalog = join(profile, 'school-catalog.json')
    const old = JSON.stringify({
      assistant: { id: 'lead', botId: 'lead', name: '비서', role: 'assistant' },
      folders: [{ id: 'art', botId: 'art', name: '미술', root: 'D:\\교실\\미술', role: 'folder' }]
    })
    const workspaces = {
      lead: 'lead',
      art: 'art',
      second: 'lead',
      third: 'art',
      room: 'school-room-art',
      outside: 'other'
    }
    const { records } = heldHomeHost(
      Object.fromEntries(Object.keys(workspaces).map((id) => [id, 'full-access'])),
      workspaces
    )
    const bots = ['lead', 'art'].map((id) =>
      makeTestBot({
        id,
        agent: 'opencode',
        folderWorkspaceId: id,
        chatSessionId: id,
        permissionMode: undefined,
        homePermissionFollowed: { [id]: 'full-access' }
      })
    )
    let settings: NewChatPermissionSettings = {
      agentPermissionDefault: 'full-access',
      agentPermissionOverrides: { claude: 'auto' }
    }
    const store = {
      getSettings: () => settings,
      updateSettings: (update: NewChatPermissionSettings) => {
        settings = { ...settings, ...update }
      },
      flushPendingOrThrowAsync: async () => {},
      getBots: () => bots
    }
    const runtime = {
      parts: {
        bots: {
          records: {
            list: store.getBots,
            setHomePermissionFollowed: async (
              changes: ReadonlyMap<string, BotHomeFollowChanges>
            ) => {
              for (const bot of bots) {
                const change = changes.get(bot.id)
                if (change) {
                  bot.homePermissionFollowed = homesFollowed(bot, change)
                }
              }
            }
          }
        },
        host: { requireStore: () => store },
        orchestration: { getExistingOrchestrationDbForReceipts: () => undefined }
      }
    }
    const start = async () => {
      await migrateSchoolPermissions(profile, store)
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the permission sync's store and bot accessors run here.
      await syncDefaultBotHomePermissions(
        runtime as unknown as Parameters<typeof syncDefaultBotHomePermissions>[0]
      )
    }
    try {
      writeFileSync(catalog, old)
      await start()
      expect(bots.map((bot) => botEffectivePermissionMode(settings, bot))).toEqual(['ask', 'ask'])
      expect(settings.agentPermissionOverrides).toEqual({ claude: 'auto', opencode: 'ask' })
      expect([...records.values()].map((record) => record.permissionMode)).toEqual([
        'ask',
        'ask',
        'ask',
        'ask',
        'ask',
        'full-access'
      ])
      settings = { agentPermissionDefault: 'full-access', agentPermissionOverrides: {} }
      bots[0]!.permissionMode = 'full-access'
      records.get('lead')!.permissionMode = 'full-access'
      records.get('third')!.permissionMode = 'full-access'
      await start()
      expect(bots.map((bot) => botEffectivePermissionMode(settings, bot))).toEqual([
        'full-access',
        'full-access'
      ])
      expect([...records.values()].map((record) => record.permissionMode)).toEqual([
        'full-access',
        'full-access',
        'ask',
        'full-access',
        'ask',
        'full-access'
      ])
      expect(readFileSync(catalog, 'utf8')).toBe(old)
    } finally {
      setStructuredAgentSessionHost(null)
      rmSync(profile, { recursive: true, force: true })
    }
  })

  it('moves the Home chat to the pick, to the default on reset, and refuses a teammate', async () => {
    let saved = makeTestBot({
      id: 'bot-1',
      agent: 'claude',
      folderWorkspaceId: 'home-bot-1',
      chatSessionId: 'home-chat'
    })
    const location = {
      ...HOST_TEST_LOCATION,
      workspaceId: folderWorkspaceKey(saved.folderWorkspaceId),
      workspaceKind: 'folder' as const
    }
    const cur = await createQueuedMessageTestRig({
      agent: 'claude',
      sessionId: 'home-chat',
      restartable: true,
      location,
      attach: { options: { permissionMode: 'ask' } }
    })
    try {
      // Bot writes mint operation ids from the wall clock, which in the app is the host's clock.
      vi.spyOn(Date, 'now').mockReturnValue(HOST_TEST_NOW)
      setStructuredAgentSessionHost(cur.host)
      const update = async (
        _id: string,
        edit: BotHostUpdates | ((c: Bot) => BotHostUpdates | null)
      ) => {
        const u = typeof edit === 'function' ? edit(saved) : edit
        saved = u ? { ...applyBotUpdates(saved, u), updatedAt: saved.updatedAt + 1 } : saved
        return saved
      }
      const runtime = {
        parts: {
          bots: {
            records: {
              list: () => [saved],
              workChoices: () => BOT_WORK_CHOICE_DEFAULTS,
              update,
              setHomePermissionFollowed: async (
                byBot: ReadonlyMap<string, BotHomeFollowChanges>
              ) => {
                const changes = byBot.get(saved.id)
                saved = changes
                  ? { ...saved, homePermissionFollowed: homesFollowed(saved, changes) }
                  : saved
              }
            }
          },
          host: {
            requireStore: () => ({ getSettings: () => ({ agentPermissionDefault: 'auto' }) })
          },
          chatHost: { ensureStructuredAgentSessionHost: async () => undefined }
        }
      }
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: narrow RpcContext subset exercised by updateBot.
      const owner = { runtime } as unknown as RpcContext
      const mode = () => cur.store.getRecord('home-chat')?.permissionMode
      expect(mode()).toBe('ask')

      await updateBot({ botId: 'bot-1', updates: { permissionMode: 'full-access' } }, owner)
      expect(mode()).toBe('full-access')

      // Reset to default: the Home chat takes the mode a new chat would get from Settings.
      await updateBot({ botId: 'bot-1', updates: { permissionMode: null } }, owner)
      expect(mode()).toBe('auto')

      const teammate: RpcContext = {
        ...owner,
        callerScope: { kind: 'bot-share', botId: 'bot-1', accountId: 'acct-2' }
      }
      await expect(
        updateBot({ botId: 'bot-1', updates: { permissionMode: 'full-access' } }, teammate)
      ).rejects.toThrow('Only your owner changes')
      expect(saved.permissionMode).toBeUndefined()
      expect(mode()).toBe('auto')
    } finally {
      vi.restoreAllMocks()
      setStructuredAgentSessionHost(null)
      await cur.dispose()
    }
  })

  it('leaves followed chats as they were while a team blocks full access, and moves them after', async () => {
    const { records } = heldHomeHost({ 'home-full': 'full-access', 'home-ask': 'ask' })
    const homeBot = (id: string, chatSessionId: string, followed: 'full-access' | 'ask'): Bot => {
      const { permissionMode: _pinned, ...bot } = makeTestBot({
        id,
        agent: 'claude',
        chatSessionId
      })
      return { ...bot, homePermissionFollowed: { [chatSessionId]: followed } }
    }
    let bots = [
      homeBot('bot-full', 'home-full', 'full-access'),
      homeBot('bot-ask', 'home-ask', 'ask')
    ]
    const runtime = {
      parts: {
        bots: {
          records: {
            list: () => bots,
            setHomePermissionFollowed: async (byBot: ReadonlyMap<string, BotHomeFollowChanges>) => {
              bots = bots.map((bot) => {
                const changes = byBot.get(bot.id)
                return changes
                  ? { ...bot, homePermissionFollowed: homesFollowed(bot, changes) }
                  : bot
              })
            }
          }
        },
        host: {
          requireStore: () => ({ getSettings: () => ({ agentPermissionDefault: 'full-access' }) })
        },
        chatHost: { ensureStructuredAgentSessionHost: async () => undefined }
      }
    }
    const pass = () =>
      syncDefaultBotHomePermissions(
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the runtime subset the sync reads.
        runtime as unknown as Parameters<typeof syncDefaultBotHomePermissions>[0]
      )
    setAgentFullAccessPolicy(() => true)
    try {
      await pass()
      expect(records.get('home-full')?.permissionMode).toBe('full-access')
      expect(records.get('home-ask')?.permissionMode).toBe('ask')
      expect(bots.map((bot) => bot.homePermissionFollowed)).toEqual([
        { 'home-full': 'full-access' },
        { 'home-ask': 'ask' }
      ])
      setAgentFullAccessPolicy(() => false)
      await pass()
      expect(records.get('home-ask')?.permissionMode).toBe('full-access')
      expect(bots[1]?.homePermissionFollowed).toEqual({ 'home-ask': 'full-access' })
    } finally {
      setAgentFullAccessPolicy(() => false)
      setStructuredAgentSessionHost(null)
    }
  })

  it("moves a Default bot's recorded group seats with the default and the owner's pick, never widening an unrecorded one", async () => {
    const follow = 'bot-group-member-follow'
    const unseenTight = 'bot-group-member-unseen-tight'
    const unseenDefault = 'bot-group-member-unseen-default'
    const seat = (permissionMode: string) => ({
      provider: 'claude',
      permissionMode,
      lease: { runtimeFence: null }
    })
    const records = new Map([
      [follow, seat('ask')],
      [unseenTight, seat('ask')],
      [unseenDefault, seat('auto')]
    ])
    const host = {
      deps: {
        store: {
          readOnly: false,
          deletedChats: { hasSession: () => false },
          isSessionUnreadable: () => false,
          getRecord: (id: string) => records.get(id)
        }
      },
      mutations: {
        setOption: async (
          _caller: unknown,
          params: { envelope: { sessionId: string }; value: string }
        ) => {
          records.get(params.envelope.sessionId)!.permissionMode = params.value
          return { ok: true }
        }
      }
    }
    const { permissionMode: _pinned, ...baseBot } = makeTestBot({
      id: 'bot-g',
      agent: 'claude',
      chatSessionId: null
    })
    let saved: Bot = { ...baseBot, homePermissionFollowed: { [follow]: 'ask' } }
    const member = (sessionId: string) => ({ botId: saved.id, sessionId })
    const db = new OrchestrationDb(':memory:')
    db.botGroups.ensureBotGroupTables()
    db.botGroups.records.putBotGroup({
      id: 'room',
      name: 'Room',
      hostId: 'local',
      folder: 'room',
      folderWorkspaceId: 'folder',
      revision: 1,
      createdAt: 1,
      replyMode: { kind: 'bot', botId: saved.id },
      members: [member(follow), member(unseenTight)],
      threads: [{ id: 'thread', createdAt: 1, members: [member(unseenDefault)] }]
    })
    const runtime = {
      parts: {
        bots: {
          records: {
            list: () => [saved],
            workChoices: () => BOT_WORK_CHOICE_DEFAULTS,
            update: async (
              _id: string,
              edit: BotHostUpdates | ((c: Bot) => BotHostUpdates | null)
            ) => {
              const u = typeof edit === 'function' ? edit(saved) : edit
              saved = u ? { ...applyBotUpdates(saved, u), updatedAt: saved.updatedAt + 1 } : saved
              return saved
            },
            setHomePermissionFollowed: async (byBot: ReadonlyMap<string, BotHomeFollowChanges>) => {
              const changes = byBot.get(saved.id)
              saved = changes
                ? { ...saved, homePermissionFollowed: homesFollowed(saved, changes) }
                : saved
            }
          }
        },
        host: {
          requireStore: () => ({ getSettings: () => ({ agentPermissionDefault: 'auto' }) })
        },
        orchestration: { getExistingOrchestrationDbForReceipts: () => db },
        chatHost: { ensureStructuredAgentSessionHost: async () => undefined }
      }
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the host subset the sync reads.
    setStructuredAgentSessionHost(host as unknown as StructuredAgentSessionHost)
    const sync = () =>
      syncDefaultBotHomePermissions(
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the runtime subset the sync reads.
        runtime as unknown as Parameters<typeof syncDefaultBotHomePermissions>[0]
      )
    try {
      await sync()
      expect(records.get(follow)?.permissionMode).toBe('auto')
      // A seat from before seats were followed may hold an unrecorded pick: it is kept, never widened.
      expect(records.get(unseenTight)?.permissionMode).toBe('ask')
      expect(saved.homePermissionFollowed).toEqual({
        [follow]: 'auto',
        [unseenTight]: 'picked',
        [unseenDefault]: 'auto'
      })
      await sync()
      expect(records.get(unseenTight)?.permissionMode).toBe('ask')

      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: narrow RpcContext subset exercised by updateBot.
      const owner = { runtime } as unknown as RpcContext
      await updateBot({ botId: saved.id, updates: { permissionMode: 'full-access' } }, owner)
      expect([...records.values()].map((record) => record.permissionMode)).toEqual([
        'full-access',
        'full-access',
        'full-access'
      ])
    } finally {
      db.close()
      setStructuredAgentSessionHost(null)
    }
  })
})
