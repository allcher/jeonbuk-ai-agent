// 이어 말할 때 앞머리가 그대로인지 진짜 엔진과 다리로 확인한다. 전북AI만 흉내 내며 바깥으로 나가지 않는다.
// node prefix-check.mjs <시험용 상위 폴더> <opencode.exe> [견줄 다른 코드 폴더]
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

const [, , first, engine, source = '.'] = process.argv
assert.ok(first && existsSync(engine ?? ''), '시험할 임시 폴더와 opencode.exe를 지정해 주세요.')
const base = mkdtempSync(join(resolve(first), 'prefix-'))
const repo = resolve(source)
process.env.JBAI_NATIVE_FILES = 'teacher'
const { startBridge } = await import(
  pathToFileURL(join(repo, 'src', 'main', 'jeonbuk', 'bridge.mjs')).href
)
const hash = (text) => createHash('sha256').update(text).digest('hex').slice(0, 24)

/** 전북AI 흉내: 생각 서명을 앞머리에 묶고, 캐시 표시가 있는 곳까지만 기억한다. */
function fakeGateway() {
  const cached = new Set()
  const calls = []
  let script = []
  const plain = (part) => {
    const { cache_control: _, ...rest } = part
    return JSON.stringify(rest)
  }
  const blocks = (body) => [
    ...(body.tools ?? []).map((part) => ['tools', part]),
    ...(typeof body.system === 'string'
      ? [{ type: 'text', text: body.system }]
      : (body.system ?? [])
    ).map((part) => ['system', part]),
    ...body.messages.flatMap((message, index) =>
      (typeof message.content === 'string'
        ? [{ type: 'text', text: message.content }]
        : message.content
      ).map((part) => [`${index}:${message.role}`, part])
    )
  ]
  const binding = (body, index) =>
    hash(
      blocks({ ...body, messages: body.messages.slice(0, index) })
        .map(([at, part]) => at + plain(part))
        .join('\n')
    )
  function forward(bytes) {
    const body = JSON.parse(bytes.toString())
    const call = { body }
    calls.push(call)
    for (const [index, message] of body.messages.entries()) {
      const at = Array.isArray(message.content)
        ? message.content.findIndex(
            (part) => part.type === 'thinking' && part.signature !== binding(body, index)
          )
        : -1
      if (at >= 0) {
        call.status = 400
        const message = `invalid_request_error - messages.${index}.content.${at}: Invalid \`signature\` in \`thinking\` block. The block is bound to a different conversation. Remove the block, or set \`thinking.block_binding.prefix_mismatch_behavior\` to "drop_block".`
        return new Response(JSON.stringify({ detail: { code: 400, message } }), { status: 400 })
      }
    }
    let text = ''
    let read = 0
    let written = 0
    call.marks = []
    const steps = []
    for (const [at, part] of blocks(body)) {
      text += at + plain(part)
      steps.push([hash(text), text.length])
      if (part.cache_control) {
        call.marks.push(at)
        // 현재 표시를 포함해 스무 칸 안에 적어 둔 곳이 있으면 거기까지 읽는다.
        read = steps.slice(-20).reduce((most, [key, size]) => (cached.has(key) ? size : most), read)
        written = text.length
      }
    }
    for (const [i, [, part]] of blocks(body).entries()) {
      if (part.cache_control) {
        cached.add(steps[i][0])
      }
    }
    Object.assign(call, { status: 200, read, written: written - read, total: text.length })
    const reply = script.shift() ?? { text: '마쳤습니다.' }
    const content = [
      { type: 'thinking', thinking: '', signature: binding(body, body.messages.length) },
      reply.tool
        ? { type: 'tool_use', id: `toolu_${calls.length}`, name: reply.tool, input: reply.input }
        : { type: 'text', text: reply.text }
    ]
    const events = [
      {
        type: 'message_start',
        message: {
          id: `msg_${calls.length}`,
          type: 'message',
          role: 'assistant',
          model: body.model,
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 }
        }
      },
      ...content.flatMap((part, index) => [
        {
          type: 'content_block_start',
          index,
          content_block:
            part.type === 'thinking'
              ? { type: 'thinking', thinking: '', signature: '' }
              : part.type === 'text'
                ? { type: 'text', text: '' }
                : { ...part, input: {} }
        },
        {
          type: 'content_block_delta',
          index,
          delta:
            part.type === 'thinking'
              ? { type: 'signature_delta', signature: part.signature }
              : part.type === 'text'
                ? { type: 'text_delta', text: part.text }
                : { type: 'input_json_delta', partial_json: JSON.stringify(part.input) }
        },
        { type: 'content_block_stop', index }
      ]),
      {
        type: 'message_delta',
        delta: { stop_reason: reply.tool ? 'tool_use' : 'end_turn', stop_sequence: null },
        usage: { output_tokens: 5 }
      },
      { type: 'message_stop' }
    ]
    return new Response(
      events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''),
      { headers: { 'content-type': 'text/event-stream' } }
    )
  }
  return { calls, forward, blocks, plain, plan: (steps) => (script = steps) }
}

