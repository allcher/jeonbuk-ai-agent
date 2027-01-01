import { createHash, randomUUID } from 'node:crypto'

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

export async function* replyCalls(response, model, reset) {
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
