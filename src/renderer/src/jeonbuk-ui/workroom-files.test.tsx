// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { FsChangedPayload } from '#shared/file-watch/filesystem-change-event'
import type { SchoolDesk } from '#shared/jeonbuk-folders'
import { subscribeFileExplorerWatch } from '@/components/right-sidebar/file-explorer/watching/file-explorer-watch-transport'
import type { HeldWatchRoots } from '@/lib/editor/external-changes/watching/editor-external-watch-local-roots'
import { showRoomFiles, useRoomFiles, useShownRoomWatches } from './workroom-files'

const mode = vi.hoisted(() => ({ jeonbukUI: true }))
vi.mock('./mode', () => ({
  get jeonbukUI() {
    return mode.jeonbukUI
  }
}))
vi.mock('@/lib/bots/workspaces/bot-workspace', () => ({
  useBotForWorkspace: (id: string | null) => (id ? { id: 'bot', hostId: 'local' } : null)
}))

const room = 'C:\\작업실\\모임'
let tell: Set<() => void>
let heard: FsChangedPayload[]
let stop: () => void
let watched: string[]
let emit: ((payload: FsChangedPayload) => void) | undefined
const relisted = {
  worktreePath: room,
  events: [{ kind: 'overflow', absolutePath: room }],
  resync: true
}
const desk = {
  rows: [{ id: 'row', botId: 'bot', name: '모임', role: 'folder', root: room }]
} as unknown as SchoolDesk

beforeEach(() => {
  mode.jeonbukUI = true
  tell = new Set()
  heard = []
  watched = []
  Object.assign(window, {
    api: {
      app: {
        onSchoolFilesChanged(fn: () => void) {
          tell.add(fn)
          return () => tell.delete(fn)
        }
      },
      fs: {
        onFsChanged(fn: (payload: FsChangedPayload) => void) {
          emit = fn
          return () => {}
        },
        async watchWorktree({ worktreePath }: { worktreePath: string }) {
          watched.push(worktreePath)
          return 'watching'
        },
        async unwatchWorktree({ worktreePath }: { worktreePath: string }) {
          watched.splice(watched.indexOf(worktreePath), 1)
        }
      }
    }
  })
  // The file tree's own local subscription.
  stop = subscribeFileExplorerWatch(null, null, (payload) => heard.push(payload))
})
afterEach(() => {
  stop()
  cleanup()
})

it('relists the shown folder through the original file tree when a bot changes a file', () => {
  const { result, unmount } = renderHook(() => useRoomFiles('home', 'C:\\home', true))
  act(() => showRoomFiles(desk))
  expect(result.current).toBe(room)
  tell.forEach((fn) => fn())
  expect(heard).toEqual([relisted])
  unmount()
  expect(tell.size).toBe(0)
})

it('watches the shown folder itself, so files put in from outside appear', async () => {
  const roots: { current: HeldWatchRoots } = { current: new Map() }
  const owner = renderHook(() => useShownRoomWatches(roots))
  expect(watched).toEqual([])
  const panel = renderHook(({ open }) => useRoomFiles('home', 'C:\\home', open), {
    initialProps: { open: true }
  })
  await act(async () => showRoomFiles(desk))
  expect(watched).toEqual([room])
  // Whatever arrived before the watch stood is listed once it does.
  expect(heard).toEqual([relisted])
  const added: FsChangedPayload = {
    worktreePath: room,
    events: [{ kind: 'create', absolutePath: `${room}\\모임안내.hwpx` }]
  }
  emit?.(added)
  expect(heard).toEqual([relisted, added])

  await act(async () => panel.rerender({ open: false }))
  expect(watched).toEqual([])
  await act(async () => panel.rerender({ open: true }))
  expect(watched).toEqual([room])
  expect(heard).toEqual([relisted, added, relisted])
  panel.unmount()
  owner.unmount()
  expect(watched).toEqual([])
})

it('leaves the original Orca file tree to its own watcher', async () => {
  mode.jeonbukUI = false
  const roots: { current: HeldWatchRoots } = { current: new Map() }
  renderHook(() => useShownRoomWatches(roots))
  const { result } = renderHook(() => useRoomFiles('home', 'C:\\home', true))
  await act(async () => {})
  expect(result.current).toBe('C:\\home')
  expect(tell.size).toBe(0)
  expect(watched).toEqual([])
})