const gateway = fakeGateway()
const room = join(base, '작업실')
const home = join(base, 'home')
for (const dir of [room, home, join(base, 'profile'), join(base, 'temp')]) {
  mkdirSync(dir, { recursive: true })
}
process.env.JBAI_WORKROOM = room
const bots = new Map([
  ['leader', { id: 'leader', name: '비서', agent: 'opencode', folder: 'leader' }],
  ['a', { id: 'a', name: '모임', agent: 'opencode', folder: 'a' }]
])
mkdirSync(join(base, 'profile', 'bots', 'leader'), { recursive: true })
const model = 'claude-sonnet-5-6'
const bridge = await startBridge({
  repo,
  teacher: true,
  profile: join(base, 'profile'),
  home,
  places: { homes: [], known: [], reserved: [] },
  models: [{ id: model, label: '모의' }],
  botService: {
    async create(name) {
      const id = bots.has('new') ? 'other' : 'new'
      const bot = { id, name, agent: 'opencode', folder: id }
      bots.set(bot.id, bot)
      return bot
    },
    async remove(id) {
      bots.delete(id)
    }
  },
  sessionBot: (session) => session,
  lookup: (id) => bots.get(id),
  requireKey() {},
  filesChanged() {},
  inspectLesson: async () => 'ok',
  forward: async (bytes) => gateway.forward(bytes)
})
for (let i = 0; i < 3; i++) {
  await bridge.desk.handle({ action: 'workroom' })
}
bridge.rooms.catalog.setAssistant(bots.get('leader'))
const { candidate } = await bridge.desk.handle({ action: 'createFolder', name: '모임' })
await bridge.desk.handle({ action: 'attach', root: candidate.root, botId: 'a' })
writeFileSync(join(candidate.root, '초안.txt'), '예시 글')
const { makeHwpx } = await import(
  pathToFileURL(join(repo, 'src', 'main', 'jeonbuk', 'hwpx.mjs')).href
)
const { 물: draft } = JSON.parse(
  readFileSync(new URL('./hwpx-polish-drafts.json', import.meta.url), 'utf8')
)
writeFileSync(join(candidate.root, '초안.hwpx'), makeHwpx(draft.original))

// Only the delivery hop is simulated. Both engines still run school_mail through the bridge.
writeFileSync(
  join(base, 'index.js'),
  `const fs = require('node:fs')
const args = process.argv.slice(2)
const id = 'msg_' + require('node:crypto').randomBytes(6).toString('hex')
const message = fs.readFileSync(0, 'utf8')
fs.writeFileSync(require('node:path').join(__dirname, id), JSON.stringify({args, message}))
console.log(JSON.stringify({ok:true, messageId:id}))`
)
const running = []
async function openEngine(bot, cwd) {
  const ticket = bridge.tickets.issue(bot, cwd)
  const { signal } = new AbortController()
  const permission = { signal, refused: false, refuse() {}, reviewed() {}, fileSaved() {} }
  bridge.tickets.started(ticket, {
    onExit() {},
    schoolCommands: {
      ...permission,
      fileGone() {},
      finishRefusal: () => false,
      ask: async () => true
    }
  })
  const child = spawn(engine, ['serve', '--hostname', '127.0.0.1', '--port', '0'], {
    cwd,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ORCA_BACKGROUND_LAUNCH: '1',
      SystemRoot: process.env.SystemRoot,
      PATH: process.env.PATH,
      USERPROFILE: home,
      HOME: home,
      APPDATA: join(home, 'appdata'),
      LOCALAPPDATA: join(home, 'localappdata'),
      TEMP: join(base, 'temp'),
      TMP: join(base, 'temp'),
      ...bridge.environment,
      JBAI_CLI: base,
      JBAI_NODE: process.execPath,
      JBAI_PROFILE: join(base, 'profile'),
      ORCA_USER_DATA_PATH: join(base, 'profile'),
      ORCA_AGENT_SESSION_ID: bot,
      XDG_DATA_HOME: join(home, bot, 'data'),
      JBAI_TICKET: ticket
    }
  })
  running.push(child)
  let log = ''
  const address = await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error(`엔진이 켜지지 않음: ${log}`)), 40_000)
    const look = (bytes) => {
      log += bytes
      const found = /http:\/\/127\.0\.0\.1:\d+/.exec(log)
      if (found) {
        clearTimeout(timer)
        done(found[0])
      }
    }
    child.stdout.on('data', look)
    child.stderr.on('data', look)
  })
  const post = async (path, body) => {
    const response = await fetch(address + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    })
    assert.ok(response.ok, `${path}: ${response.status} ${log}`)
    return response.json()
  }
  const { id } = await post('/session', {})
  /** 한 번 말하고, 그 말에서 전북AI로 나간 요청들을 돌려준다. */
  return async (text, steps) => {
    const from = gateway.calls.length
    gateway.plan(steps)
    const answer = await post(`/session/${id}/message`, {
      model: { providerID: 'jbai', modelID: model },
      parts: [{ type: 'text', text }]
    })
    const failed = answer.info?.error
    assert.ok(!failed, JSON.stringify(failed))
    return gateway.calls.slice(from)
  }
}

