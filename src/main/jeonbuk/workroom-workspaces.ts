import type { Store } from '../persistence/loading-store/store'
import type { SchoolDesk } from '#shared/jeonbuk-folders'
import { roomMember } from './workroom.mjs'
import { safeRoot, type locations } from './locations.mjs'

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
