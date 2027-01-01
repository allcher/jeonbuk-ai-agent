import { once } from 'node:events'
import { replyCalls } from './reply-calls.mjs'

function interrupted(idle, changed) {
  const why = idle ? '전북AI에서 5분 동안 응답이 오지 않았습니다.' : '전북AI와 연결이 끊겼습니다.'
  const saved = changed
    ? '이번 요청에서 파일이나 폴더가 바뀌었습니다. 작업 폴더를 먼저 확인해 주세요.'
    : '이번 요청에서 바뀐 파일이나 폴더가 없습니다.'
  return `${why} ${saved} 같은 말을 다시 보내 주세요.`
}
const conversationMessage =
  '이전 대화와 현재 작업 내용이 달라 이어서 답하지 못했습니다. 새 대화에서 저장한 파일을 열어 이어 달라고 요청해 주세요.'

const isThinking = (part) => part.type === 'thinking' || part.type === 'redacted_thinking'
const thinkingKey = (part) => part.signature ?? part.data

/** Without the listed thinking, or without any. Undefined when nothing is left out or left over. */
export function withoutThinking(body, refused = undefined) {
  if (refused?.size === 0 || !Array.isArray(body.messages)) {
    return undefined
  }
  let removed = false
  const messages = body.messages.flatMap((message) => {
    if (message.role !== 'assistant' || !Array.isArray(message.content)) {
      return [message]
    }
    const content = message.content.filter(
      (part) => !isThinking(part) || (refused && !refused.has(thinkingKey(part)))
    )
    removed ||= content.length !== message.content.length
    return content.length ? [{ ...message, content }] : []
  })
  return removed && messages.length ? { ...body, messages } : undefined
}

function fail(res, message) {
  const data = JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message } })
  if (res.headersSent) {
    res.end(`\n\nevent: error\ndata: ${data}\n\n`)
  } else {
    res.writeHead(400, { 'Content-Type': 'application/json' }).end(data)
  }
}

export async function relayMessage(
  body,
  forward,
  res,
  signal,
  idleMs = 300_000,
  changed = () => false,
  reading = undefined,
  refused = new Set(),
  teacher = false,
  evidence
) {
  const idle = new AbortController()
  const stop = AbortSignal.any([signal, idle.signal])
  let timer
  function reset() {
    clearTimeout(timer)
    timer = setTimeout(() => idle.abort(), idleMs)
    timer.unref()
  }
  async function request(payload) {
    stop.throwIfAborted()
    reset()
    const response = await forward(Buffer.from(JSON.stringify(payload)), stop)
    reset()
    return response
  }
  try {
    let response = await request(body)
    // A changed prefix invalidates later thinking too. Never replay a successful tool request.
    if (response.status === 400 && Array.isArray(body.messages)) {
      const details = await response.text()
      if (/thinking.{0,80}bound to a different conversation/i.test(details)) {
        const retry = withoutThinking(body)
        if (!retry) {
          return fail(res, conversationMessage)
        }
        // The engine sends the same thinking with every later call; leave it out from the start.
        for (const part of body.messages.flatMap(({ content }) => content)) {
          if (isThinking(part)) {
            refused.add(thinkingKey(part))
          }
        }
        response = await request(retry)
        if (response.status === 400) {
          await response.body?.cancel()
          return fail(res, conversationMessage)
        }
      } else {
        response = new Response(details, { status: response.status, headers: response.headers })
      }
    }
    stop.throwIfAborted()
    res.writeHead(response.status, {
      'Content-Type': response.headers.get('content-type') ?? 'application/json'
    })
    if (response.body) {
      const chunks =
        teacher && response.ok ? replyCalls(response, body.model, reset, evidence) : response.body
      for await (const bytes of chunks) {
        stop.throwIfAborted()
        if (response.ok) {
          reading?.write(bytes)
        }
        reset()
        if (!res.write(bytes)) {
          await once(res, 'drain', { signal: stop })
        }
      }
    }
    res.end()
  } catch {
    if (!signal.aborted && !res.destroyed) {
      fail(res, interrupted(idle.signal.aborted, changed()))
    } else {
      res.destroy()
    }
  } finally {
    clearTimeout(timer)
    reading?.finish()
  }
}
