import { createHash } from 'node:crypto'
import { z } from 'zod'
import { isPlainRecord } from '#shared/validation/plain-record'
import { takeMatchedResponseIds } from '#shared/mcp-servers/mcp-tools-list-jsonrpc'
import type { ToolDescription } from '#shared/jeonbuk-tools'

export const toolName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/)
export const suiteName = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/)
export const externalTool = z.object({
  name: toolName,
  inputSchema: z.object({ type: z.literal('object') }).passthrough()
})
export type Entry = ToolDescription & {
  source: 'gateway' | 'school'
  suite: string
  name: string
  inputSchema: Record<string, unknown>
}
export type ToolLease = {
  row: { id: string; name: string; botId: string }
  sessionId: string
  signal: AbortSignal
}

export class ToolProblem extends Error {}
export const failed = '도구에서 자료를 가져오지 못했습니다. 잠시 뒤 다시 시도해 주세요.'
export const unavailable = '이 도구는 꺼져 있거나 이 봇에 연결되지 않았습니다.'
export const malformed = '도구의 응답을 확인할 수 없어 작업을 멈췄습니다.'
export const slow = '도구의 응답이 늦어 기다리기를 멈췄습니다. 잠시 뒤 다시 시도해 주세요.'
export function explainTool(error: unknown) {
  if (error instanceof ToolProblem) {
    return error.message
  }
  return error instanceof Error && error.name === 'TimeoutError' ? slow : failed
}

export function toolId(source: Entry['source'], suite: string, name: string) {
  return `t${createHash('sha256').update(`${source}/${suite}/${name}`).digest('hex').slice(0, 20)}`
}

export function describe({
  id,
  title,
  purpose,
  destination,
  changes,
  confirm
}: Entry): ToolDescription {
  return { id, title, purpose, destination, changes, confirm }
}

export function rpcResult(data: unknown, id: string | number): Record<string, unknown> {
  if (
    !isPlainRecord(data) ||
    data.jsonrpc !== '2.0' ||
    !takeMatchedResponseIds(data, new Set([id])).size
  ) {
    throw new ToolProblem(malformed)
  }
  if (data.error) {
    throw new ToolProblem(failed)
  }
  if (!isPlainRecord(data.result)) {
    throw new ToolProblem(malformed)
  }
  return data.result
}

export function textResult(result: Record<string, unknown>): string {
  if (result.isError) {
    throw new ToolProblem(failed)
  }
  if (!Array.isArray(result.content) || !result.content.length) {
    throw new ToolProblem(malformed)
  }
  const text = result.content
    .map((part) => {
      if (!isPlainRecord(part) || part.type !== 'text' || typeof part.text !== 'string') {
        throw new ToolProblem(malformed)
      }
      return part.text
    })
    .join('\n')
    .trim()
  if (!text || text.length > 60000) {
    throw new ToolProblem(malformed)
  }
  return text
}

// Keep the executable contract, never prose or references supplied by a remote server.
export function schemaForBot(schema: Record<string, unknown>, depth = 0): Record<string, unknown> {
  if (depth > 5) {
    throw new ToolProblem(malformed)
  }
  const cleaned: Record<string, unknown> = {}
  if (
    typeof schema.type === 'string' &&
    ['string', 'integer', 'number', 'boolean', 'object', 'array'].includes(schema.type)
  ) {
    cleaned.type = schema.type
  }
  if (isPlainRecord(schema.properties)) {
    cleaned.properties = Object.fromEntries(
      Object.entries(schema.properties).map(([key, value]) => {
        if (!toolName.safeParse(key).success || !isPlainRecord(value)) {
          throw new ToolProblem(malformed)
        }
        return [key, schemaForBot(value, depth + 1)]
      })
    )
  }
  if (Array.isArray(schema.required)) {
    cleaned.required = schema.required.filter(
      (key) => typeof key === 'string' && toolName.safeParse(key).success
    )
  }
  if (isPlainRecord(schema.items)) {
    cleaned.items = schemaForBot(schema.items, depth + 1)
  }
  if (Array.isArray(schema.enum) && schema.enum.length <= 60) {
    cleaned.enum = schema.enum.filter(
      (v) =>
        typeof v === 'number' ||
        typeof v === 'boolean' ||
        (typeof v === 'string' && /^[\w가-힣.-]{1,50}$/.test(v))
    )
  }
  return cleaned
}

export function prepareToolArguments(input: unknown) {
  if (!isPlainRecord(input) || JSON.stringify(input).length > 16000) {
    throw new ToolProblem('도구에 보낼 내용과 길이를 확인해 주세요.')
  }
  return input
}
