import { randomUUID } from 'node:crypto'
import type { ServerResponse } from 'node:http'
import { isAbsolute } from 'node:path'
import { answerLocally } from './tools/answer'
import { answerChat } from './chat-wire.mjs'
import {
  answerAcpPermission,
  type AcpPermissionHandler
} from '../acp/protocol/acp-permission-requests'

export class SchoolCommandPermission {
  private controller = new AbortController()
  private sessionId?: string
  private stopped = true
  private reason?: string
  private outside = false
  private readonly files = new Set<string>()
  private readonly approved = new Set<string>()
  private readonly directories = new Map<
    string,
    (path: string) => Promise<{ deny?: boolean; reason?: string }>
  >()

  constructor(private readonly request?: AcpPermissionHandler) {}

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
    inspect: (path: string) => Promise<{ deny?: boolean; reason?: string }>
  ): void {
    if (callId && !this.stopped) {
      this.directories.set(callId, inspect)
    }
  }

  async ask(
    callId: string,
    title: string,
    signal: AbortSignal,
    outside = false,
    detail?: { label: string; text: string }
  ): Promise<boolean> {
    if (this.stopped || !this.sessionId || signal.aborted) {
      return false
    }
    const id = randomUUID()
    const reply = await answerAcpPermission(
      {
        sessionId: this.sessionId,
        _meta: { 'jeonbuk/confirm': true, ...(detail && { 'jeonbuk/detail': detail }) },
        toolCall: { toolCallId: callId || id, title },
        options: [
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
      this.approved.add(callId)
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
