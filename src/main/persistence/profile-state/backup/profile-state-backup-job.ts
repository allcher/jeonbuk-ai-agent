import { openProfileStateDatabaseReadOnly } from '../database/profile-state-database'
import { writeProfileStateDatabaseSnapshotAsync } from '../database/profile-state-database-snapshot'
import { validateProfileStateSnapshot } from '../documents/profile-state-documents'
import { readProfileStateDomainsWithRevisionFromDatabase } from '../documents/profile-state-domain-reader'
import { isPlainRecord } from '#shared/validation/plain-record'

export type ProfileStateBackupJob = {
  databasePath: string
  profileId: string
  targetPath: string
  temporaryPath?: string
  compareRosterWith?: string
}

function roster(db: ReturnType<typeof openProfileStateDatabaseReadOnly>['db']): string {
  const result = readProfileStateDomainsWithRevisionFromDatabase(db, ['bots'])
  if (result.kind === 'unreadable') {
    throw result.error
  }
  const bots: unknown = result.values.get('bots') ?? []
  if (!Array.isArray(bots)) {
    throw new Error('Invalid bot list')
  }
  return JSON.stringify(
    bots
      .map((bot: unknown) => {
        if (!isPlainRecord(bot) || typeof bot.id !== 'string' || typeof bot.name !== 'string') {
          throw new Error('Invalid bot record')
        }
        return JSON.stringify([bot.id, bot.name])
      })
      .sort()
  )
}

/** Retain connections through snapshot copy and strict validation. */
export async function writeProfileStateBackup(job: ProfileStateBackupJob): Promise<void> {
  const opened = openProfileStateDatabaseReadOnly(job.databasePath, job.profileId)
  try {
    if (job.compareRosterWith) {
      const previous = openProfileStateDatabaseReadOnly(job.compareRosterWith, job.profileId)
      try {
        if (roster(previous.db) === roster(opened.db)) {
          return
        }
      } finally {
        previous.db.close()
      }
    }
    await writeProfileStateDatabaseSnapshotAsync(opened.db, job.targetPath, {
      temporaryPath: job.temporaryPath,
      validateStagedSnapshot: (stagingPath) =>
        validateProfileStateBackup(stagingPath, job.profileId)
    })
  } finally {
    opened.db.close()
  }
}

function validateProfileStateBackup(path: string, profileId: string): void {
  const snapshot = openProfileStateDatabaseReadOnly(path, profileId)
  try {
    validateProfileStateSnapshot(snapshot.db)
  } finally {
    snapshot.db.close()
  }
}