/** 앞 요청의 앞머리가 다음 요청에도 글자 하나까지 그대로 있는지 보고, 처음 갈리는 곳을 돌려준다. */
function firstDifference(before, after) {
  const [a, b] = [before, after].map((body) => gateway.blocks(body))
  for (const [i, [at, part]] of a.entries()) {
    const [x, y] = [at + gateway.plain(part), b[i] ? b[i][0] + gateway.plain(b[i][1]) : '']
    if (x !== y) {
      let n = 0
      while (x[n] === y[n]) {
        n++
      }
      const near = (text) => text.slice(Math.max(0, n - 40), n + 50)
      return { block: i, at, letter: n, before: near(x), after: near(y) }
    }
  }
}
let wrong = 0
/** changed째 말은 앞머리가 정말로 바뀐 말이다. 그때는 400이 처음 한 번만 나야 한다. */
function report(name, turns, changed = -1) {
  console.log(`\n[${name}]`)
  let last
  for (const [index, calls] of turns.entries()) {
    const refused = calls.filter((call) => call.status === 400).length
    const answered = calls.find((call) => call.status === 200)
    const difference = last && firstDifference(last, calls[0].body)
    console.log(
      `${index + 1}째 말: 요청 ${calls.length}, 400 ${refused}, 첫 답의 캐시 읽기 ${answered.read}자/${answered.total}자, 표시 ${answered.marks.join(' ')}`
    )
    if (difference) {
      console.log(`  처음 갈린 곳 ${JSON.stringify(difference)}`)
    }
    const fine =
      index === changed
        ? refused === 1 && calls[0].status === 400
        : !refused && !difference && (!index || answered.read > answered.total / 2)
    if (!fine) {
      wrong++
    }
    last = calls.at(-1).body
  }
}

async function checkMail(ask, say) {
  const { delegations } = bridge.rooms
  for (const [action, name, text, collision] of [
    ['question', '낭독.txt', '숨을 고릅니다.', false],
    ['handoff', '합창.txt', '박자를 맞춥니다.', false],
    ['handoff', '낭독.txt', '다른 글', true]
  ]) {
    const message = `${name}에 ‘${text}’라고 적어 주세요.`
    const previous = new Set(delegations.items().map((item) => item.id))
    const answer = ask('담당에게 부탁해 줘.', [
      { tool: 'school_mail', input: { action, recipient: '모임', message } }
    ])
    const timeout = AbortSignal.timeout(30000)
    const find = () => delegations.items().find((item) => !previous.has(item.id))
    const early = answer.then(() => true)
    while (!find()) {
      if (await Promise.race([delay(30, false, { signal: timeout }), early])) {
        assert.fail('답장이 오기 전에 비서가 끝났습니다.')
      }
    }
    const { id } = find()
    const sent = JSON.parse(readFileSync(join(base, id), 'utf8'))
    assert.equal(sent.args[sent.args.indexOf('--type') + 1], 'handoff')
    assert.equal(sent.args[sent.args.indexOf('--to') + 1], 'bot:a')
    assert.equal(sent.message, message)
    const calls = await say(`비서의 부탁 ${id}\n${sent.message}`, [
      { tool: 'school_create', input: { name, text } },
      {
        tool: 'school_mail',
        input: { action: 'reply', recipient: id, message: collision ? '실패: 이름 중복' : name }
      }
    ])
    const leader = (await answer).findLast(
      ({ body }) => !body.tools.some((tool) => tool.name === 'school_create')
    )
    const result = leader.body.messages.at(-1).content.at(-1).content
    const receipt = JSON.parse(typeof result === 'string' ? result : result[0].text)
    assert.equal(receipt.state, collision ? 'failed' : 'done')
    assert.deepEqual(receipt.files, collision ? [] : [name])
    if (collision) {
      assert.match(JSON.stringify(calls[1].body.messages.at(-1)), /같은 이름/)
    }
    assert.equal(
      readFileSync(join(candidate.root, name), 'utf8'),
      collision ? '숨을 고릅니다.' : text
    )
  }
  console.log('비서의 두 전달 방식, 파일 생성과 답장, 동명 원본 보존 통과')
}

