import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { startBridge } from '../../../src/main/jeonbuk/bridge.mjs'
import { Classroom } from '../../../src/main/jeonbuk/plugin.mjs'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { makeHwpx } from '../../../src/main/jeonbuk/hwpx.mjs'
import { findHwpx } from '../../../src/main/jeonbuk/hwpx-edit.mjs'

async function cardPlacement() {
  const bundle = await build({
    entryPoints: ['src/renderer/src/jeonbuk-ui/hwpx-edits.ts'],
    bundle: true,
    write: false,
    format: 'esm',
    plugins: [
      {
        name: 'teacher',
        setup(builder) {
          builder.onResolve({ filter: /^\.\/mode$/ }, () => ({
            path: 'mode',
            namespace: 'teacher'
          }))
          builder.onLoad({ filter: /.*/, namespace: 'teacher' }, () => ({
            contents: 'export const jeonbukUI=true'
          }))
        }
      }
    ]
  })
  return import(
    `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`
  )
}

function replay(history, rows) {
  const require = createRequire(import.meta.url)
  require('tsx/cjs')
  const { AcpItemOwnership } = require('../../../src/main/acp/timeline/acp-item-ownership.ts')
  const { AcpToolTimeline } = require('../../../src/main/acp/timeline/acp-tool-timeline.ts')
  const owners = new AcpItemOwnership()
  const timeline = new AcpToolTimeline(owners)
  for (const { info, parts } of history) {
    if (info.role !== 'assistant') {
      continue
    }
    const turn = info.parentID
    owners.open(turn)
    for (const part of parts.filter((p) => p.type === 'tool')) {
      assert.equal(part.state.status, 'completed', JSON.stringify(part.state))
      const { callID: toolCallId, tool: title, state } = part
      for (const status of ['pending', 'in_progress', 'in_progress', 'completed']) {
        const [event] = timeline.translate(
          {
            sessionUpdate: status === 'pending' ? 'tool_call' : 'tool_call_update',
            title,
            toolCallId,
            status,
            rawInput: state.input,
            rawOutput: status === 'completed' ? state.output : undefined
          },
          {},
          { turn }
        )
        assert.equal(event.item, `tool:${toolCallId}`)
        if (status !== 'completed') {
          continue
        }
        const row = { turn, callId: event.body.callId, output: event.body.output.head }
        if (rows.has(event.item)) {
          assert.deepEqual(rows.get(event.item), row)
        }
        rows.set(event.item, row)
      }
    }
  }
}

assert.ok(process.argv[2])
const phase = process.argv[3]
const base = phase
  ? resolve(process.argv[2])
  : mkdtempSync(join(resolve(process.argv[2]), '같은 부름 번호 '))
