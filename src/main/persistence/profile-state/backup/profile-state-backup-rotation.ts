import { lstat, rm } from 'node:fs/promises'
import {
  createProfileStateDatabaseBackupId,
  profileStateDatabaseBackupPath,
  profileStateDatabaseBackupsAsync,
  type ProfileStateDatabaseBackup
} from './profile-state-backup-path'
import { runProfileStateBackup } from './profile-state-backup-worker'
import { removeAbandonedProfileStateBackupFiles } from './profile-state-backup-temporary-files'
import { monotonicNow } from '#shared/concurrency/deadline-settle-notifier'
import { isFileMissing } from '#shared/errors/errno-code'
import { isTeacherMode } from '../../../jeonbuk/mode'

const BACKUP_COUNT = 5
const BACKUP_INTERVAL_MS = 60 * 60 * 1000
const BACKUP_RETRY_MS = 60 * 1000
const BOT_INTERVAL_MS = 10 * 60 * 1000
const DAY_MS = 24 * BACKUP_INTERVAL_MS

/** Immutable generations keep every previous recovery point until publication succeeds. */
export class ProfileStateBackupRotation {
  private pending: Promise<void> | undefined
  private botsWaiting = false
  private botTimer?: ReturnType<typeof setTimeout>
  private nextBotAttempt?: { wall: number; elapsed: number }
  private stopped = false
  private readonly cancellation = new AbortController()
  private nextAttempt: { wall: number; elapsed: number } | undefined
  private lastScheduledBackupId: string | undefined

  constructor(
    private readonly databasePath: string,
    private readonly profileId: string,
    private readonly now: () => number = Date.now,
    private readonly runBackup = runProfileStateBackup,
    private readonly elapsedNow = monotonicNow
  ) {}

  schedule(botsChanged: boolean | 'startup' = false): void {
    const immediate = botsChanged === true && isTeacherMode()
    if (this.pending) {
      this.botsWaiting ||= immediate
      return
    }
    const next = this.nextAttempt
    // Wall time covers suspend on hosts where the monotonic clock pauses during sleep.
    if (
      this.stopped ||
      (!immediate && next && this.now() < next.wall && this.elapsedNow() < next.elapsed)
    ) {
      return
    }
    const pending = Promise.resolve()
      .then(() => this.rotate(immediate, botsChanged === 'startup' && isTeacherMode()))
      .catch((error: unknown) => {
        this.deferAttempt(BACKUP_RETRY_MS)
        if (this.stopped && (this.cancellation.signal.aborted || isFileMissing(error))) {
          return
        }
        console.error('[persistence] Failed to back up profile state database:', error)
      })
      .finally(() => {
        if (this.pending === pending) {
          this.pending = undefined
          if (this.botsWaiting) {
            this.botsWaiting = false
            this.schedule(true)
          }
        }
      })
    this.pending = pending
  }

  async drain(): Promise<void> {
    while (this.pending) {
      await this.pending
    }
  }

  stop(): void {
    this.stopped = true
    clearTimeout(this.botTimer)
    this.cancellation.abort()
  }

  assertIdle(): void {
    if (this.pending) {
      throw new Error('Flush pending profile state backups before quarantining the database')
    }
  }

  private deferAttempt(delayMs: number): void {
    this.nextAttempt = { wall: this.now() + delayMs, elapsed: this.elapsedNow() + delayMs }
  }

  private deferBotBackup(delayMs: number): void {
    if (this.botTimer || this.stopped) {
      return
    }
    this.botTimer = setTimeout(() => {
      this.botTimer = undefined
      this.schedule(true)
    }, delayMs)
    this.botTimer.unref?.()
  }

  private async rotate(immediate: boolean, startup: boolean): Promise<void> {
    if (this.stopped) {
      return
    }
    const now = this.now()
    await removeAbandonedProfileStateBackupFiles(this.databasePath, now)
    const [latest, previous] = await this.regularBackups()
    if (this.stopped) {
      return
    }
    if (immediate) {
      // On restart, two close generations mean the latest was already brought forward.
      if (
        !this.nextBotAttempt &&
        latest &&
        previous &&
        latest.createdAtMs - previous.createdAtMs < BACKUP_INTERVAL_MS
      ) {
        const delay = BOT_INTERVAL_MS - Math.max(0, now - latest.createdAtMs)
        this.nextBotAttempt = { wall: now + delay, elapsed: this.elapsedNow() + delay }
      }
      if (this.nextBotAttempt) {
        const delay = Math.min(
          this.nextBotAttempt.wall - this.now(),
          this.nextBotAttempt.elapsed - this.elapsedNow()
        )
        if (delay > 0) {
          this.deferBotBackup(delay)
          return
        }
      }
    } else if (!startup && latest && latest.id !== this.lastScheduledBackupId) {
      const ageMs = Math.max(0, now - latest.createdAtMs)
      if (ageMs < BACKUP_INTERVAL_MS) {
        this.lastScheduledBackupId = latest.id
        this.deferAttempt(BACKUP_INTERVAL_MS - ageMs)
        return
      }
    }
    // Retention and recovery sort by ID timestamp, even if the previous ID is future-dated.
    const id = createProfileStateDatabaseBackupId(Math.max(now, (latest?.createdAtMs ?? 0) + 1))
    const target = profileStateDatabaseBackupPath(this.databasePath, id)
    await this.runBackup(
      {
        databasePath: this.databasePath,
        profileId: this.profileId,
        targetPath: target,
        ...(startup && latest ? { compareRosterWith: latest.path } : {})
      },
      this.cancellation.signal
    )
    if (startup && latest) {
      // A matching roster publishes nothing. Only replace a recent slot after validation.
      if (!(await this.regularBackups()).some((backup) => backup.id === id)) {
        return
      }
      if (previous && now - latest.createdAtMs < BOT_INTERVAL_MS) {
        await rm(latest.path, { force: true })
      }
    }
    this.deferAttempt(BACKUP_INTERVAL_MS)
    if (immediate || startup) {
      this.nextBotAttempt = {
        wall: now + BOT_INTERVAL_MS,
        elapsed: this.elapsedNow() + BOT_INTERVAL_MS
      }
    }
    clearTimeout(this.botTimer)
    this.botTimer = undefined
    const retained = await this.regularBackups()
    const older = retained.slice(BACKUP_COUNT - 1)
    const keep = isTeacherMode()
      ? (older.find((item) => now - item.createdAtMs >= DAY_MS) ?? older.at(-1))
      : older[0]
    for (const backup of older) {
      if (backup === keep) {
        continue
      }
      await rm(backup.path, { force: true })
    }
    this.lastScheduledBackupId = id
  }

  private async regularBackups(): Promise<readonly ProfileStateDatabaseBackup[]> {
    const backups = await profileStateDatabaseBackupsAsync(this.databasePath)
    const candidates = await Promise.all(
      backups.map(async (backup) => {
        try {
          if (!(await lstat(backup.path)).isFile()) {
            return undefined
          }
          for (const suffix of ['-wal', '-shm', '-journal']) {
            const sidecar = await lstat(`${backup.path}${suffix}`).catch((error: unknown) => {
              if (isFileMissing(error)) {
                return undefined
              }
              throw error
            })
            if (sidecar !== undefined) {
              return undefined
            }
          }
          return backup
        } catch (error) {
          if (isFileMissing(error)) {
            return undefined
          }
          throw error
        }
      })
    )
    return candidates.filter((backup) => backup !== undefined)
  }
}
