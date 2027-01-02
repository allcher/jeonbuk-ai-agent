import type { MessageBoxOptions, MessageBoxReturnValue } from 'electron'
import { basename, dirname, join } from 'node:path'
import { invalidateSchoolDefaults } from './school-defaults'
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync
} from 'node:fs'
import { isPlainRecord } from '#shared/validation/plain-record'
import type {
  ProfileStateExportsResult,
  ProfileStateRecoverySelector
} from '#shared/orca-profiles/profile-state-recovery-command'
import { renameDurableSync } from '../filesystem/durable-file-write'
import { isSqliteStorageFailure } from '../sqlite/sqlite-read-failure'
import { profileHasPendingProjectMove } from '../orca-profiles/project-transfer/profile-project-move-record'
import { invalidateHttp1CompatibilityMarker } from '../startup/network-compatibility/http1-compatibility-marker'
import type { ProfileStateMaintenance } from '../persistence/profile-state/access/profile-state-access'
import {
  createProfileStateDatabaseBackupId,
  profileStateDatabaseBackupFiles,
  profileStateDatabaseBackupPath
} from '../persistence/profile-state/backup/profile-state-backup-path'
import { profileStatePreMigrationBackupPath } from '../persistence/profile-state/backup/profile-state-pre-migration-backup'
import { profileStateAuthorityMarkerPath } from '../persistence/profile-state/database/profile-state-authority-marker'
import { profileStateDatabaseFiles } from '../persistence/profile-state/database/profile-state-storage-classification'
import {
  isNonCorruptProfileStateOpenError,
  ProfileStateDatabaseOpenError
} from '../persistence/profile-state/database/profile-state-database-errors'
import {
  parseProfileStateRoot,
  ProfileStateDocumentCorruptionError
} from '../persistence/profile-state/documents/profile-state-document-validation'
import { profileStateJsonExportPath } from '../persistence/profile-state/legacy-json/profile-state-export-path'
import {
  PROFILE_STATE_LEGACY_BACKUP_COUNT,
  profileStateLegacyBackupPath
} from '../persistence/profile-state/legacy-json/profile-state-legacy-backup-path'
import { ProfileStateSqliteAuthority } from '../persistence/profile-state/profile-state-sqlite-authority'
import { quarantineProfileStateDatabase } from '../persistence/profile-state/recovery/profile-state-database-quarantine'
import { validateRecoverySnapshot } from '../persistence/profile-state/recovery/profile-state-database-recovery'
import {
  getProfileStateExports,
  rollbackProfileState
} from '../persistence/profile-state/recovery/profile-state-recovery-command'
import { copyProfileStateRecoveryFile } from '../persistence/profile-state/recovery/profile-state-recovery-copy'

type Point = {
  path: string
  time: number
  selector:
    | Extract<ProfileStateRecoverySelector, { kind: 'sqlite' | 'json' | 'current-json' }>
    | 'migration'
    | 'legacy'
}

export type SchoolRecoveryRequest = {
  userDataPath: string
  profileId: string
  schoolRecovery: string
}

export function isSchoolRecoveryRequest(value: unknown): value is SchoolRecoveryRequest {
  return (
    isPlainRecord(value) &&
    typeof value.schoolRecovery === 'string' &&
    typeof value.profileId === 'string' &&
    typeof value.userDataPath === 'string'
  )
}

type Show = (options: MessageBoxOptions) => Promise<MessageBoxReturnValue>
const title = '저장 파일을 읽지 못했습니다'
export const schoolRecoveryFailed: MessageBoxOptions = {
  type: 'error',
  title,
  message: '저장 파일을 되살리지 못했습니다.',
  detail:
    '프로그램을 모두 닫고 다시 켜 주세요. 같은 일이 계속되면 프로그램을 알려 준 사람에게 도움을 요청하세요.',
  buttons: ['종료']
}

function legacyFiles(dataFile: string): string[] {
  return Array.from({ length: PROFILE_STATE_LEGACY_BACKUP_COUNT }, (_, i) =>
    profileStateLegacyBackupPath(dataFile, i)
  ).filter(existsSync)
}

