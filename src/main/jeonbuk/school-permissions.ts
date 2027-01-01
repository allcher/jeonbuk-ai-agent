import { join } from 'node:path'
import type { NewChatPermissionSettings } from '#shared/agent-launch/permissions/agent-chat-permission-mode'
import type { Bot } from '#shared/bot-types'
import { botHomes } from '#shared/bots/chats/bot-home-of'
import { folderWorkspaceKey } from '#shared/workspace/identity/workspace-scope'
import { setBotChatPermissionMode } from '../bots/workspaces/bot-home-permission-sync'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import {
  getStructuredAgentSessionHost,
  onStructuredAgentSessionHostChanged
} from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { check, read, save } from './folder.mjs'
import { workroomProfiles } from './workroom-profiles.mjs'

type SchoolStore = {
  getSettings(): NewChatPermissionSettings
  updateSettings(update: NewChatPermissionSettings): void
  flushPendingOrThrowAsync(): Promise<void>
  getBots(): readonly Bot[]
}

function chatHost(): Promise<StructuredAgentSessionHost> {
  return new Promise((resolve) => {
    const connected = () => {
      const host = getStructuredAgentSessionHost()
      if (host) {
        stop()
        resolve(host)
      }
    }
    const stop = onStructuredAgentSessionHostChanged(connected)
    connected()
  })
}

function defaultBotWorkspaces(profile: string, bots: readonly Bot[]) {
  const { current, archived, open } = workroomProfiles(profile)
  const workspaces = new Map<string, Bot>()
  for (const catalog of [current, ...archived.map(open)]) {
    for (const row of catalog.rows()) {
      const bot = bots.find((entry) => entry.id === row.botId)
      // School bots never stored the inherited mode on the bot. Any override is the owner's.
      if (bot?.agent === 'opencode' && bot.hostId === 'local' && !bot.permissionMode) {
        workspaces.set(folderWorkspaceKey(bot.folderWorkspaceId), bot)
        workspaces.set(folderWorkspaceKey(`school-room-${row.id}`), bot)
      }
    }
  }
  return workspaces
}

export async function migrateSchoolPermissions(profile: string, store: SchoolStore): Promise<void> {
  const file = join(profile, 'school-permissions-v1.json')
  const previous = check(file, false, true) ? read(file) : null
  if (previous?.done) {
    return
  }
  const { agentPermissionDefault, agentPermissionOverrides, nativeChatPermissionMode } =
    store.getSettings()
  if (
    !previous &&
    !agentPermissionOverrides?.opencode &&
    (agentPermissionDefault ?? nativeChatPermissionMode) === 'full-access'
  ) {
    store.updateSettings(
      agentPermissionDefault
        ? { agentPermissionOverrides: { ...agentPermissionOverrides, opencode: 'ask' } }
        : { nativeChatPermissionMode: 'ask' }
    )
    await store.flushPendingOrThrowAsync()
    save(file, { done: false })
  }
  const settings = store.getSettings()
  const choice =
    settings.agentPermissionOverrides?.opencode ??
    settings.agentPermissionDefault ??
    settings.nativeChatPermissionMode
  const workspaces =
    choice === 'ask' ? defaultBotWorkspaces(profile, store.getBots()) : new Map<string, Bot>()
  const failed: string[] = []
  if (workspaces.size) {
    const host = await chatHost()
    const chats = host.deps.store
    if (chats.readOnly) {
      return
    }
    // Orca follows the default on Home chats itself. Other tabs keep the mode they started on.
    for (const { sessionId, location } of chats.listConversations()) {
      const bot = workspaces.get(location.workspaceId)
      if (
        !bot ||
        location.executionHostId !== 'local' ||
        botHomes(bot).some((home) => home.sessionId === sessionId) ||
        (previous?.pending && !previous.pending.includes(sessionId)) ||
        chats.deletedChats.hasSession(sessionId)
      ) {
        continue
      }
      const record = chats.getRecord(sessionId)
      if (
        record?.provider === 'opencode' &&
        record.permissionMode === 'full-access' &&
        !(await setBotChatPermissionMode(host, bot, sessionId, record, 'ask'))
      ) {
        failed.push(sessionId)
      }
    }
  }
  save(file, failed.length ? { pending: failed } : { done: true })
}
