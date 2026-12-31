import { useSyncExternalStore } from 'react'
import type { SchoolDesk } from '#shared/jeonbuk-folders'
import { useBotForWorkspace } from '@/lib/bots/workspaces/bot-workspace'
import { jeonbukUI } from './mode'

const changed = 'school-room-paths'
let folderNames = new Map<string, string>()
let paths = new Map<string, string>()
export function showRoomFiles({ rows, intake }: SchoolDesk) {
  if (!jeonbukUI) {
    return
  }
  const next = new Map<string, string>()
  for (const row of rows) {
    const root = row.role === 'assistant' ? intake : row.root
    if (root && !row.outside) {
      next.set(row.botId, root)
    }
  }
  folderNames = new Map(
    rows.filter((row) => row.role === 'folder' && !row.outside).map((row) => [row.botId, row.name])
  )
  paths = next
  window.dispatchEvent(new Event(changed))
}
function subscribe(callback: () => void) {
  window.addEventListener(changed, callback)
  return () => window.removeEventListener(changed, callback)
}
export function useRoomFolderName(id: string | undefined) {
  return useSyncExternalStore(subscribe, () => (jeonbukUI && id ? folderNames.get(id) : undefined))
}
export function useRoomFiles(active: string | null, original: string | null) {
  const bot = useBotForWorkspace(jeonbukUI ? active : null)
  return useSyncExternalStore(subscribe, () =>
    jeonbukUI ? (bot?.hostId === 'local' ? (paths.get(bot.id) ?? null) : null) : original
  )
}