async function checkSorting(ask, say) {
  const { catalog, delegations } = bridge.rooms
  const source = '참가 메모.txt'
  const form = '모임 보고서.txt'
  const fact = '참가자 18명'
  const message = `${form}에 ${source}에서 확인한 ${fact}을 넣어 주세요.`
  writeFileSync(join(catalog.data.intake, source), fact)
  writeFileSync(join(catalog.data.intake, form), '참가 인원 (   )')
  const choices = [
    { name: source, group: '접수', reason: '참가 접수 인원' },
    { name: form, recipient: '모임', reason: '담당 모임의 보고서' }
  ]
  const previous = new Set(delegations.items().map((item) => item.id))
  const answer = ask('정리한 다음 보고서도 채워 줘', [
    { tool: 'school_sort', input: {} },
    { tool: 'school_move', input: { choices } },
    { tool: 'school_mail', input: { action: 'handoff', recipient: '모임', message } }
  ])
  const timeout = AbortSignal.timeout(30000)
  const find = () => delegations.items().find((item) => !previous.has(item.id))
  const early = answer.then(() => true)
  while (!find()) {
    if (await Promise.race([delay(30, false, { signal: timeout }), early])) {
      assert.fail('정리 뒤 쪽지가 오지 않았습니다.')
    }
  }
  const { id } = find()
  const sent = JSON.parse(readFileSync(join(base, id), 'utf8'))
  assert.equal(sent.message, message)
  assert.equal(readFileSync(join(room, '접수', source), 'utf8'), fact)
  assert.ok(!existsSync(join(candidate.root, source)))
  assert.ok(existsSync(join(candidate.root, form)))
  await say(`만능봇의 부탁 ${id}\n${sent.message}`, [
    { tool: 'school_read', input: { name: form } },
    { tool: 'school_replace', input: { name: form, text: fact } },
    {
      tool: 'school_mail',
      input: { action: 'reply', recipient: id, message: `${form} · 근거 ${source}` }
    }
  ])
  // The shared gateway can receive a folder bot's final request after its reply reaches the owner.
  const calls = (await answer).filter(({ body }) =>
    body.tools.some((tool) => tool.name === 'school_folder')
  )
  assert.ok(calls.some(({ body }) => JSON.stringify(body.messages.at(-1)).includes(fact)))
  assert.ok(JSON.stringify(calls.at(-1).body.messages.at(-1)).includes(`근거 ${source}`))
  assert.equal(readFileSync(join(candidate.root, form), 'utf8'), fact)
  console.log(
    '같은 부탁 안에서 새 업무 생성·정리, 다른 폴더로 간 사실과 출처 전달, 담당 봇의 글 채우기와 답장 통과'
  )
  return calls
}

