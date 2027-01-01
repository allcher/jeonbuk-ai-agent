import { useEffect, useSyncExternalStore, type RefObject } from 'react'
import {
  acquireWatchRoot,
  localWatchRoot,
  releaseWatchRoot,
  type HeldWatchRoots
} from '@/lib/editor/external-changes/watching/editor-external-watch-local-roots'
import {
  markWorktreeCatchUpPayload,
  ORCA_WORKTREE_FILE_CHANGE_EVENT,
  type WorktreeFileChangeEventDetail
} from '@/runtime/files/watching/worktree-file-change-event'
import type { SchoolDesk } from '#shared/jeonbuk-folders'
import { useBotForWorkspace } from '@/lib/bots/workspaces/bot-workspace'
import { jeonbukUI } from './mode'

const changed = 'school-room-paths'
let folderNames = new Map<string, string>()
let assistantId: string | undefined
/** The left list's names by bot id. A chat keeps the name a bot had then; this is its name now. */
let listNames: ReadonlyMap<string, string> = new Map()
let paths = new Map<string, string>()
export function showRoomFiles({ rows, intake }: SchoolDesk) {
  if (!jeonbukUI) {
    return
  }
  assistantId = rows.find((row) => row.role === 'assistant')?.botId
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
  const names = new Map(rows.map((row) => [row.botId, row.name]))
  // The desk is read every few seconds; the same names keep their map, so no chat row redraws.
  if (
    names.size !== listNames.size ||
    [...names].some(([id, name]) => listNames.get(id) !== name)
  ) {
    listNames = names
  }
  window.dispatchEvent(new Event(changed))
}
function subscribe(callback: () => void) {
  window.addEventListener(changed, callback)
  return () => window.removeEventListener(changed, callback)
}
export function useRoomFolderName(id: string | undefined) {
  return useSyncExternalStore(subscribe, () => (jeonbukUI && id ? folderNames.get(id) : undefined))
}
export function useRoomAssistant(id: string | undefined) {
  return useSyncExternalStore(subscribe, () => jeonbukUI && !!id && id === assistantId)
}
/** What the left list calls each bot; empty in the original Orca app. */
export function useListNames() {
  return useSyncExternalStore(subscribe, () => listNames)
}
const shownChanged = 'school-room-shown'
const shownRooms = new Map<string, number>()
let shownKey = '[]'
function countRoom(path: string, change: 1 | -1) {
  const count = (shownRooms.get(path) ?? 0) + change
  if (count > 0) {
    shownRooms.set(path, count)
  } else {
    shownRooms.delete(path)
  }
  shownKey = JSON.stringify([...shownRooms.keys()].sort())
  window.dispatchEvent(new Event(shownChanged))
}
function subscribeShown(callback: () => void) {
  window.addEventListener(shownChanged, callback)
  return () => window.removeEventListener(shownChanged, callback)
}

/** Relists the shown folder the way Orca catches up after a watch restarts. */
function relist(worktreePath: string) {
  const payload = markWorktreeCatchUpPayload({
    worktreePath,
    events: [{ kind: 'overflow', absolutePath: worktreePath }],
    resync: true
  })
  window.dispatchEvent(
    new CustomEvent<WorktreeFileChangeEventDetail>(ORCA_WORKTREE_FILE_CHANGE_EVENT, {
      detail: { payload, runtimeEnvironmentId: null }
    })
  )
}

/**
 * Watches the folders shown to the teacher. Orca watches only a bot's home, so files put into its
 * work folder from outside would never appear. The window's one watch owner counts these roots too.
 */
export function useShownRoomWatches(heldWatchRootsRef: RefObject<HeldWatchRoots>) {
  const key = useSyncExternalStore(subscribeShown, () => shownKey)
  useEffect(() => {
    const held = heldWatchRootsRef.current
    const roots = (JSON.parse(key) as string[]).map(localWatchRoot)
    let live = true
    for (const root of roots) {
      void acquireWatchRoot(held, root, (error) =>
        console.warn('[filesystem-watch] failed to watch the shown work folder', error)
      ).then(() => {
        // Files that arrived between the first listing and this watch reached nobody.
        if (live) {
          relist(root.worktreePath)
        }
      })
    }
    return () => {
      live = false
      for (const root of roots) {
        releaseWatchRoot(held, root)
      }
    }
  }, [key, heldWatchRootsRef])
}

export function useRoomFiles(active: string | null, original: string | null, visible: boolean) {
  const bot = useBotForWorkspace(jeonbukUI ? active : null)
  const worktreePath = useSyncExternalStore(subscribe, () =>
    jeonbukUI ? (bot?.hostId === 'local' ? (paths.get(bot.id) ?? null) : null) : original
  )
  const room = jeonbukUI && visible ? worktreePath : null
  useEffect(() => {
    if (!room) {
      return
    }
    countRoom(room, 1)
    // A bot's own changes also arrive here, so they show even where no watch can be installed.
    const off = window.api.app.onSchoolFilesChanged?.(() => relist(room))
    return () => {
      off?.()
      countRoom(room, -1)
    }
  }, [room])
  return worktreePath
}
