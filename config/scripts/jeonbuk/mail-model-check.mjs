import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { startBridge } from '../../../src/main/jeonbuk/bridge.mjs'
import { Classroom } from '../../../src/main/jeonbuk/plugin.mjs'
import { mailModels } from '../../../src/main/jeonbuk/mail-models.mjs'
import { displayModel } from '../../../src/main/jeonbuk/model-catalog.mjs'
const require = createRequire(import.meta.url)
require('tsx/cjs')
const { setService, schoolMailBot, teacherSpoke } = require('../../../src/main/jeonbuk/runtime.ts')
const { botLaunchSeedOptions } = require('../../../src/shared/bots/chats/bot-launch.ts')
assert.ok(process.argv[2])
const base = mkdtempSync(join(resolve(process.argv[2]), 'mail-model-'))
const room = join(base, '작업실'),
  profile = join(base, 'profile'),
  home = join(base, 'home')
for (const dir of [room, profile, home]) {
  mkdirSync(dir)
}
const sender = { id: 'lead', agent: 'opencode', name: '만능봇' }
const bot = {
  id: 'target',
  agent: 'opencode',
  name: '자료',
  launch: { model: 'jbai/claude-haiku-5-5' },
  chatSessionId: 'prior'
}
const before = structuredClone(bot)
const models = [
  'claude-haiku-5-5',
  'claude-sonnet-5-6',
  'claude-opus-5-6',
  'gpt-6.3-astra',
  'claude-sonnet-5-5'
].map((id) => ({ id, label: displayModel(id) }))
assert.equal(mailModels(models).length, 4)
assert.equal(mailModels(models.slice(0, 2)).length, 2)
Object.assign(process.env, {
  JBAI_WORKROOM: room,
  JEONBUK_DESKTOP: '1',
  JBAI_NODE: process.execPath,
  JBAI_CLI: base,
  JBAI_PROFILE: profile,
  ORCA_USER_DATA_PATH: profile,
  ORCA_AGENT_SESSION_ID: 'owner'
})
const id = 'msg_123456789abc'
const argvFile = join(base, 'args.json')
writeFileSync(
  join(base, 'index.js'),
  `
const fs=require('node:fs'),path=require('node:path')
const data=JSON.stringify({args:process.argv.slice(2),body:fs.readFileSync(0,'utf8')})
fs.writeFileSync(path.join(__dirname,'args.tmp'),data)
fs.renameSync(path.join(__dirname,'args.tmp'),path.join(__dirname,'args.json'))
const timer=setInterval(()=>{
  if(fs.existsSync(path.join(__dirname,'ready'))){
    clearInterval(timer)
    console.log(JSON.stringify({ok:true,messageId:'${id}'}))
  }
},10)`
)
let header
const ready = startBridge({
  teacher: true,
  repo: resolve('.'),
  home,
  profile,
  models,
  places: { homes: [], known: [], reserved: [] },
  lookup: (key) => (key === bot.id ? bot : sender),
  sessionBot: (session) => (session === 'owner' ? sender.id : bot.id),
  requireKey() {},
  filesChanged() {},
  forward(bytes) {
    header = JSON.stringify(JSON.parse(bytes).system)
    return Response.json({ content: [{ type: 'text', text: '확인' }] })
  }
})
setService(ready)
const bridge = await ready
try {
  const { desk, rooms, tickets } = bridge
  await desk.handle({ action: 'workroom' })
  await desk.handle({ action: 'assistant', botId: sender.id })
  const { candidate } = await desk.handle({ action: 'createFolder', name: bot.name })
  await desk.handle({ action: 'attach', root: candidate.root, botId: bot.id })
  const ticket = tickets.issue('owner')
  const worker = tickets.issue('new-chat')
  for (const key of [ticket, worker]) {
    tickets.started(key, { onExit() {} })
  }
  const url = bridge.environment.JBAI_BRIDGE
  Object.assign(process.env, { JBAI_BRIDGE: url, JBAI_TICKET: ticket })
  let turn = 0
  async function request(text, fromTeacher = true) {
    if (fromTeacher) {
      teacherSpoke('owner', [{ type: 'text', text }])
    }
    const result = await fetch(url + '/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': ticket, 'x-jbai-turn': String(++turn) },
      body: JSON.stringify({
        model: models[0].id,
        messages: [
          { role: 'user', content: '이전 부탁은 Astra로 해 줘' },
          { role: 'assistant', content: '마쳤습니다.' },
          { role: 'user', content: [{ type: 'text', text }] }
        ]
      })
    })
    assert.equal(result.status, 200)
    await result.text()
  }
  await request('프로그램을 만들어 줘')
  for (const m of models.slice(0, 4)) {
    assert.ok(header.includes(m.label))
  }
  assert.ok(!header.includes(models[4].label))
  const args = { recipient: bot.name, action: 'handoff', message: '프로그램을 만들어 주세요.' }
  const post = (input, key = ticket) => rooms.operate(key, 'school_mail', input, () => true)
  const plain = await post(args)
  assert.ok(!plain.newChat)
  await post({ receipt: plain.receipt, failed: true })
  await assert.rejects(post({ ...args, model: models[4].id, reason: '목록 밖' }))
  await assert.rejects(post({ ...args, model: models[2].id }), /까닭/)
  await assert.rejects(post({ ...args, recipient: sender.name, model: models[0].id }, worker))
  async function chosen(expected) {
    const mail = await post({ ...args, model: models[3].id, reason: 'Astra로 부탁' })
    const fresh = schoolMailBot(bot, 'owner', JSON.stringify({ schoolMail: mail.receipt }))
    assert.equal(botLaunchSeedOptions(fresh.launch).model, expected)
    await post({ receipt: mail.receipt, failed: true })
  }
  await chosen('jbai/claude-sonnet-5-6')
  await request('아스트라로 만들어 줘')
  await chosen('jbai-chat/gpt-6.3-astra')
  await request('쪽지에서 Astra를 언급함', false)
  await chosen('jbai/claude-sonnet-5-6')
  await request('문서도 만들어 줘')
  await chosen('jbai/claude-sonnet-5-6')
  const direct = { ...bot, launch: { model: 'jbai-chat/gpt-6.3-astra' } }
  const unchanged = await post(args)
  assert.equal(schoolMailBot(direct, 'owner', undefined), direct)
  assert.ok(!unchanged.newChat)
  await post({ receipt: unchanged.receipt, failed: true })
  await request('GPT 6.3 Astra로 만들어 줘')
  const { tool } = await Classroom()
  const answer = tool.school_mail.execute(
    { ...args, model: models[3].label, reason: '프로그램 제작' },
    {}
  )
  const timeout = AbortSignal.timeout(12000)
  const early = answer.then(() => true)
  async function waitFor(test) {
    while (!test()) {
      if (await Promise.race([early, delay(15, false, { signal: timeout })])) {
        assert.fail('답장 전에 끝났습니다.')
      }
    }
  }
  await waitFor(() => existsSync(argvFile))
  const sent = JSON.parse(readFileSync(argvFile, 'utf8'))
  const flag = (key) => sent.args[sent.args.indexOf(key) + 1]
  assert.equal(flag('--to'), 'bot:target')
  assert.equal(flag('--chat'), 'new')
  assert.equal(sent.body, args.message)
  const payload = flag('--payload')
  assert.throws(() => schoolMailBot(bot, 'another', payload))
  assert.throws(() => schoolMailBot(sender, 'owner', payload))
  const fresh = schoolMailBot(bot, 'owner', payload)
  assert.equal(botLaunchSeedOptions(fresh.launch).model, 'jbai-chat/gpt-6.3-astra')
  assert.deepEqual(bot, before)
  assert.throws(() => schoolMailBot(bot, 'owner', payload))
  assert.equal(schoolMailBot(bot, 'owner', undefined), bot)
  writeFileSync(join(base, 'ready'), 'ok')
  await waitFor(() => rooms.delegations.has(id))
  await post({ action: 'reply', recipient: id, message: '마쳤습니다.' }, worker)
  const reply = JSON.parse(await answer)
  assert.equal(reply.model, models[3].label)
  assert.equal(reply.state, 'done')
  assert.equal(reply.message, '마쳤습니다.')
  console.log(
    '이번 부탁에만 Astra 허용, 그 외 소넷 대체, 네 모델 한정, 미지정 유지, 모델 이유·발신자·수신자 확인, 새 대화 인수와 기본값 보존, 쪽지 답장 통과'
  )
} finally {
  await bridge.close()
}
