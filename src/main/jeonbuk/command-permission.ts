import { randomUUID } from 'node:crypto'
import { lstat, realpath } from 'node:fs/promises'
import type { ServerResponse } from 'node:http'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { isPlainRecord } from '../../shared/validation/plain-record'
import type { ToolCallUpdate } from '../acp/generated/acp-protocol.generated'
import { answerLocally } from './tools/answer'
import { answerChat } from './chat-wire.mjs'
import { inside } from './locations.mjs'
import { outsideFolder } from './command-scope.mjs'
import { shellPrefix } from './environment.mjs'
import {
  answerAcpPermission,
  type AcpPermissionHandler
} from '../acp/protocol/acp-permission-requests'

function absolutePath(value: unknown): value is string {
  return typeof value === 'string' && isAbsolute(value) && !/[\0*?]/.test(value)
}

type OutsideShell = { command: string; paths: string[] }

// A file operand becomes its parent directory in OpenCode's one-command request.
async function coveredByShell(shell: OutsideShell, path: string): Promise<boolean> {
  const folder = basename(path) === '*' ? dirname(path) : path
  for (const target of shell.paths) {
    if (!absolutePath(target) || (target !== folder && dirname(target) !== folder)) {
      continue
    }
    try {
      const info = await lstat(target)
      if (
        (target === folder ? info.isDirectory() : info.isFile() && info.nlink === 1) &&
        (await realpath(target)) === target
      ) {
        return true
      }
    } catch {
      return false
    }
  }
  return false
}

// OpenCode 1.19.6 does not send the permission name over ACP. Only its external_directory
// request pairs each directory with its trailing wildcard and reports the same locations.
function externalPaths({ kind, name, title, rawInput, locations, status }: ToolCallUpdate) {
  if (
    kind !== 'other' ||
    (status != null && status !== 'pending') ||
    (name != null && name !== 'external_directory') ||
    !isPlainRecord(rawInput)
  ) {
    return
  }
  const { command, directories, patterns, parentDir, filepath } = rawInput
  if (
    absolutePath(parentDir) &&
    parentDir === title &&
    absolutePath(filepath) &&
    Object.keys(rawInput).length === 2 &&
    locations?.length &&
    locations.every(({ path }) => path === parentDir || path === filepath)
  ) {
    return [parentDir, filepath]
  }
  if (
    typeof command !== 'string' ||
    !command.trim() ||
    (title !== command && title !== 'shell') ||
    Object.keys(rawInput).length !== 3 ||
    !Array.isArray(directories) ||
    !directories.length ||
    !directories.every(absolutePath) ||
    !Array.isArray(patterns) ||
    patterns.length !== directories.length ||
    !patterns.every((path, index) => path === join(directories[index], '*')) ||
    !locations ||
    locations.length !== directories.length ||
    !locations.every(({ path }, index) => path === directories[index])
  ) {
    return
  }
  return [...directories, ...patterns]
}

export class SchoolCommandPermission {
  private controller = new AbortController()
  private sessionId?: string
  private stopped = true
  private reason?: string
  private outside = false
  private readonly files = new Set<string>()
  private readonly overwritten = new Set<string>()
  private bulkApproval?: Promise<boolean>
  private readonly approved = new Map<string, OutsideShell | undefined>()
  private readonly directories = new Map<
    string,
    (path: string, command?: string) => Promise<{ deny?: boolean; reason?: string }>
  >()

  constructor(
    private readonly request?: AcpPermissionHandler,
    private readonly teacher = true
  ) {}

  begin(sessionId?: string): void {
    this.end()
    this.controller = new AbortController()
    this.sessionId = sessionId
    this.stopped = !sessionId
  }

  end(): void {
    this.stopped = true
    this.reason = undefined
    this.outside = false
    this.files.clear()
    this.overwritten.clear()
    this.bulkApproval = undefined
    this.controller.abort()
    this.approved.clear()
    this.directories.clear()
  }

  get signal(): AbortSignal {
    return this.controller.signal
  }

  get refused(): boolean {
    return this.stopped
  }