function recoveryPoints(profile: ProfileStateExportsResult): Point[] {
  const { databaseFile, dataFile } = profile
  const points: Point[] = profile.backups.map(({ path, createdAtMs, id }) => ({
    path,
    time: createdAtMs,
    selector: { kind: 'sqlite', backupId: id }
  }))
  const migration = profileStatePreMigrationBackupPath(databaseFile)
  if (existsSync(migration)) {
    points.push({ path: migration, time: lstatSync(migration).mtimeMs, selector: 'migration' })
  }
  for (const path of profile.exportPaths) {
    const revision = Number(path.split('.').at(-2))
    if (profileStateJsonExportPath(dataFile, revision) === path) {
      points.push({ path, time: lstatSync(path).mtimeMs, selector: { kind: 'json', revision } })
    }
  }
  for (const path of [dataFile, ...legacyFiles(dataFile)].filter(existsSync)) {
    points.push({
      path,
      time: lstatSync(path).mtimeMs,
      selector: path === dataFile ? { kind: 'current-json' } : 'legacy'
    })
  }
  return points.sort((a, b) => b.time - a.time)
}

function checkPoint(point: Point, profileId: string): void {
  if (!lstatSync(point.path).isFile()) {
    throw new Error('Not a regular recovery file')
  }
  if (
    point.selector === 'migration' ||
    (point.selector !== 'legacy' && point.selector.kind === 'sqlite')
  ) {
    // Even a read-only SQLite open can create -shm for a WAL file. Backups must use DELETE.
    const fd = openSync(point.path, 'r')
    try {
      const mode = Buffer.alloc(2)
      if (
        readSync(fd, mode, 0, 2, 18) !== 2 ||
        mode[0] !== 1 ||
        mode[1] !== 1 ||
        profileStateDatabaseFiles(point.path).slice(1).some(existsSync)
      ) {
        throw new Error('Not a standalone backup')
      }
    } finally {
      closeSync(fd)
    }
    validateRecoverySnapshot(point.path, profileId)
  } else {
    parseProfileStateRoot(readFileSync(point.path, 'utf8'))
  }
}

function storageFailure(error: unknown): boolean {
  return (
    isNonCorruptProfileStateOpenError(error) ||
    isSqliteStorageFailure(error instanceof ProfileStateDatabaseOpenError ? error.cause : error) ||
    (error instanceof Error &&
      'code' in error &&
      ['EACCES', 'EPERM', 'EIO', 'EBUSY'].includes(String(error.code)))
  )
}

function inspect(userDataPath: string, profileId: string) {
  const profile = getProfileStateExports(userDataPath)
  if (profile.profileId !== profileId || profileHasPendingProjectMove(profileId, userDataPath)) {
    throw new Error('Profile changed or busy')
  }
  const points: Point[] = []
  for (const point of recoveryPoints(profile)) {
    try {
      checkPoint(point, profileId)
      points.push(point)
      if (points.length === 2) {
        break
      }
    } catch (error) {
      if (storageFailure(error)) {
        throw error
      }
    }
  }
  const stamp = (path: string) => {
    const { size, mtimeMs } = lstatSync(path)
    return [basename(path), size, mtimeMs]
  }
  const schoolRecovery = JSON.stringify([
    profileStateDatabaseFiles(profile.databaseFile).filter(existsSync).map(stamp),
    points.map(({ path }) => stamp(path))
  ])
  return { profile, points, schoolRecovery }
}

export async function chooseSchoolRecovery(
  userDataPath: string,
  profileId: string,
  show: Show
): Promise<SchoolRecoveryRequest | undefined> {
  try {
    const { points, schoolRecovery } = inspect(userDataPath, profileId)
    const newest = points[0]
    const detail = newest
      ? `작업실에 있는 파일은 그대로 있습니다. 프로그램의 봇 목록과 설정을 적어 둔 파일만 깨졌습니다. ${new Date(newest.time).toLocaleString('ko-KR')}에 저장해 둔 것으로 되살릴 수 있습니다. 그 뒤에 바꾼 봇 이름과 설정은 되살아나지 않습니다.`
      : '되살릴 것이 없습니다. 새로 시작하면 설정은 처음으로 돌아가고, 봇은 작업실의 폴더를 보고 다시 만듭니다. 작업실의 파일은 그대로 있습니다.'
    const { response } = await show({
      type: 'warning',
      title,
      message: title,
      detail: `${detail} 앞 대화는 보이지 않을 수 있습니다.`,
      defaultId: 1,
      cancelId: 1,
      buttons: [newest ? '되살리고 다시 켜기' : '새로 시작하기', '종료']
    })
    return response === 0 ? { userDataPath, profileId, schoolRecovery } : undefined
  } catch {
    await show(schoolRecoveryFailed)
    return undefined
  }
}