const root = join(base, '작업실', '음악')
const profile = join(base, '사용자')
const home = join(base, '홈')
const file = join(root, '공연 순서.hwpx')
const current = () => readFileSync(file)
const find = (word) => findHwpx(current(), word, file).matches
const original = join(base, '원본.hwpx')
const saved = join(base, '첫 고침.hwpx')
const log = join(base, '대화.json')
if (!phase) {
  for (const folder of [root, profile, home]) {
    mkdirSync(folder, { recursive: true })
  }
  const source = makeHwpx(
    ['여름 무대', '합창 시작', '합창 마침'].map((text) => ({ type: 'paragraph', text }))
  )
  writeFileSync(file, source)
  writeFileSync(original, source)
  for (const step of ['first', 'resume']) {
    execFileSync(process.execPath, [import.meta.filename, base, step], {
      windowsHide: true,
      timeout: 60000,
      stdio: 'inherit',
      env: { ...process.env, ORCA_BACKGROUND_LAUNCH: '1' }
    })
  }
} else {
  process.env.JBAI_WORKROOM = join(base, '작업실')
  const bot = { id: 'sample', name: '음악', agent: 'opencode', folder: 'sample' }
  const prior =
    phase === 'first' ? { messages: [], history: [], rows: [] } : JSON.parse(readFileSync(log))
  const { messages, history } = prior
  const rows = new Map(prior.rows)
  replay(history, rows)
  assert.equal(rows.size, phase === 'first' ? 0 : 1)
  let reply, sent
  const bridge = await startBridge({
    repo: resolve('.'),
    home,
    profile,
    places: { homes: [], known: [], reserved: [] },
    models: [{ id: 'claude-haiku-5-5', label: '모의' }],
    lookup: () => bot,
    sessionBot: () => bot.id,
    requireKey() {},
    forward(bytes) {
      sent = JSON.parse(bytes)
      const content = reply.map(({ name, input }, i) => ({
        type: 'tool_use',
        id: `toolu_${i + 1}`,
        name,
        input
      }))
      if (!sent.stream) {
        return Response.json({ id: 'msg_1', content })
      }
      const data = content
        .map(
          (content_block, index) =>
            `data: ${JSON.stringify({ type: 'content_block_start', index, content_block })}\r\n\r\n`
        )
        .join('')
      return new Response(
        new ReadableStream({
          start(controller) {
            for (const byte of Buffer.from(data)) {
              controller.enqueue(Uint8Array.of(byte))
            }
            controller.close()
          }
        }),
        { headers: { 'content-type': 'text/event-stream' } }
      )
    }
  })
  try {
    if (phase === 'first') {
      bridge.rooms.catalog.attach(root, bot)
    }
    const ticket = bridge.tickets.issue('한 대화', root)
    bridge.tickets.started(ticket, { onExit() {} })
    const address = bridge.environment.JBAI_BRIDGE
    process.env.JBAI_BRIDGE = address
    process.env.JBAI_TICKET = ticket
    const { tool } = await Classroom()
    async function say(turn, steps, stream) {
      reply = steps
      messages.push({
        role: 'user',
        content: [{ type: 'text', text: turn, cache_control: { type: 'ephemeral' } }]
      })
      const response = await fetch(`${address}/v1/messages`, {
        method: 'POST',
        headers: { 'x-api-key': ticket, 'x-jbai-turn': String(history.length + 1) },
        body: JSON.stringify({ model: 'claude-haiku-5-5', messages, stream }),
        signal: AbortSignal.timeout(10000)
      })
      assert.equal(response.status, 200)
      assert.equal(JSON.stringify(sent.messages), JSON.stringify(messages))
      const content = stream
        ? (await response.text())
            .trim()
            .split(/\r?\n\r?\n/)
            .map((line) => JSON.parse(line.slice(5)).content_block)
        : (await response.json()).content
      assert.equal(content.length, steps.length)
      const parts = []
      const results = []
      for (const { id, name, input } of content) {
        assert.match(id, /^toolu_[a-zA-Z0-9_-]{1,58}$/)
        const output = await tool[name].execute(input, { callID: id })
        parts.push({
          type: 'tool',
          tool: name,
          callID: id,
          state: { status: 'completed', input, output }
        })
        results.push({ type: 'tool_result', tool_use_id: id, content: output })
      }
      const signature = { type: 'thinking', thinking: '', signature: '가상 서명' }
      messages.push(
        { role: 'assistant', content: [signature, ...content] },
        { role: 'user', content: results },
        { role: 'assistant', content: '확인했습니다.' }
      )
      history.push({ info: { role: 'assistant', parentID: turn }, parts })
      replay(history, rows)
    }
    const edit = (before, after) => ({
      name: 'school_hwpx_edit',
      input: {
        name: '공연 순서.hwpx',
        before,
        after,
        tokens: find(before).map((m) => m.token)
      }
    })
    if (phase === 'first') {
      await say('계절 변경', [edit('여름', '가을')], true)
      assert.equal(find('가을').length, 1)
      assert.equal(rows.size, 1)
      writeFileSync(saved, current())
      writeFileSync(log, JSON.stringify({ messages, history, rows: [...rows] }))
    } else {
      await say('합창 변경', [edit('합창', '합주')], true)
      assert.equal(find('합주').length, 2)
      assert.equal(rows.size, 2)
      await say(
        '변경 확인',
        ['가을', '합주'].map((word) => ({ name: 'school_hwpx_find', input: { word } })),
        false
      )
      assert.equal(rows.size, 4)
      const blocks = sent.messages.flatMap((m) => m.content)
      const ids = blocks.filter((p) => p.type === 'tool_use').map((p) => p.id)
      assert.deepEqual(ids, Array.from(rows.values(), (row) => row.callId).slice(0, 2))
      assert.deepEqual(
        blocks.filter((p) => p.type === 'tool_result').map((p) => p.tool_use_id),
        ids
      )
      await checkCards(rows, bridge)
    }
  } finally {
    bridge.close()
  }
}

async function checkCards(rows, bridge) {
  const { hwpxEditsByTurn, placeHwpxEdits } = await cardPlacement()
  const messages = Array.from(rows, ([id, { callId, output }]) => ({
    id,
    role: 'assistant',
    blocks: [{ type: 'tool-result', callId, output }]
  }))
  const turns = Array.from(rows.values(), (r) => r.turn)
  const slots = Array.from(new Set(turns), (turnKey) => ({
    kind: 'message',
    turnKey,
    endsResponse: true,
    estimatedHeight: 0
  }))
  placeHwpxEdits(hwpxEditsByTurn(messages, turns), slots)
  const cards = slots.flatMap((s) => s.hwpxEdits ?? [])
  assert.deepEqual(
    cards.map((c) => c.changedCount),
    [1, 2]
  )
  for (const [index, expected] of [
    [1, readFileSync(saved)],
    [0, readFileSync(original)]
  ]) {
    await bridge.desk.handle({ action: 'undo', id: cards[index].undoId })
    assert.deepEqual(current(), expected)
  }
  console.log(
    '같은 번호 재사용, 중계 재시작과 대화 재생, 한 답의 두 부름, 카드 둘과 차례로 되돌리기 통과'
  )
}
