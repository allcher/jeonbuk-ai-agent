import { randomUUID } from 'node:crypto'
import { mediaSpec } from './model-menu.mjs'
import { restoreCalls } from './gemini-calls.mjs'

export function readChat(wire) {
  const messages = []
  const system = []
  if (!Array.isArray(wire.messages)) {
    throw new Error('messages')
  }
  for (const message of wire.messages) {
    const { role, content } = message
    if (role === 'system' || role === 'developer') {
      if (typeof content === 'string') {
        system.push(content)
      } else if (Array.isArray(content)) {
        system.push(...content.filter((p) => p.type === 'text').map((p) => p.text))
      }
    } else if (role === 'tool') {
      messages.push({
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: message.tool_call_id, content }]
      })
    } else if (role === 'assistant' && message.tool_calls) {
      const parts = message.tool_calls.map((call) => ({
        type: 'tool_use',
        name: call.function.name,
        ...(call.function.name === 'school_hwpx' ? { input: call.function.arguments } : {}),
        id: call.id
      }))
      messages.push({ role, content: parts })
    } else {
      messages.push({ role, content })
    }
  }
  const tools = wire.tools?.map((tool) => {
    if (tool?.type !== 'function' || typeof tool.function?.name !== 'string') {
      throw new Error('tool')
    }
    return { name: tool.function.name }
  })
  return { model: wire.model, stream: wire.stream, system: system.join('\n'), messages, tools }
}

export function chatRequest(wire, body, selected, teacher = true, session = undefined) {
  const allowed = new Set(body.tools?.map((t) => t.name))
  const retained = new Set(
    body.messages.flatMap((m) =>
      Array.isArray(m.content)
        ? m.content.filter((p) => p.type === 'tool_use').map((p) => p.id)
        : []
    )
  )
  const messages = wire.messages.flatMap((message) => {
    if (['system', 'developer'].includes(message.role)) {
      return []
    }
    if (message.role === 'tool' && !retained.has(message.tool_call_id)) {
      return []
    }
    if (message.role === 'assistant' && message.tool_calls) {
      const calls = message.tool_calls.filter((c) => retained.has(c.id))
      if (!calls.length && !message.content) {
        return []
      }
      return [
        {
          ...message,
          tool_calls: calls.length ? restoreCalls(session, body.model, calls) : undefined
        }
      ]
    }
    return [message]
  })
  if (body.system) {
    messages.unshift({ role: 'system', content: body.system })
  }
  const tools =
    teacher && selected.status === '대화만'
      ? []
      : wire.tools?.filter((t) => allowed.has(t.function.name))
  const payload = {
    model: body.model,
    messages,
    stream: Boolean(wire.stream),
    ...(wire.stream ? { stream_options: { include_usage: true } } : {}),
    ...(tools?.length ? { tools } : {})
  }
  const effort = teacher ? 'medium' : wire.reasoning_effort
  if (selected.effortSupported && ['low', 'medium', 'high'].includes(effort)) {
    payload.reasoning_effort = effort
  }
  if (Number.isSafeInteger(wire.max_tokens) && wire.max_tokens > 0) {
    payload.max_tokens = wire.max_tokens
  }
  return payload
}

export function answerChat(res, model, stream, text) {
  const base = { id: `chatcmpl-${randomUUID()}`, created: Math.floor(Date.now() / 1000), model }
  if (!stream) {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        ...base,
        object: 'chat.completion',
        choices: [
          { index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }
        ]
      })
    )
    return
  }
  const chunk = (delta, reason) =>
    `data: ${JSON.stringify({
      ...base,
      object: 'chat.completion.chunk',
      choices: [{ index: 0, delta, finish_reason: reason }]
    })}\n\n`
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' })
  res.end(
    `${chunk({ role: 'assistant', content: text }, null) + chunk({}, 'stop')}data: [DONE]\n\n`
  )
}

async function renderMedia(model, wire, rooms, media, lease, signal, turn) {
  if (model.quoteOnly) {
    return '이 프로그램에서는 아직 만들 수 없어요. 그림을 바로 돌려주는 모델을 골라 주세요.'
  }
  if (model.kind === 'video') {
    const price = await media.models.quote('video', model.id, signal)
    if (!price) {
      return '동영상 예상 비용을 확인하지 못했어요. 동영상은 만들지 않았습니다.'
    }
    const suffix = { minimum: ' 이상', maximum: ' 이하', approximate: ' 어림', exact: '' }
    return `${model.label} · ${
      mediaSpec('video', model.id).size
    } · 예상 ${price.credits.toLocaleString('ko-KR', { maximumFractionDigits: 4 })} 크레딧${
      suffix[price.bound]
    }. 이번 판에서는 동영상 비용만 확인합니다.`
  }
  const native = lease.row.role === 'orca'
  const row = native && lease.workspace ? { ...lease.row, root: lease.workspace } : lease.row
  if (row.role !== 'folder' && !(native && row.root)) {
    return '그림을 저장할 폴더봇 대화에서 그림 모델을 골라 주세요.'
  }
  const last = wire.messages.at(-1)
  const content = last?.content
  const prompt =
    Array.isArray(content) && content.length === 1 && content[0]?.type === 'text'
      ? content[0].text
      : content
  if (last?.role !== 'user' || typeof prompt !== 'string') {
    return '그림에 넣을 내용을 글로만 적어 주세요.'
  }
  // Native first turns carry Orca's setup and workspace instructions ahead of the person's text.
  if (native && (!lease.person || !prompt.trimEnd().endsWith(lease.person))) {
    return '그림 설명을 확인하지 못했어요. 2,000자 이내의 글로만 다시 부탁해 주세요.'
  }
  const result = await rooms.pictures.request(
    row,
    { prompt: native ? lease.person : prompt },
    signal,
    rooms.mailLimit.turn,
    model.id,
    lease.sessionId
  )
  if (typeof result === 'string') {
    return result
  }
  if (turn) {
    turn.changed = true
  }
  rooms.activity.record(result.folder, '그림 만듦', result.name)
  if (turn) {
    rooms.delegations.saved(row, [], result.name, turn)
  }
  return `${result.folder} 폴더에 ${result.name}을 저장했어요.`
}

const directTurns = new WeakMap()
export async function answerMedia(res, model, wire, rooms, media, lease, signal, turn) {
  let current = turn ?? directTurns.get(lease.signal)
  if (!turn && (!current || current.round !== rooms.mailLimit.turn)) {
    current = { round: rooms.mailLimit.turn }
    directTurns.set(lease.signal, current)
  }
  current.media ??= renderMedia(model, wire, rooms, media, lease, signal, turn).catch(
    () => '그림이나 동영상 요청을 처리하지 못했어요. 설명과 폴더, 그림 기록을 확인해 주세요.'
  )
  answerChat(res, wire.model, wire.stream, await current.media)
}
