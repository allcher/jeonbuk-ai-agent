import type { Store } from '../persistence/loading-store/store'
import { basename, join } from 'node:path'
import type { Bot } from '#shared/bot-types'
import { botsHomeCreateInput } from '../bots/core/bot-home-allocation'
import {
  assertBotOwnsHome,
  localBotHomeFilesystem,
  writeBotHome
} from '../bots/workspaces/bot-home'
import { check } from './folder.mjs'
import type { SchoolDesk } from '#shared/jeonbuk-folders'
import { roomMember } from './workroom.mjs'
import { safeRoot, type locations } from './locations.mjs'

// Keep the chat's workspace id when only its home was missing from a restored snapshot.
export async function restoreRoomBotHome(
  store: Store,
  profile: string,
  bot: Bot
): Promise<boolean> {
  if (
    bot.hostId !== 'local' ||
    bot.agent !== 'opencode' ||
    !bot.folder ||
    basename(bot.folder) !== bot.folder ||
    /[\\/:]/.test(bot.folder) ||
    /^\.+$/.test(bot.folder)
  ) {
    return false
  }
  const root = join(profile, 'bots')
  const path = join(root, bot.folder)
  const workspace = store.getFolderWorkspace(bot.folderWorkspaceId)
  if (workspace && (workspace.connectionId || workspace.folderPath !== path)) {
    return false
  }
  const exists = check(root, true, true) && check(path, true, true)
  if (exists && workspace) {
    return false
  }
  if (exists) {
    check(join(path, 'bot.json'), false)
    await assertBotOwnsHome(localBotHomeFilesystem, path, bot.id)
  } else {
    if (!(await localBotHomeFilesystem.reserveDirectory(path))) {
      return false
    }
    check(path, true)
    await writeBotHome(localBotHomeFilesystem, path, bot)
  }
  if (!workspace && !store.getFolderWorkspace(bot.folderWorkspaceId)) {
    store.createFolderWorkspace({
      ...botsHomeCreateInput(store, root, { name: bot.name, folderPath: path, agent: bot.agent }),
      workspaceId: bot.folderWorkspaceId
    })
    await store.flushPendingOrThrowAsync()
  }
  return true
}

// Use a group with no parent path so only individually registered directories are listed.
export function registerRoomFiles(
  store: Store,
  profile: string,
  places: ReturnType<typeof locations>,
  desk: Pick<SchoolDesk, 'rows' | 'intake'>
) {
  for (const row of desk.rows) {
    const path = row.role === 'assistant' ? desk.intake : row.root
    if (!path || row.outside || !roomMember(path)) {
      continue
    }
    const id = `school-room-${row.id}`
    const existing = store.getFolderWorkspace(id)
    if (existing?.folderPath === path && existing.name === row.name) {
      continue
    }
    let folderPath
    try {
      folderPath = safeRoot(path, profile, places)
    } catch {
      continue
    }
    if (existing) {
      store.updateFolderWorkspace(id, { name: row.name, folderPath })
      continue
    }
    const group =
      store
        .getProjectGroups()
        .find(
          (g) =>
            g.name === '작업실' &&
            !g.connectionId &&
            !g.parentPath &&
            !g.parentGroupId &&
            (!g.executionHostId || g.executionHostId === 'local')
        ) ?? store.createProjectGroup({ name: '작업실', createdFrom: 'manual' })
    store.createFolderWorkspace({
      workspaceId: id,
      projectGroupId: group.id,
      name: row.name,
      folderPath
    })
  }
}
