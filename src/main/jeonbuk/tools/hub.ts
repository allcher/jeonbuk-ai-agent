import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { RelayAdmission } from '../../bots/tool-relay/bot-tool-relay-admission'
import { header, readBody } from '../../bots/tool-relay/bot-tool-relay-requests'
import { acpMcpServer } from '../../acp/launch/acp-mcp-server'
import type { McpServer } from '../../acp/generated/acp-protocol.generated'
import { isSchoolToolQuestion, type ToolNotice, type ToolPrompt } from '#shared/jeonbuk-tools'
import { isPlainRecord } from '#shared/validation/plain-record'
import { ToolChoices } from './choices'
import type { Gateway } from './gateway'
import type { SchoolProgram } from './school-program'
import {
  describe,
  explainTool,
  prepareToolArguments,
  ToolProblem,
  unavailable,
  type Entry,
  type ToolLease
} from './protocol'
import { answerLocally } from './answer'
import { omitDisconnectedCalls } from './history'

const serverName = 'jbtools'
const prefix = `${serverName}_`
function asksForSchool(messages: unknown) {
  const last = Array.isArray(messages) ? messages.at(-1) : null
  if (!isPlainRecord(last) || last.role !== 'user') {
    return false
  }
  const content = last.content
  return typeof content === 'string'
    ? isSchoolToolQuestion(content)
    : Array.isArray(content) &&
        content.some(
          (part) =>
            isPlainRecord(part) &&
            part.type === 'text' &&
            typeof part.text === 'string' &&
            isSchoolToolQuestion(part.text)
        )
}
type ToolHooks = {
  gateway: Gateway
  school?: SchoolProgram
  notify: (notice: ToolNotice) => void
  approve: (prompt: ToolPrompt, signal: AbortSignal) => Promise<boolean>
  requireKey: () => void
  protect: (value: Record<string, unknown>) => Promise<Record<string, unknown>>
  timeout?: number
}
type Session = {
  sessionId: string
  row: string
  allowed: Map<string, Entry>
  requests: Map<string | number, AbortController>
  turn?: string
  answers: string[]
}
type Verify = { require: (ticket: string) => ToolLease }

export class ToolHub {
  readonly choices: ToolChoices
  private readonly admission = new RelayAdmission()
  private readonly sessions = new Map<AbortSignal, Session>()

  constructor(
    profile: string,
    private readonly hooks: ToolHooks
  ) {
    this.choices = new ToolChoices(
      profile,
      hooks.gateway,
      () => {
        const allowed = (row: string, id: string) =>
          this.choices.forRow(row).some((t) => t.id === id)
        for (const session of this.sessions.values()) {
          for (const id of session.allowed.keys()) {
            if (!allowed(session.row, id)) {
              session.allowed.delete(id)
            }
          }
        }
        this.admission.abortWhere(
          (c) => !allowed(c.botId, c.credentialKey),
          new ToolProblem(unavailable)
        )
        hooks.notify({ type: 'changed' })
      },
      hooks.school
    )
  }

  configure(env: Record<string, string>, row: string) {
    const tools = this.choices.forRow(row)
    const names = tools.map((t) => `${prefix}${t.id}`)
    env.JBAI_TOOL_NAMES = JSON.stringify(names)
    if (!tools.length) {
      return
    }
    const config = JSON.parse(env.OPENCODE_CONFIG_CONTENT)
    for (const name of names) {
      config.permission[name] = 'allow'
    }
    env.OPENCODE_CONFIG_CONTENT = JSON.stringify(config)
  }

  servers(lease: ToolLease, base: string, ticket: string, names: readonly string[]): McpServer[] {
    const tools = this.choices
      .forRow(lease.row.id)
      .filter((t) => names.includes(`${prefix}${t.id}`))
    if (!tools.length || lease.signal.aborted) {
      return []
    }
    const state: Session = {
      sessionId: lease.sessionId,
      row: lease.row.id,
      allowed: new Map(tools.map((t) => [t.id, t])),
      requests: new Map(),
      answers: []
    }
    this.sessions.set(lease.signal, state)
    lease.signal.addEventListener('abort', () => this.sessions.delete(lease.signal), { once: true })
    return [
      acpMcpServer({
        name: serverName,
        url: `${base}/mcp`,
        transport: 'http',
        headers: { 'x-jbai': ticket }
      })
    ]
  }

  closeTab(sessionId: string) {
    for (const state of this.sessions.values()) {
      if (state.sessionId === sessionId) {
        for (const request of state.requests.values()) {
          request.abort(new ToolProblem('대화를 닫아 도구 사용을 멈췄습니다.'))
        }
      }
    }
  }

  accepts(lease: ToolLease, name: string) {
    return (
      typeof name === 'string' &&
      name.startsWith(prefix) &&
      this.sessions.get(lease.signal)?.allowed.has(name.slice(prefix.length)) === true
    )
  }

