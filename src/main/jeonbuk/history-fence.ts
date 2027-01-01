import { join } from 'node:path'
import { splitOrcaJournalSessionPath } from '#shared/ai-vault/session-display/orca-journal-session-path'
import type { AiVaultListArgs } from '#shared/ai-vault/contracts/ai-vault-types'
import {
  isPathInsideOrEqual,
  normalizeRuntimePathForComparison
} from '#shared/file-access/cross-platform-path'
import { journalDomainDatabasePath } from '../native-chat/agent-session-journal/database/journal-host-database'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import { isTeacherMode } from './mode'
import { schoolWorkroom } from './workroom-root.mjs'

/** Teacher mode lists only this app's own chats, held in the 작업실 or in a bot's home. */
function teacherFolders(): string[] {
  const room = schoolWorkroom()
  return [join(getProfileUserDataPath(), 'bots'), ...(room ? [room] : [])]
}

/** Null means that nothing asked for is inside the teacher's folders. */
export function fenceHistoryList(args?: AiVaultListArgs): AiVaultListArgs | undefined | null {
  if (!isTeacherMode()) {
    return args
  }
  const folders = teacherFolders()
  const asked = args?.scopePaths ?? []
  const scopePaths = asked.length
    ? [
        ...new Set([
          ...asked.filter((path) => folders.some((folder) => isPathInsideOrEqual(folder, path))),
          ...folders.filter((folder) => asked.some((path) => isPathInsideOrEqual(path, folder)))
        ])
      ]
    : folders
  return scopePaths.length ? { ...args, scopePaths, scopeOnly: true } : null
}

/** One conversation may be opened only if this app keeps it. Other programs' files stay closed. */
export function mayOpenHistory(filePath: unknown): boolean {
  if (!isTeacherMode()) {
    return true
  }
  const saved = typeof filePath === 'string' ? splitOrcaJournalSessionPath(filePath) : null
  return (
    !!saved &&
    normalizeRuntimePathForComparison(saved.dbPath) ===
      normalizeRuntimePathForComparison(journalDomainDatabasePath(getProfileUserDataPath()))
  )
}