function startFresh(userDataPath: string, profile: ProfileStateExportsResult): void {
  const { dataFile, databaseFile, profileId } = profile
  const retained = [
    dataFile,
    ...legacyFiles(dataFile),
    ...profile.exportPaths,
    ...profileStateDatabaseBackupFiles(databaseFile),
    ...profileStateDatabaseFiles(profileStatePreMigrationBackupPath(databaseFile)),
    profileStateAuthorityMarkerPath(databaseFile)
  ].filter(existsSync)
  const files = [...profileStateDatabaseFiles(databaseFile).filter(existsSync), ...retained]
  if (files.some((path) => !lstatSync(path).isFile())) {
    throw new Error('Unexpected profile file')
  }
  const saved = quarantineProfileStateDatabase(
    databaseFile,
    profileId,
    undefined,
    'school-start-fresh',
    retained
  )
  const originals = join(saved.directory, 'originals')
  mkdirSync(originals, { mode: 0o700 })
  invalidateHttp1CompatibilityMarker(userDataPath)
  // Keep the authority marker until the damaged database and all its sidecars are out of the way.
  for (const path of files) {
    renameDurableSync(path, join(originals, basename(path)))
  }
}

function restorePoint(
  userDataPath: string,
  profile: ProfileStateExportsResult,
  point: Point,
  maintenance: ProfileStateMaintenance
) {
  let selector = point.selector
  if (selector === 'migration') {
    const backupId = createProfileStateDatabaseBackupId(Math.floor(point.time))
    copyProfileStateRecoveryFile(
      point.path,
      profileStateDatabaseBackupPath(profile.databaseFile, backupId)
    )
    selector = { kind: 'sqlite', backupId }
  } else if (selector === 'legacy') {
    const revision = Date.now()
    copyProfileStateRecoveryFile(point.path, profileStateJsonExportPath(profile.dataFile, revision))
    selector = { kind: 'json', revision }
  }
  return rollbackProfileState(userDataPath, selector, maintenance, profile.profileId)
}

export function recoverSchoolProfile(
  request: SchoolRecoveryRequest,
  maintenance: ProfileStateMaintenance
): void {
  const { userDataPath, profileId } = request
  const { profile, points, schoolRecovery } = inspect(userDataPath, profileId)
  maintenance.assertProfile(profileId, profile.dataFile, profile.databaseFile)
  if (request.schoolRecovery !== schoolRecovery) {
    throw new Error('Recovery files changed')
  }
  if (existsSync(profile.databaseFile)) {
    const authority = new ProfileStateSqliteAuthority(profile.databaseFile, profileId)
    try {
      authority.readInitialState()
      throw new Error('The current profile is readable')
    } catch (error) {
      if (
        storageFailure(error) ||
        (!(error instanceof ProfileStateDatabaseOpenError && error.code === 'unreadable') &&
          !(error instanceof ProfileStateDocumentCorruptionError))
      ) {
        throw error
      }
    } finally {
      authority.close()
    }
  }
  const [first, second] = points
  invalidateSchoolDefaults(userDataPath, dirname(profile.dataFile))
  if (!first) {
    startFresh(userDataPath, profile)
    return
  }
  const restored = restorePoint(userDataPath, profile, first, maintenance)
  try {
    checkPoint({ ...first, path: restored.restoredPath }, profileId)
  } catch (error) {
    if (!second || storageFailure(error)) {
      throw error
    }
    // Whole-file rollback may have archived the next candidate alongside the damaged database.
    if (!existsSync(second.path)) {
      copyProfileStateRecoveryFile(
        join(restored.quarantineDirectory, basename(second.path)),
        second.path
      )
    }
    const retry = restorePoint(userDataPath, profile, second, maintenance)
    checkPoint({ ...second, path: retry.restoredPath }, profileId)
  }
}
