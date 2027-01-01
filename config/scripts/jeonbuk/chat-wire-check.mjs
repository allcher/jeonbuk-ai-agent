import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { startBridge } from '../../../src/main/jeonbuk/bridge.mjs'
import { creditMeter } from '../../../src/main/jeonbuk/credit-meter.mjs'
import { createModelMenu } from '../../../src/main/jeonbuk/model-menu.mjs'
import { chatRequest, readChat } from '../../../src/main/jeonbuk/chat-wire.mjs'
import { engineEnvironment } from '../../../src/main/jeonbuk/environment.mjs'
import { rememberCalls } from '../../../src/main/jeonbuk/gemini-calls.mjs'
import { replyCalls } from '../../../src/main/jeonbuk/reply-calls.mjs'

assert(process.argv[2])
const dir = mkdtempSync(join(resolve(process.argv[2]), '두공급자-'))
const root = join(dir, '뉴스')
const profile = join(dir, '상태')
mkdirSync(profile)
mkdirSync(root)
const chat = [{ id: 'claude-haiku-5-5', label: 'Haiku 5.5' }]
const demo = 'new-letter-2027'
const sample = [
  { id: chat[0].id, type: 'llm' },
  { id: demo, type: 'llm', owned_by: '교실', supported_parameters: ['reasoning_effort'] },
  { id: 'voice-test', type: 'audio' },
  { id: 'example-image', type: 'image' },
  { id: 'example-video', type: 'video' }
]
const signal = new AbortController().signal
const gemini = 'gemini-example'
const reader = rememberCalls(signal, gemini)
const metadata = { google: { thought_signature: '가상 응답 표시' } }
for (const call of [
  { index: 0, id: 'one' },
  { index: 0, extra_content: metadata }
]) {
  const chunk = JSON.stringify({ choices: [{ delta: { tool_calls: [call] } }] })
  for (const byte of Buffer.from(`data: ${chunk}\r\n\r\n`)) {
    reader.write(Uint8Array.of(byte))
  }
}
reader.finish()
function replay(session, model = gemini) {
  const wire = {
    model,
    messages: [
      { role: 'assistant', tool_calls: [{ id: 'one', function: { name: 'school_create' } }] }
    ]
  }
  return chatRequest(wire, readChat(wire), {}, true, session).messages[0].tool_calls[0]
    .extra_content
}
assert.deepEqual(replay(signal), metadata)
assert.equal(replay(new AbortController().signal), undefined)
assert.equal(replay(signal, 'gemini-different'), undefined)
const delta = (...tool_calls) =>
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls } }] })}\n\n`
const part = { id: '1', index: 0, function: { name: 'school_list', arguments: '' } }
const data = [
  delta(part, { ...part, index: 1 }),
  delta(part),
  delta({ index: 0, extra_content: metadata }),
  'data: [DONE]\n\n'
].join('')
async function numberedChat() {
  const reply = new Response(data, { headers: { 'content-type': 'text/event-stream' } })
  const chunks = await Array.fromAsync(replyCalls(reply, gemini, () => {}))
  const capture = rememberCalls(signal, gemini)
  for (const chunk of chunks) {
    capture.write(chunk)
  }
  capture.finish()
  const lines = Buffer.concat(chunks).toString().trim().split('\n\n')
  assert.equal(lines.pop(), 'data: [DONE]')
  const [first, again, signature] = lines.map(
    (line) => JSON.parse(line.slice(5)).choices[0].delta.tool_calls
  )
  assert.match(first[0].id, /^call_[a-zA-Z0-9_-]+$/)
  assert.notEqual(first[0].id, first[1].id)
  assert.equal(first[0].id, again[0].id)
  assert.equal(signature[0].id, undefined)
  const wire = {
    model: gemini,
    messages: [
      { role: 'assistant', tool_calls: first },
      ...first.map((call) => ({ role: 'tool', tool_call_id: call.id, content: '확인' }))
    ]
  }
  const outbound = () => chatRequest(wire, readChat(wire), {}, true, signal).messages
  const [answer, ...results] = outbound()
  assert.deepEqual(answer.tool_calls[0].extra_content, metadata)
  assert.deepEqual(
    results.map((r) => r.tool_call_id),
    answer.tool_calls.map((c) => c.id)
  )
  assert.deepEqual(outbound(), [answer, ...results])
  return first[0].id
}
assert.notEqual(await numberedChat(), await numberedChat())
for (const slot of [{}, { index: 0 }]) {
  const start = (id) => delta({ ...slot, id, function: { name: 'school_list', arguments: '' } })
  const continuation = delta({ ...slot, function: { arguments: '{"id":"원문"}' } })
  const update = delta({ ...slot, id: 'x1', function: { arguments: '{}' } })
  const stream = [start('x1'), start('x2'), continuation, update].join('')
  const reply = new Response(stream, { headers: { 'content-type': 'text/event-stream' } })
  const chunks = await Array.fromAsync(replyCalls(reply, gemini, () => {}))
  const [first, second, rest, again] = Buffer.concat(chunks).toString().split('\n\n')
  const call = (line) => JSON.parse(line.slice(5)).choices[0].delta.tool_calls[0]
  assert.notEqual(call(first).id, call(second).id)
  assert.equal(`${rest}\n\n`, continuation)
  assert.deepEqual(call(again), { ...slot, id: call(first).id, function: { arguments: '{}' } })
}
const source = createModelMenu({
  session: () => signal,
  chat,
  call: async () => ({ data: sample })
})
let last, app
try {
  source.bind(profile)
  await source.models()
  const menu = createModelMenu({
    session: () => signal,
    chat,
    call: async (route) => {
      if (route === 'estimate/') {
        return { kind: 'video', model: 'example-video', credits: 13, bound: 'exact' }
      }
      throw new Error('연결 끊김')
    }
  })
  menu.bind(profile)
  const list = await menu.menu({ kind: 'all' })
  assert.equal(list.stale, true)
  assert.equal(list.rows.length, 4)
  const model = menu.known().find((item) => item.id === demo)
  const original = engineEnvironment(
    profile,
    dir,
    'http://127.0.0.1',
    '',
    menu.known(),
    false,
    false
  )
  const variants = JSON.parse(original.OPENCODE_CONFIG_CONTENT).provider['jbai-chat'].models[demo]
    .variants
  const picked = {
    model: demo,
    messages: [{ role: 'user', content: '시험' }],
    reasoning_effort: variants.high.reasoningEffort
  }
  assert.equal(chatRequest(picked, readChat(picked), model, false).reasoning_effort, 'high')
  assert.equal(chatRequest(picked, readChat(picked), {}, false).reasoning_effort, undefined)
  assert.equal(chatRequest(picked, readChat(picked), {}, true).reasoning_effort, undefined)
  const received = []
  app = await startBridge({
    profile,
    home: join(dir, '엔진'),
    repo: process.cwd(),
    models: chat,
    requireKey() {},
    lookup: () => ({ agent: 'opencode', id: 'bot', name: '뉴스' }),
    sessionBot: () => 'bot',
    media: { models: menu },
    meter: creditMeter(
      (reading) => {
        last = reading
      },
      async () => {}
    ),
    forward: async (bytes, stop, compatible) => {
      stop.throwIfAborted()
      const request = JSON.parse(bytes.toString())
      received.push({ request, compatible })
      const value = {
        object: 'chat.completion.chunk',
        choices: [],
        billing: { deducted_credit: '1.2345' },
        usage: { prompt_tokens: 21, completion_tokens: 14 }
      }
      return new Response(`data: ${JSON.stringify(value)}\n\ndata: [DONE]\n\n`, {
        headers: { 'content-type': 'text/event-stream' }
      })
    }
  })
  await app.desk.handle({ action: 'attach', root, botId: 'bot' })
  const ticket = app.tickets.issue('가짜 대화')
  app.tickets.started(ticket, { onExit() {} })
  const config = JSON.parse(app.environment.OPENCODE_CONFIG_CONTENT)
  assert.deepEqual(config.enabled_providers, ['jbai', 'jbai-chat'])
  assert(config.provider.jbai.models[chat[0].id])
  assert(config.provider['jbai-chat'].models[demo])
  assert(!config.provider['jbai-chat'].models['example-image'])
  // The engine may run commands because its plugin asks the bridge before each one.
  assert.equal(config.permission['*'], 'deny')
  assert.equal(config.permission.external_directory, 'ask')
  assert.equal(config.permission.bash, 'allow')
  assert.match(config.plugin[0], /\/plugin\.mjs$/)
  const asked = []
  const asking = app.tickets.issue('허락 시험', root)
  app.tickets.started(asking, {
    onExit() {},
    schoolCommands: {
      signal: new AbortController().signal,
      refused: false,
      reviewed() {},
      async ask(callId) {
        asked.push(callId)
        return false
      }
    }
  })
  const check = async (callID, command) =>
    (
      await fetch(new URL('/check', app.environment.JBAI_BRIDGE), {
        method: 'POST',
        headers: { 'x-jbai': asking },
        body: JSON.stringify({ tool: 'bash', callID, args: { command } }),
        signal: AbortSignal.timeout(5000)
      })
    ).status
  assert.equal(await check('보기', 'Get-ChildItem'), 200)
  assert.deepEqual(asked, [])
  assert.equal(await check('끄기', 'Stop-Computer'), 403)
  assert.deepEqual(asked, ['끄기'])
  const send = async (body, turn = '1') => {
    const response = await fetch(new URL('/v1/chat/completions', app.environment.JBAI_BRIDGE), {
      method: 'POST',
      headers: { authorization: `Bearer ${ticket}`, 'x-jbai-turn': turn },
      body: JSON.stringify({
        model: demo,
        stream: true,
        messages: [{ role: 'user', content: '가짜 교실 소식' }],
        ...body
      }),
      signal: AbortSignal.timeout(5000)
    })
    return { code: response.status, text: await response.text() }
  }
  const tools = [
    { type: 'function', function: { name: 'school_create', parameters: { type: 'object' } } }
  ]
  const first = await send({ tools })
  assert.equal(first.code, 200)
  assert.match(first.text, /\[DONE\]/)
  assert.equal(last.bots[0].amount, 1.2345)
  assert.equal(received[0].compatible, true)
  assert.deepEqual(received[0].request.tools, tools)
  assert.equal(received[0].request.reasoning_effort, 'medium')
  assert.equal(received[0].request.stream_options.include_usage, true)
  assert.match(received[0].request.messages[0].content, /폴더봇/)
  assert.equal((await send({ model: '등록되지 않음' })).code, 403)
  assert.equal((await send({ tools: [{ name: 'school_read' }] })).code, 403)
  assert.match((await send({ model: 'example-video' }, '2')).text, /예상 13 크레딧/)
  assert.equal(received.length, 1)
  assert.doesNotMatch(readFileSync(join(profile, 'school-models.json'), 'utf8'), /ticket|secret/)
  console.log(
    '두 공급자 분리, 새 이름과 저장한 목록, 도구 형식, 사용량, 동영상 견적, 잘못된 입력 통과'
  )
} finally {
  app?.close()
  rmSync(dir, { force: true, recursive: true })
}
