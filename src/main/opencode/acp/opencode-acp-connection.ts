import { safePrompt } from '../../jeonbuk/environment.mjs'
import { isTeacherMode } from '../../jeonbuk/mode'
import { requireJeonbukKey } from '../../jeonbuk'
import { trackSchoolTicket } from '../../jeonbuk/runtime'
import { SchoolCommandPermission } from '../../jeonbuk/command-permission'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { spawnProcess } from '@orca/process-host'
import type { ProviderProcessSpawner } from '../../provider-process/provider-process-spawn'
import {
  AcpAgentConnection,
  type AcpAgentConnectionOptions
} from '../../acp/process/acp-agent-connection'
import {
  AcpAgentError,
  AcpAuthRequiredError,
  AcpSignInPromptError
} from '../../acp/transport/acp-errors'
import type {
  AcpSessionStarted,
  AcpSessionStartOptions
} from '../../acp/protocol/acp-session-setup'
import type { PromptRequest } from '../../acp/generated/acp-protocol.generated'
import { readOpenCodePromptFailure } from '../../foreign-sqlite-readers/foreign-sqlite-reader-spawn'
import type { OpenCodePromptFailure } from '../../foreign-sqlite-readers/opencode-prompt-failure-result'
import {
  resolveProviderChildEnv,
  type ProviderProcessLaunch
} from '../../provider-process/provider-process-launch'
import { resolveOpenCodeDatabasePath } from '../accounts/opencode-data-directory'
import { isPlainRecord } from '../../../shared/validation/plain-record'

const ACCESS_REFUSALS = new Set(['FreeTierError', 'RegionError'])

// OpenCode files any 401 as provider.auth, including a relay's billing refusal (#62948).
const PROVIDER_AUTH_QUOTA_REFUSAL = /\bpre-consume quota failed\b/i

export function nativePromptError(
  failure: OpenCodePromptFailure,
  original: AcpAgentError
): AcpAgentError {
  const access =
    failure.type === 'provider.auth' &&
    failure.status === 403 &&
    ACCESS_REFUSALS.has(failure.responseType ?? '')
  const quotaRefusal =
    !access && failure.type === 'provider.auth' && PROVIDER_AUTH_QUOTA_REFUSAL.test(failure.message)
  const errorName = access ? 'provider.access' : quotaRefusal ? 'provider.error' : failure.type
  const message = (access ? failure.responseMessage : undefined) ?? failure.message
  const data = {
    ...(isPlainRecord(original.data) ? original.data : {}),
    details: message,
    errorName,
    ...(quotaRefusal ? { service: 'session' } : {}),
    ...(failure.status === undefined ? {} : { status: failure.status }),
    ...(failure.resetsAt === undefined ? {} : { resetsAt: failure.resetsAt })
  }
  return !access &&
    !quotaRefusal &&
    (failure.status === 401 || ['provider.auth', 'provider.authentication'].includes(errorName))
    ? new AcpAuthRequiredError(
        message,
        data,
        original instanceof AcpAuthRequiredError ? original.authMethods : undefined
      )
    : new AcpAgentError(-32603, message, data)
}

export function createOpenCodeAcpConnection(
  launch: ProviderProcessLaunch,
  options: AcpAgentConnectionOptions = {},
  spawnImpl: ProviderProcessSpawner = spawnProcess,
  readFailure: typeof readOpenCodePromptFailure = readOpenCodePromptFailure
): AcpAgentConnection {
  return new OpenCodeAcpConnection(launch, options, spawnImpl, readFailure)
}

class OpenCodeAcpConnection extends AcpAgentConnection {
  private readonly dbPath: string | null
  private providerSessionId: string | undefined
  private lastRecoveredInput: string | undefined
  private prompting = false
  private readonly classroomServers: ReturnType<typeof trackSchoolTicket>
  readonly schoolCommands?: SchoolCommandPermission

  constructor(
    launch: ProviderProcessLaunch,
    options: AcpAgentConnectionOptions,
    spawnImpl: ProviderProcessSpawner,
    private readonly readFailure: typeof readOpenCodePromptFailure
  ) {
    const env = resolveProviderChildEnv(launch, process.env)
    const home = (process.platform === 'win32' ? env.USERPROFILE : env.HOME) || homedir()
    const selected = resolveOpenCodeDatabasePath(env, home)
    const dbPath = selected === null ? null : resolve(launch.cwd ?? process.cwd(), selected)
    const commands =
      process.env.JEONBUK_DESKTOP === '1' && launch.env?.JBAI_TICKET
        ? new SchoolCommandPermission(options.onPermission, isTeacherMode())
        : undefined
    super(
      launch,
      commands ? { ...options, onPermission: commands.engineRequest } : options,
      spawnImpl
    )
    this.schoolCommands = commands
    this.classroomServers = trackSchoolTicket(this, launch.env)
    this.dbPath = dbPath
  }

  override async start(
    options: AcpSessionStartOptions,
    received?: (started: AcpSessionStarted) => void
  ) {
    if (isTeacherMode()) {
      options = { ...options, mcpServers: this.classroomServers }
    }
    const started = await super.start(options, received)
    this.providerSessionId = started.sessionId
    return started
  }

  override async prompt(prompt: PromptRequest['prompt'], meta?: PromptRequest['_meta']) {
    if (process.env.JEONBUK_DESKTOP === '1') {
      requireJeonbukKey()
      if (isTeacherMode() && !safePrompt(prompt)) {
        throw new Error('외부 파일을 첨부할 수 없습니다. 작업 폴더 안에서 문서를 선택해 주세요.')
      }
    }
    if (this.prompting) {
      throw new Error('ACP prompt already in progress')
    }
    this.prompting = true
    this.schoolCommands?.begin(this.providerSessionId)
    try {
      return await this.withNativeFailure(() => super.prompt(prompt, meta))
    } finally {
      this.schoolCommands?.end()
      this.prompting = false
    }
  }

  /** A kept agent's earlier prompt, sent before this app started, fails as one sent here would. */
  earlierPrompt(sentAt?: number) {
    const { kept } = this
    return kept ? this.withNativeFailure(() => kept.earlierPrompt(), sentAt) : undefined
  }

  private async withNativeFailure<T>(answered: () => Promise<T>, sentAt?: number): Promise<T> {
    const startedAt = sentAt ?? Date.now()
    try {
      return await answered()
    } catch (error) {
      if (
        !(error instanceof AcpAgentError) ||
        error instanceof AcpSignInPromptError ||
        ![-32000, -32603].includes(error.code) ||
        !this.dbPath ||
        !this.providerSessionId ||
        this.closed
      ) {
        throw error
      }
      const failedAt = Date.now()
      let failure: OpenCodePromptFailure | null = null
      try {
        failure = (
          await this.readFailure({
            dbPath: this.dbPath,
            sessionId: this.providerSessionId,
            startedAt,
            failedAt
          })
        ).failure
      } catch {
        // Native history is best effort; never hide the ACP failure when it cannot be read.
      }
      // An exit while reading ends the connection even while its output still drains.
      if (!failure || this.closed || this.exited || failure.inputId === this.lastRecoveredInput) {
        throw error
      }
      this.lastRecoveredInput = failure.inputId
      throw nativePromptError(failure, error)
    }
  }
}
