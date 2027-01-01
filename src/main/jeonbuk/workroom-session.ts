import type { Bot } from '#shared/bot-types'
import type { SchoolRow } from '#shared/jeonbuk-folders'
import type { WorkspaceSessionState } from '#shared/workspace-session/workspace-session-state-types'
import {
  folderWorkspaceKey,
  getActiveSidebarWorkspaceId
} from '#shared/workspace/identity/workspace-scope'
import { botOfHomeWorkspace } from '#shared/bots/workspaces/bot-homes'

type RoomBot = Pick<Bot, 'id' | 'folderWorkspaceId'>
type Room = {
  bots: () => readonly RoomBot[]
  rows: () => Promise<readonly SchoolRow[]>
}
let room: Room | undefined

export function bindRoomSession(source: Room): void {
  room = source
}

export async function hiddenRoomBot(workspace: string | undefined): Promise<boolean> {
  if (!room || !workspace) {
    return false
  }
  const bot = botOfHomeWorkspace(room.bots(), workspace)
  return !!bot && !(await room.rows()).some((row) => row.botId === bot.id && !row.outside)
}

// Change only the initial selection. The bot's saved tabs still belong to its own workspace.
export async function restoreRoomSession(
  session: WorkspaceSessionState
): Promise<WorkspaceSessionState> {
  const active = getActiveSidebarWorkspaceId(
    session.activeWorkspaceKey ?? null,
    session.activeWorktreeId
  )
  if (!room || !active || !(await hiddenRoomBot(active))) {
    return session
  }
  const assistant = (await room.rows()).find((row) => row.role === 'assistant')
  const bot = room.bots().find((entry) => entry.id === assistant?.botId)
  const home = bot ? folderWorkspaceKey(bot.folderWorkspaceId) : null
  return {
    ...session,
    activeRepoId: null,
    activeWorktreeId: home,
    activeWorkspaceKey: home,
    activeWorkspaceExecutionHostId: home ? 'local' : null,
    activeTabId: home ? (session.activeTabIdByWorktree?.[home] ?? null) : null
  }
}