  refuse(reason = '허락을 받지 못해 이 작업을 멈췄습니다.'): void {
    this.stopped = true
    this.reason ??= reason
    this.approved.clear()
    this.directories.clear()
  }

  fileSaved(name: string): void {
    this.files.add(name)
  }

  fileGone(name: string): void {
    this.files.delete(name)
  }

  /** Only the request crossing five files owns the prompt. Later writes wait for its answer. */
  async checkOverwrites(paths: string[], empty: boolean, callId = '') {
    const turn = this.signal
    if (this.stopped || turn.aborted) {
      return 'deny'
    }
    for (const path of paths) {
      const key = resolve(path)
      this.overwritten.add(process.platform === 'win32' ? key.toLowerCase() : key)
    }
    if (this.overwritten.size <= 5) {
      return 'continue'
    }
    const first = !this.bulkApproval
    if (first) {
      const name = basename(paths[0]).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
      const action = empty ? '내용을 비우고' : '내용을 바꾸고'
      this.bulkApproval = this.ask(
        callId,
        `이번 부탁으로 기존 파일을 여섯 개 이상 바꾸게 됩니다. ‘${name}’의 ${action} 이번 부탁의 나머지 파일도 계속 고치도록 허락할까요?`,
        turn,
        false,
        { label: '여러 파일 고치기', text: [...this.overwritten].join('\n') }
      )
    }
    if (!(await this.bulkApproval) || turn.aborted || this.stopped) {
      return 'deny'
    }
    return first ? 'confirmed' : 'continue'
  }

  private get refusal(): string | undefined {
    if (!this.reason || !this.files.size) {
      return this.outside
        ? '허락을 받지 못해 멈췄습니다. 필요한 파일을 이 폴더에 넣어 주세요.'
        : this.reason
    }
    return `${this.reason}\n이번에 저장한 파일은 그대로 있습니다: ${[...this.files].join(', ')}`
  }

  finishRefusal(res: ServerResponse, model: string, stream: boolean, chat: boolean): boolean {
    const text = this.refusal
    if (!text || this.signal.aborted) {
      return false
    }
    const answer = chat ? answerChat : answerLocally
    answer(res, model, stream, text)
    return true
  }

  reviewed(
    callId: string,
    inspect: (path: string) => Promise<{ deny?: boolean; reason?: string; path?: string }>,
    needsApproval = false,
    workroom?: string
  ): void {
    if (callId && !this.stopped) {
      if (this.teacher) {
        const shell = needsApproval && this.approved.get(callId)
        const allowed = this.approved.delete(callId)
        if (needsApproval && !allowed) {
          this.directories.delete(callId)
          return
        }
        this.directories.set(callId, async (path, command) => {
          const result = await inspect(path)
          if (shell && command !== shellPrefix + shell.command && !result.deny) {
            return { reason: '처음 확인한 명령과 다릅니다' }
          }
          if (
            shell &&
            !result.deny &&
            result.reason === outsideFolder &&
            result.path === path &&
            (await coveredByShell(shell, path))
          ) {
            return {}
          }
          // The private bot home is readable too, but it is not a workroom directory.
          if (
            !result.deny &&
            !result.reason &&
            (!workroom || !inside(workroom, path) || !result.path || !inside(workroom, result.path))
          ) {
            return { reason: '작업실 밖에 닿습니다' }
          }
          return result
        })
        return
      }
      this.directories.set(callId, inspect)
    }
  }

  async ask(
    callId: string,
    title: string,
    signal: AbortSignal,
    outside = false,
    detail?: { label: string; text: string; deletion?: boolean },
    shell?: OutsideShell
  ): Promise<boolean> {
    if (this.stopped || !this.sessionId || signal.aborted) {
      return false
    }
    const id = randomUUID()
    const deleting = this.teacher && detail?.deletion === true
    const reply = await answerAcpPermission(
      {
        sessionId: this.sessionId,
        _meta: { 'jeonbuk/confirm': true, ...(detail && { 'jeonbuk/detail': detail }) },
        toolCall: { toolCallId: callId || id, title },
        options: deleting
          ? [
              { optionId: 'deny', kind: 'reject_once', name: '그만두기' },
              { optionId: 'once', kind: 'allow_once', name: '지우기' }
            ]
          : [
              { optionId: 'once', kind: 'allow_once', name: '한 번 허락' },
              { optionId: 'deny', kind: 'reject_once', name: '거절' }
            ]
      },
      { id, signal },
      this.request,
      () => {}
    )
    if (signal.aborted || this.stopped) {
      return false
    }
    if (reply.outcome.outcome !== 'selected' || reply.outcome.optionId !== 'once') {
      this.outside = outside
      this.refuse()
      return false
    }
    if (callId) {
      this.approved.set(callId, outside ? shell : undefined)
    }
    return true
  }

