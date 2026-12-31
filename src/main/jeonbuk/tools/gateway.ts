import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { readFetchResponseTextWithinLimit } from '#shared/network/fetch-response-body'
import { assertJsonTextStructureWithinLimits } from '#shared/json-stream/json-text-structure-limit'
import {
  externalTool,
  failed,
  malformed,
  rpcResult,
  schemaForBot,
  suiteName,
  textResult,
  toolId,
  ToolProblem,
  type Entry
} from './protocol'

export type Gateway = (
  suite: string | undefined,
  payload: string | undefined,
  signal: AbortSignal
) => Promise<Response>

const messages: Record<number, string> = {
  401: '키를 확인한 뒤 다시 시도해 주세요.',
  403: '이 계정에서는 도구를 쓸 수 없습니다. 사용 권한을 확인해 주세요.',
  404: '이 도구는 현재 제공되지 않습니다. 도구 목록을 새로 불러와 주세요.',
  429: '도구 사용 횟수를 다 썼습니다. 잠시 뒤나 내일 다시 시도해 주세요.',
  503: '도구가 잠시 쉬고 있습니다. 나중에 다시 시도해 주세요.'
}

async function decode(response: Response): Promise<unknown> {
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw new ToolProblem(messages[response.status] ?? failed)
  }
  const raw = await readFetchResponseTextWithinLimit(response, 512 * 1024)
  const isStream =
    response.headers.get('content-type')?.split(';')[0].trim() === 'text/event-stream'
  const json = isStream
    ? raw
        .split(/\r\n|\n|\r/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n')
    : raw
  try {
    assertJsonTextStructureWithinLimits(json, { structuralTokens: 60000, nestingDepth: 32 })
    return JSON.parse(json)
  } catch {
    throw new ToolProblem(malformed)
  }
}

function category(id: string) {
  if (/calendar|holiday/.test(id)) {
    return '달력과 공휴일'
  }
  if (/school|neis|meal/.test(id)) {
    return '학교 정보'
  }
  if (/dict|korean|krdict/.test(id)) {
    return '국어사전'
  }
  if (/weather|forecast|kma/.test(id)) {
    return '날씨'
  }
  if (/law|legal/.test(id)) {
    return '법령'
  }
  return id
}
const listing = z.object({ data: z.array(z.unknown()).max(200) })
const suiteRow = z.object({
  slug: suiteName,
  transport: z.literal('streamable-http'),
  url: z.string()
})

export async function discoverGateway(fetcher: Gateway, signal: AbortSignal) {
  const data = listing.safeParse(await decode(await fetcher(undefined, undefined, signal)))
  if (!data.success) {
    throw new ToolProblem(malformed)
  }
  const ids = new Set<string>()
  for (const item of data.data.data) {
    const row = suiteRow.safeParse(item)
    if (row.success && row.data.url === `/v1/gateway/mcp/${row.data.slug}/`) {
      ids.add(row.data.slug)
    }
  }
  return [...ids].map((id) => ({ id, title: category(id) }))
}

async function request(
  fetcher: Gateway,
  suite: string,
  method: string,
  params: unknown,
  signal: AbortSignal
) {
  const id = randomUUID()
  const body = JSON.stringify({ jsonrpc: '2.0', id, method, params })
  const answer = await decode(await fetcher(suite, body, signal))
  return rpcResult(answer, id)
}

function display(suite: string, name: string) {
  if (suite === 'kr-calendar' && name === 'get_holidays') {
    return ['공휴일 보기', '연도와 월을 정해 공휴일을 찾습니다.', 'read']
  }
  if (/send|submit|write|create|update|delete/.test(name)) {
    return ['자료 보내기 또는 변경', '입력한 자료를 보내거나 바꿉니다.']
  }
  if (/meal|lunch/.test(name)) {
    return ['학교 급식 보기', '고른 학교와 날짜의 급식 정보를 찾습니다.']
  }
  if (/schedule|academic_calendar/.test(name)) {
    return ['학사일정 보기', '고른 학교의 학사일정을 찾습니다.']
  }
  if (/weather|forecast/.test(name)) {
    return ['날씨 보기', '지역과 날짜에 맞는 날씨를 찾습니다.']
  }
  if (/dictionary|word|krdict/.test(name)) {
    return ['낱말 뜻 찾기', '국어사전에서 낱말의 뜻을 찾습니다.']
  }
  if (/law|legal/.test(name)) {
    return ['법령 찾기', '입력한 말과 관련된 법령을 찾습니다.']
  }
  if (/sunrise|sunset/.test(name)) {
    return ['해 뜨고 지는 시각', '날짜와 장소에 맞는 일출과 일몰 시각을 찾습니다.']
  }
  if (/lunar|solar/.test(name)) {
    return ['음력과 양력', '음력과 양력의 날짜를 확인합니다.']
  }
  return [category(suite), '입력한 조건을 보내 자료를 요청합니다. 용도를 아는 경우에만 연결하세요.']
}

export function gatewayEntry(suite: string, tool: z.infer<typeof externalTool>): Entry {
  const { name, inputSchema } = tool
  const [title, purpose, read] = display(suite, name)
  return {
    source: 'gateway',
    suite,
    name,
    id: toolId('gateway', suite, name),
    title: `${title} · ${name}`,
    purpose,
    destination: `전북AI · ${category(suite)} (${suite})`,
    changes: read !== 'read',
    confirm: true,
    inputSchema: schemaForBot(inputSchema)
  }
}

export async function listGateway(fetcher: Gateway, suite: string, signal: AbortSignal) {
  const result = await request(fetcher, suite, 'tools/list', {}, signal)
  if (!Array.isArray(result.tools) || result.tools.length > 150) {
    throw new ToolProblem(malformed)
  }
  const seen = new Set<string>()
  return result.tools.map((raw): Entry => {
    const tool = externalTool.safeParse(raw)
    if (!tool.success || seen.has(tool.data.name)) {
      throw new ToolProblem(malformed)
    }
    seen.add(tool.data.name)
    return gatewayEntry(suite, tool.data)
  })
}

export async function callGateway(
  fetcher: Gateway,
  tool: Entry,
  input: Record<string, unknown>,
  signal: AbortSignal
) {
  return textResult(
    await request(fetcher, tool.suite, 'tools/call', { name: tool.name, arguments: input }, signal)
  )
}