try {
  const [say, ask] = await Promise.all([
    openEngine('a', candidate.root),
    openEngine('leader', bridge.rooms.catalog.data.intake)
  ])
  const write = (name) => ({ tool: 'school_create', input: { name, text: '예시 글' } })
  const list = { tool: 'school_list', input: {} }
  const turns = [
    await say('초안을 다듬어 새 파일로 저장해 줘', [
      list,
      write('다듬은 글.txt'),
      { text: '저장.' }
    ]),
    await say('두 쪽으로 줄여 줘', [list, write('줄인 글.txt'), { text: '줄임.' }]),
    await say('고마워', [{ text: '네.' }])
  ]
  const { catalog, delegations } = bridge.rooms
  const id = 'msg_0123456789ab'
  const { signal } = new AbortController()
  const [owner, target] = [catalog.byBot('leader'), catalog.byBot('a')]
  void delegations.waitForReply(id, owner, target, {}, signal)
  turns.push(await say(`비서가 보낸 부탁 ${id}: 안내 글을 써 주세요`, [list, write('안내.txt')]))
  const told = turns[3].filter(({ body }) =>
    JSON.stringify(body).includes(`이번 만능봇 부탁 ${id}`)
  )
  assert.equal(told.length, turns[3].length, '비서 부탁의 답장 안내가 빠졌습니다.')
  turns.push(await say('안내 글을 다시 보여 줘', [list, { text: '여기 있습니다.' }]))
  report('폴더봇', turns)
  await bridge.desk.handle({ action: 'introduction', id: target.id, value: '과학 자료' })
  const later = [
    turns.at(-1),
    await say('이제 새 글을 써 줘', [list, write('새 글.txt'), { text: '썼습니다.' }]),
    await say('고마워', [list, { text: '네.' }])
  ]
  const polish = (blocks) => ({
    tool: 'school_hwpx',
    input: { name: '다듬은 글.hwpx', original: '초안.hwpx', scope: 'full', blocks }
  })
  later.push(
    await say('이 보고서를 심사위원이 한눈에 알아보게 다듬어 줘. 숫자랑 사실은 바꾸지 마.', [
      list,
      { tool: 'school_read', input: { name: '초안.hwpx' } },
      polish(draft.polished.filter((block) => !block.headers?.includes('학생 수'))),
      polish(draft.polished),
      { text: '다듬었습니다.' }
    ])
  )
  report('소개를 바꾼 뒤와 다듬기', later, 1)
  const results = later
    .at(-1)
    .at(-1)
    .body.messages.flatMap(({ content }) => (Array.isArray(content) ? content : []))
    .filter((part) => part.type === 'tool_result')
    .slice(-2)
    .map((part) => JSON.stringify(part.content))
  console.log(results.join('\n'))
  assert.match(results[0], /\[표\] ‘살펴본 내용, 언제, 학생 수’/)
  assert.match(results[1], /좌우 끝 맞음/)
  assert.match(results[1], /사진을 이 폴더에/)
  assert.ok(existsSync(join(candidate.root, '다듬은 글.hwpx')))
  const leader = [await ask('안녕', [{ tool: 'school_team', input: {} }, { text: '네.' }])]
  await bridge.desk.handle({ action: 'createFolder', name: '새 모임' })
  leader.push(await ask('무슨 봇이 있어?', [{ text: '모임 봇이 있습니다.' }]))
  report('비서', leader)
  await checkMail(ask, say)
  const made = await ask('새 일을 맡길 폴더를 만들어 줘', [
    { tool: 'school_folder', input: { name: '독서', introduction: '책 읽기 모임' } }
  ])
  assert.ok(bridge.rooms.catalog.byBot('new'))
  assert.deepEqual(made.at(-1).body.system, made[0].body.system)
  const after = await ask('누구에게 맡길 수 있어?', [{ text: '독서' }])
  const again = await ask('다시 확인해 줘', [{ text: '독서' }])
  const updates = (call) =>
    gateway
      .blocks(call.body)
      .filter(([at, part]) => at.endsWith(':user') && part.text?.includes('최신 목록을 따르세요'))
      .map(([at, part]) => [at, gateway.plain(part)])
  assert.deepEqual(after[0].body.system, made[0].body.system)
  assert.match(JSON.stringify(after[0].body.messages.at(-1)), /책 읽기 모임/)
  assert.equal(updates(after[0]).length, 1)
  assert.deepEqual(updates(again[0]), updates(after[0]))
  report('만능봇 지도 갱신', [made, after, again])
  const sorted = await checkSorting(ask, say)
  const follow = await ask('정리하고 나서 어떤 봇이 생겼어?', [list, { text: '접수' }])
  const unchanged = await ask('다시 확인해 줘', [{ text: '접수' }])
  assert.equal(updates(follow[0]).length, 2)
  assert.deepEqual(updates(follow[0])[0], updates(after[0])[0])
  assert.match(JSON.stringify(updates(follow[0])[1]), /접수/)
  assert.deepEqual(updates(unchanged[0]), updates(follow[0]))
  report('정리 뒤 새 지도와 같은 말 반복', [sorted, follow, unchanged])
  writeFileSync(
    join(base, '요청.json'),
    JSON.stringify(
      [...turns, ...later.slice(1), ...leader].flat().map((call) => call.body),
      undefined,
      1
    )
  )
  console.log(`\n본문 ${join(base, '요청.json')}`)
} finally {
  running.forEach((child) => child.kill())
  bridge.close()
}
console.log(wrong ? `\n앞머리가 달라진 말 ${wrong}개` : '\n모두 통과')
process.exit(wrong ? 1 : 0)
