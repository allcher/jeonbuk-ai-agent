import { isAbsolute, join, resolve } from 'node:path'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '#shared/execution-host/execution-host'
import { resolveFolderWorkspaceRowHost } from '#shared/folder-workspaces/folder-workspace-execution-host'
import { splitWorktreeIdForFilesystem } from '#shared/worktree/id'
import type { Store } from '../persistence/loading-store/store'
import { isNativeHome } from './native-home.mjs'

type WorkspaceStore = Pick<
  Store,
  'getBots' | 'getFolderWorkspaces' | 'getProjectGroups' | 'getRepos' | 'getAllWorktreeMetaForHost'
>

export function schoolWorkspaceRoot(
  store: WorkspaceStore,
  profile: string,
  requested: unknown
): string {
  if (typeof requested !== 'string' || !isAbsolute(requested)) {
    throw new Error('작업 폴더를 먼저 열어 주세요.')
  }
  const root = resolve(requested)
  const same = (path: string) => isAbsolute(path) && resolve(path) === root
  if (isNativeHome(profile, root)) {
    if (
      store
        .getBots()
        .some((bot) => bot.agent === 'opencode' && same(join(profile, 'bots', bot.folder)))
    ) {
      return root
    }
  } else {
    const repos = store.getRepos()
    const folders = store.getFolderWorkspaces()
    const catalog = { folderWorkspaces: folders, projectGroups: store.getProjectGroups(), repos }
    if (
      folders.some(
        (row) =>
          same(row.folderPath) && resolveFolderWorkspaceRowHost(catalog, row).kind === 'local'
      )
    ) {
      return root
    }
    const local = repos.filter((repo) => getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID)
    if (local.some((repo) => same(repo.path))) {
      return root
    }
    for (const id of Object.keys(store.getAllWorktreeMetaForHost(LOCAL_EXECUTION_HOST_ID))) {
      const row = splitWorktreeIdForFilesystem(id)
      if (row && local.some((repo) => repo.id === row.repoId) && same(row.worktreePath)) {
        return root
      }
    }
  }
  throw new Error('이 폴더를 작업공간에 추가해 주세요.')
}