  beforeModel(
    body: { tools?: { name: string }[]; model: string; stream?: boolean; messages?: unknown },
    lease: ToolLease,
    turn: string | undefined,
    res: ServerResponse,
    answer = answerLocally
  ) {
    const state = this.sessions.get(lease.signal)
    const hidden = (name: string) => name.startsWith(prefix) && !this.accepts(lease, name)
    omitDisconnectedCalls(body.messages, hidden)
    if (body.tools) {
      body.tools = body.tools.filter(({ name }) => !hidden(name))
    }
    if (
      asksForSchool(body.messages) &&
      !body.tools?.some(
        (t) =>
          this.accepts(lease, t.name) &&
          state?.allowed.get(t.name.slice(prefix.length))?.source === 'school'
      )
    ) {
      answer(
        res,
        body.model,
        !!body.stream,
        '이 대화에서는 학교 도구를 쓸 수 없습니다. 도구 연결에서 필요한 도구를 고르고 새 대화를 열어 주세요.'
      )
      return true
    }
    if (!state) {
      return false
    }
    if (state.turn !== turn) {
      state.turn = turn
      state.answers = []
    }
    if (state.answers.length) {
      answer(res, body.model, !!body.stream, state.answers.join('\n'))
      return true
    }
    return false
  }

  private async invoke(
    lease: ToolLease,
    state: Session,
    params: Record<string, unknown>,
    disconnected: AbortSignal
  ) {
    const tool = typeof params.name === 'string' ? state.allowed.get(params.name) : undefined
    const call = tool && this.admission.admit(lease.row.id, 'POST', tool.id)
    const title = tool?.title ?? '도구'
    let message: string
    let text: string | undefined
    try {
      if (!tool || !call) {
        throw new ToolProblem(unavailable)
      }
      const signal = AbortSignal.any([lease.signal, disconnected, call.abort.signal])
      const raw = prepareToolArguments(params.arguments ?? {})
      const args = prepareToolArguments(await this.hooks.protect(raw))
      signal.throwIfAborted()
      if (tool.confirm) {
        const approved = await this.hooks.approve(
          {
            id: randomUUID(),
            bot: lease.row.name,
            tool: describe(tool),
            material: JSON.stringify(args, null, 2)
          },
          signal
        )
        if (!approved) {
          throw new ToolProblem('허락을 받지 못해 도구를 실행하지 않았습니다.')
        }
      }
      signal.throwIfAborted()
      this.hooks.requireKey()
      if (!state.allowed.has(tool.id)) {
        throw new ToolProblem(unavailable)
      }
      const stop = AbortSignal.any([signal, AbortSignal.timeout(this.hooks.timeout ?? 15000)])
      text = await this.choices.call(tool, args, stop)
      stop.throwIfAborted()
      message = '도구에서 받은 자료를 아래에 표시했습니다.'
    } catch (error) {
      text = undefined
      message = explainTool(call?.abort.signal.reason ?? disconnected.reason ?? error)
    } finally {
      if (call) {
        this.admission.release(call)
      }
    }
    if (!lease.signal.aborted) {
      this.hooks.notify({ type: 'result', botId: lease.row.botId, tool: title, message, text })
      state.answers.push(message)
    }
    return { content: [{ type: 'text', text: message }], isError: !text }
  }

  async serve(req: IncomingMessage, res: ServerResponse, tickets: Verify) {
    if (req.method !== 'POST') {
      res.writeHead(405).end()
      return
    }
    const ticket = header(req, 'x-jbai') ?? ''
    const lease = tickets.require(ticket)
    const state = this.sessions.get(lease.signal)
    if (!state || state.row !== lease.row.id) {
      res.writeHead(403).end()
      return
    }
    const disconnected = new AbortController()
    res.once('close', () => disconnected.abort())
    const payload: unknown = JSON.parse((await readBody(req)).toString())
    tickets.require(ticket)
    this.hooks.requireKey()
    if (!isPlainRecord(payload) || payload.jsonrpc !== '2.0') {
      res.writeHead(400).end()
      return
    }
    if (
      payload.method === 'notifications/initialized' ||
      payload.method === 'notifications/cancelled'
    ) {
      if (payload.method === 'notifications/cancelled' && isPlainRecord(payload.params)) {
        const id = payload.params.requestId
        if (typeof id === 'string' || typeof id === 'number') {
          state.requests.get(id)?.abort()
        }
      }
      res.writeHead(202).end()
      return
    }
    const { id, method } = payload
    if (typeof id !== 'string' && typeof id !== 'number') {
      res.writeHead(400).end()
      return
    }
    let result
    if (method === 'initialize') {
      result = {
        protocolVersion: '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: serverName, version: '1.0.0' }
      }
    } else if (method === 'ping') {
      result = {}
    } else if (method === 'tools/list') {
      result = {
        tools: [...state.allowed.values()].map((tool) => ({
          name: tool.id,
          description: `${tool.title}. ${tool.purpose} 도구가 자료를 직접 보여 줍니다. 결과를 지어내지 마세요.`,
          inputSchema: tool.inputSchema
        }))
      }
    } else if (method === 'tools/call' && isPlainRecord(payload.params)) {
      if (state.requests.has(id)) {
        res.writeHead(400).end()
        return
      }
      state.requests.set(id, disconnected)
      try {
        result = await this.invoke(lease, state, payload.params, disconnected.signal)
      } finally {
        state.requests.delete(id)
      }
    }
    const answer =
      result === undefined ? { error: { code: -32601, message: unavailable } } : { result }
    res
      .writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      .end(JSON.stringify({ jsonrpc: '2.0', id, ...answer }))
  }
}
