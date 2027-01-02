import { writeFileSync, realpathSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { app, dialog } from 'electron'
import {
  PROFILE_STATE_DESKTOP_RECOVERY_FLAG,
  PROFILE_STATE_RECOVERY_FLAG,
  PROFILE_STATE_RECOVERY_RESULT_PREFIX,
  ProfileStateRecoveryCommandError,
  isProfileStateRecoveryCommandError,
  profileStateRecoveryRequestSchema,
  type ProfileStateRecoveryRequest,
  type ProfileStateRecoveryResponse
} from '#shared/orca-profiles/profile-state-recovery-command'
import { errorMessage } from '#shared/errors/error-message'
import { hasAppEnvironment, setAppEnvironment } from '#shared/app-lifecycle/app-environment'
import { ElectronAppEnvironment } from '../../host/electron-app-environment'
import { prepareEarlyMainUiLanguage, translateMain } from '../../i18n/main-i18n'
import { acquireProfileStateMaintenance } from '../../persistence/profile-state/access/profile-state-access'
import { rollbackProfileState } from '../../persistence/profile-state/recovery/profile-state-recovery-command'
import { applyBackgroundActivationPolicy } from '../../window/activation/foreground-activation-policy'
import { relaunchWithoutNoNewPrivs } from '../quit/relaunch-without-no-new-privs'
import { acquireSingleInstanceLock } from './single-instance-lock'
import {
  isSchoolRecoveryRequest,
  recoverSchoolProfile,
  schoolRecoveryFailed,
  type SchoolRecoveryRequest
} from '../../jeonbuk/profile-recovery'
import { readSchoolMode } from '../../jeonbuk/desktop-mode.mjs'

/** The process owning both locks performs recovery before Electron can initialize a runtime. */
export function runProfileStateRecoveryPreflight(argv: readonly string[] = process.argv): boolean {
  if (argv.includes(PROFILE_STATE_DESKTOP_RECOVERY_FLAG)) {
    runDesktopRecovery(argv)
    return true
  }
  const index = argv.indexOf(PROFILE_STATE_RECOVERY_FLAG)
  if (index === -1) {
    return false
  }
  process.env.ORCA_BACKGROUND_LAUNCH = '1'
  applyBackgroundActivationPolicy()
  const response =
    !argv.includes('--serve') || argv.lastIndexOf(PROFILE_STATE_RECOVERY_FLAG) !== index
      ? invalidLaunch()
      : runRecoveryRequest(argv[index + 1])
  let exitCode = response.ok ? 0 : 1
  try {
    writeFileSync(1, `${PROFILE_STATE_RECOVERY_RESULT_PREFIX}${JSON.stringify(response)}\n`)
  } catch {
    // The CLI may have exited while recovery held the locks; never open an Electron error dialog.
    exitCode = 1
  }
  app.exit(exitCode)
  return true
}

export function profileStateDesktopRecoveryArgs(
  argv: readonly string[],
  request: ProfileStateRecoveryRequest | SchoolRecoveryRequest
): string[] {
  return [
    ...stripRecoveryArgs(argv.slice(1)),
    PROFILE_STATE_DESKTOP_RECOVERY_FLAG,
    JSON.stringify(request)
  ]
}

export function relaunchForProfileRecovery(args: string[]): void {
  const desktop: Electron.App & { prepareSchoolRecoveryRelaunch?: () => void } = app
  desktop.prepareSchoolRecoveryRelaunch?.()
  relaunchWithoutNoNewPrivs({ args })
}

function runDesktopRecovery(argv: readonly string[]): void {
  const index = argv.indexOf(PROFILE_STATE_DESKTOP_RECOVERY_FLAG)
  const response =
    argv.lastIndexOf(PROFILE_STATE_DESKTOP_RECOVERY_FLAG) !== index ||
    argv.includes(PROFILE_STATE_RECOVERY_FLAG) ||
    argv.includes('--serve')
      ? invalidLaunch()
      : runRecoveryRequest(argv[index + 1], true)
  if (response.ok) {
    // Why relaunch: ordinary startup must run in a process that never held maintenance.
    relaunchForProfileRecovery(stripRecoveryArgs(argv.slice(1)))
    app.exit(0)
    return
  }
  console.error(`[profile-state] Desktop recovery failed: ${response.message}`)
  if (!hasAppEnvironment()) {
    setAppEnvironment(new ElectronAppEnvironment())
  }
  void app
    .whenReady()
    .then(prepareEarlyMainUiLanguage)
    .then(() =>
      dialog.showMessageBox(
        process.env.JEONBUK_DESKTOP === '1' && readSchoolMode(app.getPath('userData')) === 'teacher'
          ? schoolRecoveryFailed
          : {
              type: 'error',
              buttons: [translateMain('profileState.recoveryNotApplied.quitButton', 'Quit')],
              title: translateMain(
                'profileState.recoveryNotApplied.title',
                'Orca could not finish recovering this profile'
              ),
              message: translateMain(
                'profileState.recoveryNotApplied.message',
                'Orca could not apply the selected profile state.'
              ),
              detail: `${response.message}\n\n${translateMain(
                'profileState.recoveryNotApplied.reopenDetail',
                'Reopen Orca to choose again.'
              )}`
            }
      )
    )
    .catch((error: unknown) => console.warn('[profile-state] Recovery error dialog failed:', error))
    .finally(() => app.exit(1))
}

function runRecoveryRequest(
  payload: string | undefined,
  desktop = false
): ProfileStateRecoveryResponse | { ok: true } {
  try {
    let raw: unknown
    try {
      raw = JSON.parse(payload ?? '')
    } catch {
      raw = undefined
    }
    const request =
      desktop && process.env.JEONBUK_DESKTOP === '1' && isSchoolRecoveryRequest(raw)
        ? raw
        : profileStateRecoveryRequestSchema.safeParse(raw).data
    if (!request || !isAbsolute(request.userDataPath)) {
      throw new ProfileStateRecoveryCommandError(
        'invalid_argument',
        'Invalid profile-state recovery request.'
      )
    }
    const userDataPath = realpathSync(request.userDataPath)
    if (
      'schoolRecovery' in request &&
      (!process.env.JBAI_DESKTOP_PROFILE ||
        realpathSync(process.env.JBAI_DESKTOP_PROFILE) !== userDataPath ||
        readSchoolMode(userDataPath) !== 'teacher')
    ) {
      throw new Error('Expected the active teacher profile')
    }
    app.setPath('userData', userDataPath)
    process.env.ORCA_USER_DATA_PATH = userDataPath
    const maintenance = acquireProfileStateMaintenance(userDataPath)
    try {
      // Force Electron's lock even when ordinary dev or diagnostic launches would bypass it.
      if (!acquireSingleInstanceLock(app, () => {})) {
        throw new ProfileStateRecoveryCommandError(
          'runtime_error',
          'Stop Orca before profile-state rollback so no process can write the SQLite database.'
        )
      }
      if ('schoolRecovery' in request) {
        recoverSchoolProfile({ ...request, userDataPath }, maintenance)
        return { ok: true }
      }
      return {
        ok: true,
        result: rollbackProfileState(userDataPath, request.selector, maintenance, request.profileId)
      }
    } finally {
      maintenance.release()
    }
  } catch (error) {
    return {
      ok: false,
      code: isProfileStateRecoveryCommandError(error) ? error.code : 'runtime_error',
      message: errorMessage(error)
    }
  }
}

function invalidLaunch(): ProfileStateRecoveryResponse {
  return {
    ok: false,
    code: 'invalid_argument',
    message: 'Invalid profile-state recovery launch.'
  }
}

function stripRecoveryArgs(args: readonly string[]): string[] {
  const kept: string[] = []
  for (let i = 0; i < args.length; i++) {
    if (
      args[i] === PROFILE_STATE_DESKTOP_RECOVERY_FLAG ||
      args[i] === PROFILE_STATE_RECOVERY_FLAG
    ) {
      i++
      continue
    }
    kept.push(args[i])
  }
  return kept
}
