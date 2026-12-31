// OpenCode drops Gemini's extra_content when it reconstructs a tool call.
const sessions = new WeakMap()

export function restoreCalls(session, model, calls) {
  const stored = sessions.get(session)?.get(model)
  if (!stored) {
    return calls
  }
  return calls.map((call) => {
    const signature = stored.get(call.id)
    const extra = call.extra_content
    if (!signature || extra?.google?.thought_signature) {
      return call
    }
    return {
      ...call,
      extra_content: { ...extra, google: { ...extra?.google, thought_signature: signature } }
    }
  })
}

export function rememberCalls(session, model, reading) {
  if (!model.startsWith('gemini-')) {
    return reading
  }
  const decoder = new TextDecoder()
  let pending = ''
  const parts = new Map()
  function take(line) {
    if (!line.includes('"tool_calls"')) {
      return
    }
    let chunk
    try {
      chunk = JSON.parse(line.replace(/^data:\s*/, ''))
    } catch {
      return
    }
    const choice = chunk?.choices?.[0]
    const calls = choice?.delta?.tool_calls ?? choice?.message?.tool_calls
    if (!Array.isArray(calls)) {
      return
    }
    for (const [index, call] of calls.entries()) {
      const slot = call?.index ?? index
      const id = call?.id ?? parts.get(slot)
      if (typeof id !== 'string' || !id || id.length > 512) {
        continue
      }
      parts.set(slot, id)
      const signature = call.extra_content?.google?.thought_signature
      if (typeof signature !== 'string' || !signature || signature.length > 65536) {
        continue
      }
      const models = sessions.get(session) ?? new Map()
      const stored = models.get(model) ?? new Map()
      stored.set(id, signature)
      if (stored.size > 64) {
        stored.delete(stored.keys().next().value)
      }
      models.set(model, stored)
      sessions.set(session, models)
    }
  }
  return {
    write(bytes) {
      reading?.write(bytes)
      const lines = (pending + decoder.decode(bytes, { stream: true })).split(/\r?\n/)
      pending = lines.pop()
      if (pending.length > 4 * 1024 * 1024) {
        pending = ''
      }
      for (const line of lines) {
        take(line)
      }
    },
    finish() {
      take(pending + decoder.decode())
      reading?.finish()
    }
  }
}
