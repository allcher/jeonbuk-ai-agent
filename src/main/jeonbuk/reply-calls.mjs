import { createHash, randomUUID } from 'node:crypto'
import { formAnswer } from './form-evidence.mjs'

// A gateway may restart its counter even within one turn. The engine persists these ids and
// replays them verbatim, so neither history nor outbound requests need a second translation.
function numberCalls(model) {
  const reply = randomUUID()
  function assign(call, slot) {
    if (typeof call?.id !== 'string' || !call.id) {
      return false
    }
    // Slots can repeat or be omitted. A function name may itself arrive in fragments.
    const digest = createHash('sha256')
      .update(JSON.stringify([reply, slot, call.id]))
      .digest('hex')
    const prefix = slot.startsWith('block:') ? 'toolu_' : 'call_'
    call.id = /mistral/i.test(model) ? digest.slice(0, 9) : prefix + digest.slice(0, 24)
    return true
  }
  return (text) => {
    if (!text.includes('"tool_use"') && !text.includes('"tool_calls"')) {
      return text
    }
    let data
    try {
      data = JSON.parse(text)
    } catch {
      return text
    }
    let changed = false
    if (data.type === 'content_block_start' && data.content_block?.type === 'tool_use') {
      changed = assign(data.content_block, `block:${data.index}`)
    }
    if (Array.isArray(data.content)) {
      for (const [i, part] of data.content.entries()) {
        if (part?.type === 'tool_use' && assign(part, `block:${i}`)) {
          changed = true
        }
      }
    }
    if (Array.isArray(data.choices)) {
      for (const [i, choice] of data.choices.entries()) {
        const calls = choice?.delta?.tool_calls ?? choice?.message?.tool_calls
        if (Array.isArray(calls)) {
          for (const [j, call] of calls.entries()) {
            if (assign(call, `chat:${choice.index ?? i}:${call?.index ?? j}`)) {
              changed = true
            }
          }
        }
      }
    }
    return changed ? JSON.stringify(data) : text
  }
}

function eventData(event, rewrite) {
  const lines = event.split(/\r?\n/)
  const fields = lines.filter((line) => line.startsWith('data:'))
  const input = fields.map((line) => line.slice(5).trimStart()).join('\n')
  const output = rewrite(input)
  if (input === output) {
    return event
  }
  return [...lines.filter((line) => !line.startsWith('data:')), `data: ${output}`].join('\n')
}

async function* numberedEvents(response, model, reset) {
  const stream = response.headers.get('content-type')?.includes('text/event-stream')
  const rewrite = numberCalls(model)
  const decoder = new TextDecoder()
  let pending = ''
  for await (const chunk of response.body) {
    reset()
    pending += decoder.decode(chunk, { stream: true })
    if (stream) {
      const parts = pending.split(/(\r?\n\r?\n)/)
      pending = parts.pop()
      for (let i = 0; i < parts.length; i += 2) {
        yield Buffer.from(eventData(parts[i], rewrite) + parts[i + 1])
      }
    }
  }
  pending += decoder.decode()
  if (pending) {
    yield Buffer.from(stream ? eventData(pending, rewrite) : rewrite(pending))
  }
}

// A source line can straddle several text deltas. Only assemble replies to a saved form.
export async function* replyCalls(response, model, reset, evidence) {
  const chunks = numberedEvents(response, model, reset)
  if (!evidence?.size) {
    yield* chunks
    return
  }
  const stream = response.headers.get('content-type')?.includes('text/event-stream')
  const events = []
  const text = []
  let tool = false
  function collect(input, event) {
    let data
    try {
      data = JSON.parse(input)
    } catch {
      return input
    }
    const choice = data.choices?.[0]
    const part = choice?.delta ?? choice?.message
    const blocks = data.content_block
      ? [data.content_block]
      : Array.isArray(data.content)
        ? data.content
        : []
    if (
      part?.tool_calls?.length ||
      blocks.some((b) => b.type === 'tool_use') ||
      data.type === 'error'
    ) {
      tool = true
    }
    function add(obj, key) {
      if (typeof obj?.[key] === 'string' && obj[key]) {
        text.push({ obj, key })
        event.data = data
      }
    }
    for (const block of blocks) {
      if (block.type === 'text') {
        add(block, 'text')
      }
    }
    if (data.delta?.type === 'text_delta') {
      add(data.delta, 'text')
    }
    add(part, 'content')
    return input
  }
  for await (const bytes of chunks) {
    if (tool) {
      yield bytes
      continue
    }
    const event = { bytes }
    const input = bytes.toString()
    if (stream) {
      eventData(input, (s) => collect(s, event))
    } else {
      collect(input, event)
    }
    events.push(event)
    if (tool) {
      for (const item of events) {
        yield item.bytes
      }
      events.length = 0
    }
  }
  if (text.length && !tool) {
    const answer = formAnswer(text.map(({ obj, key }) => obj[key]).join(''), evidence)
    for (const { obj, key } of text) {
      obj[key] = ''
    }
    const last = text.at(-1)
    last.obj[last.key] = answer
  }
  for (const { bytes, data } of events) {
    if (!data) {
      yield bytes
    } else {
      const json = JSON.stringify(data)
      yield Buffer.from(stream ? `${eventData(bytes.toString().trimEnd(), () => json)}\n\n` : json)
    }
  }
}
