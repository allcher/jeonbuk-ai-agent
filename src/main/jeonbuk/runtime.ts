import type { Bot } from '#shared/bot-types'
import type { startBridge } from './bridge.mjs'
import product from '../../shared/jeonbuk-product.json'
import type { McpServer } from '../acp/generated/acp-protocol.generated'
import type { NativeChatBlock } from '#shared/native-chat/native-chat-types'
type Bridge = Awaited<ReturnType<typeof startBridge>>
let service: Bridge | undefined
let starting: Promise<void> | undefined
export function schoolMailBot(bot: Bot, sessionId: string | null, payload?: string): Bot {
  if (
    !service ||
    service.rooms.nativeWorkspace ||
    !sessionId ||
    !payload ||
    process.env.JEONBUK_DESKTOP !== '1'
  ) {
    return bot
  }
  return service.rooms.mailLaunch(bot, sessionId, payload)
}

export function closeTeacherTools(sessionId: string): void {
  service?.connections?.closeTab(sessionId)
}
export function teacherSpoke(sessionId: string, blocks: readonly NativeChatBlock[]): void {
  try {
    const block = blocks.length === 1 ? blocks[0] : undefined
    const text = service?.rooms.nativeWorkspace
      ? block?.type === 'text'
        ? block.text
        : ''
      : blocks.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n')
    service?.tickets.person(sessionId, text)
    service?.rooms.mailLimit.reset()
  } catch {
    console.warn('쪽지 수 기록을 갱신하지 못했습니다. 저장 공간을 확인해 주세요.')
  }
}
export function setService(ready: Promise<Bridge>): void {
  starting = ready.then(
    (value) => {
      service = value
    },
    () => console.error('작업 폴더 보호 검사 실패')
  )
}
export async function closeSchoolService(timeoutMs: number): Promise<void> {
  await starting
  const current = service
  service = undefined
  await current?.close(timeoutMs)
}
export function issueSchoolTicket(
  agent: string,
  sessionId: string,
  launch: { env?: Record<string, string>; cwd?: string }
): void {
  if (process.env.JEONBUK_DESKTOP !== '1' || agent !== 'opencode') {
    return
  }
  if (!service || !launch.env || launch.env.JBAI_BRIDGE !== service.environment.JBAI_BRIDGE) {
    throw new Error(`${product.name} 연결을 확인해 주세요.`)
  }
  const ticket = service.tickets.issue(sessionId, launch.cwd)
  launch.env = { ...launch.env, JBAI_TICKET: ticket }
  service.configureNativeFiles(launch.env, launch.cwd)
  if (service.connections) {
    const row = service.tickets.row(sessionId)
    service.connections.configure(launch.env, row.id)
  }
}
export function trackSchoolTicket(
  engine: { onExit(fn: () => void): void },
  env?: Record<string, string>
): McpServer[] {
  if (process.env.JEONBUK_DESKTOP !== '1' || !service || !env?.JBAI_TICKET) {
    return []
  }
  const { tickets, connections, environment } = service
  tickets.started(env.JBAI_TICKET, engine)
  return (
    connections?.servers(
      tickets.require(env.JBAI_TICKET),
      environment.JBAI_BRIDGE,
      env.JBAI_TICKET,
      JSON.parse(env.JBAI_TOOL_NAMES ?? '[]')
    ) ?? []
  )
}
export function schoolEnvironment(env: Record<string, string>, removed: string[]): string[] {
  if (!service) {
    throw new Error('작업 폴더 보호 검사를 확인해 주세요.')
  }
  const fixed = service.environment
  for (const key of Object.keys(env)) {
    if (
      /^(ANTHROPIC_|OPENAI_|OPENCODE_|OTEL_|JBAI_TICKET|JBAI_BRIDGE|JBAI_TOOL_NAMES)/i.test(key)
    ) {
      delete env[key]
    }
  }
  Object.assign(env, fixed, {
    JBAI_NODE: process.env.JBAI_NODE,
    JBAI_CLI: process.env.JBAI_CLI
  })
  return removed.filter((k) => !Object.hasOwn(fixed, k))
}