  readonly engineRequest: AcpPermissionHandler = async (request, context) => {
    if (this.stopped || !this.request || context.signal.aborted) {
      return { outcome: { outcome: 'cancelled' } }
    }
    const turn = this.signal
    const { toolCallId: callId, title } = request.toolCall
    const inspect = this.directories.get(callId)
    if (this.teacher) {
      this.directories.delete(callId)
      const paths = externalPaths(request.toolCall)
      const once = request.options.find((option) => option.kind === 'allow_once')
      const reject = request.options.find((option) => option.kind === 'reject_once')
      if (
        !once ||
        !reject ||
        once.optionId !== 'once' ||
        reject.optionId !== 'reject' ||
        request.sessionId !== this.sessionId
      ) {
        this.refuse()
        return { outcome: { outcome: 'cancelled' } }
      }
      let outside = false
      const input = request.toolCall.rawInput
      const command =
        isPlainRecord(input) && typeof input.command === 'string' ? input.command : undefined
      if (inspect && paths) {
        for (const path of paths) {
          const target = await inspect(path, command)
          if (turn.aborted || this.stopped || context.signal.aborted) {
            return { outcome: { outcome: 'cancelled' } }
          }
          if (target.deny) {
            this.refuse()
            return { outcome: { outcome: 'cancelled' } }
          }
          outside ||= !!target.reason
        }
        if (!outside) {
          return { outcome: { outcome: 'selected', optionId: once.optionId } }
        }
      }
      const label = command ? '명령 실행' : paths ? '폴더 접근' : '작업 요청'
      const question = command
        ? '파일을 다루는 명령을 실행하려고 합니다.'
        : paths
          ? '폴더에 접근하려고 합니다.'
          : '봇이 추가 작업을 요청했습니다.'
      const text = [
        command === title ? undefined : title,
        JSON.stringify(input, null, 2),
        ...(request.toolCall.locations ?? []).map(({ path }) => path)
      ]
        .filter(Boolean)
        .join('\n')
      const allowed = await this.ask(
        '',
        `${question} ${outside ? '작업실 안인지 확인할 수 없는 곳이 있습니다. ' : ''}세부 정보를 확인하고 이번 한 번만 허락할까요?`,
        AbortSignal.any([turn, context.signal]),
        outside,
        { label, text }
      )
      return {
        outcome: { outcome: 'selected', optionId: allowed ? once.optionId : reject.optionId }
      }
    }
    if (title && isAbsolute(title) && inspect) {
      const target = await inspect(title)
      if (turn.aborted || this.stopped || context.signal.aborted || target.deny) {
        if (target.deny && !turn.aborted) {
          this.refuse()
        }
        return { outcome: { outcome: 'cancelled' } }
      }
      const once = request.options.find((option) => option.kind === 'allow_once')
      if (once && (!target.reason || this.approved.delete(callId))) {
        return { outcome: { outcome: 'selected', optionId: once.optionId } }
      }
    }
    const prompt =
      title && isAbsolute(title)
        ? {
            ...request,
            _meta: { ...request._meta, 'jeonbuk/path': title }
          }
        : request
    const reply = await this.request(prompt, context)
    const result = reply.outcome
    if (
      !turn.aborted &&
      (result.outcome !== 'selected' ||
        !request.options.some(
          (option) => option.optionId === result.optionId && option.kind.startsWith('allow_')
        ))
    ) {
      this.refuse()
    }
    return reply
  }
}
