import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { makeHwpx } from '../../../src/main/jeonbuk/hwpx.mjs'
import { editHwpx, findHwpx } from '../../../src/main/jeonbuk/hwpx-edit.mjs'
import { Classroom } from '../../../src/main/jeonbuk/plugin.mjs'

let next
let calls = 0
export function fakeModel() {
  assert.ok(next, '계획에 없는 모델 호출입니다.')
  calls++
  return Response.json({ content: [next] })
}

export async function checkEditTurns(bridge, root) {
  const ticket = bridge.tickets.issue('편집 연습', root)
  let stopped
  const commands = {
    fileSaved() {},
    refuse(text) {
      stopped = text
    },
    finishRefusal(res) {
      if (!stopped) {
        return false
      }
      res.end(JSON.stringify({ content: [{ type: 'text', text: stopped }] }))
      return true
    }
  }
  bridge.tickets.started(ticket, { onExit() {}, schoolCommands: commands })
  const address = bridge.environment.JBAI_BRIDGE
  assert.match(address, /^http:\/\/127\.0\.0\.1:\d+$/)
  process.env.JBAI_BRIDGE = address
  process.env.JBAI_TICKET = ticket
  const { tool } = await Classroom()
  let turn = 0
  const name = '학예회 일정.hwpx'
  const file = join(root, name)
  const before = '2027년 3월 8일(월)'
  const after = '2027년 3월 9일(화)'
  const para = (text) => ({ type: 'paragraph', text })
  const title = (text) => ({ type: 'heading', text })
  const line = `일시 ${before}`
  const current = () => readFileSync(file)
  const read = (text) => findHwpx(current(), text).matches
  const undo = async (result) => bridge.desk.handle({ action: 'undo', id: result.undoId })
  function begin(bytes) {
    stopped = undefined
    turn++
    writeFileSync(file, bytes)
  }
  async function step(action, input) {
    next = { type: 'tool_use', id: 'test', name: action, input }
    const response = await fetch(`${address}/v1/messages`, {
      method: 'POST',
      headers: { 'x-api-key': ticket, 'x-jbai-turn': String(turn) },
      body: JSON.stringify({
        model: 'claude-haiku-5-5',
        messages: [{ role: 'user', content: '학예회 일정을 고쳐 주세요.' }]
      }),
      signal: AbortSignal.timeout(10000)
    })
    assert.equal(response.status, 200)
    const [reply] = (await response.json()).content
    next = undefined
    if (reply.type === 'text') {
      return reply.text
    }
    const result = await tool[reply.name].execute(reply.input, {})
    if (result.startsWith('{')) {
      return JSON.parse(result)
    }
    assert.doesNotMatch(result, /stale|revision|occurrence|token|choose|before/i)
    return result
  }
  const find = async (word) => (await step('school_hwpx_find', { word })).matches
  const edit = (options) => step('school_hwpx_edit', { name, before, after, ...options })
  const tokensFrom = (text) => Array.from(text.matchAll(/번호표 ([\d.]+)/g), (m) => m[1])
  try {
    const single = makeHwpx([title('공연'), para(line)])
    for (const word of ['3월 8일', line, before]) {
      begin(single)
      const [hit] = await find(word)
      const saved = await edit({ tokens: [hit.token] })
      assert.equal(saved.status, 'changed')
      assert.equal(read(after).length, 1)
      await undo(saved)
      assert.deepEqual(current(), single)
    }
    begin(single)
    const [piece] = await find('3월 8일')
    const sentence = await edit({
      tokens: [piece.token],
      before: line,
      after: `행사는 ${after}입니다.`
    })
    assert.equal(read(after)[0].context, `행사는 ${after}입니다.`)
    await undo(sentence)
    begin(single)
    const [stamp] = await find('8일')
    const only = await edit({ revision: stamp.revision })
    assert.equal(only.status, 'changed')
    await undo(only)
    begin(single)
    const [label] = await find('일시')
    const singleRetry = await edit({ tokens: [label.token] })
    assert.equal(tokensFrom(singleRetry).length, 1)
    assert.deepEqual(current(), single)
    const oneLine = makeHwpx([para(`모임은 ${before}입니다.`)])
    begin(oneLine)
    const [marker] = await find('모임')
    const byRevision = await edit({ revision: marker.revision })
    assert.equal(byRevision.status, 'changed')
    assert.equal(read(after)[0].context, `모임은 ${after}입니다.`)
    await undo(byRevision)
    assert.deepEqual(current(), oneLine)
    begin(oneLine)
    const [prior] = await find('모임')
    const revised = makeHwpx([para(`새 모임은 ${before}입니다.`)])
    writeFileSync(file, revised)
    assert.equal(tokensFrom(await edit({ revision: prior.revision })).length, 1)
    assert.deepEqual(current(), revised)
    const unique = findHwpx(single, '공연')
    assert.equal(editHwpx(single, { before, after, revision: unique.revision }).status, 'changed')
    const text = `준비 날짜 ${before} / 공연 날짜 ${before}`
    const pair = makeHwpx([para(text)])
    begin(pair)
    const [anchor] = await find('공연 날짜')
    const direct = await edit({
      tokens: [anchor.token],
      before: `공연 날짜 ${before}`,
      after: `공연 날짜 ${after}`
    })
    assert.equal(direct.changedCount, 1)
    assert.equal(read(after)[0].context, `준비 날짜 ${before} / 공연 날짜 ${after}`)
    await undo(direct)
    assert.deepEqual(current(), pair)
    begin(pair)
    const [specific] = await find(`공연 날짜 ${before}`)
    const choices = await edit({ revision: specific.revision })
    assert.equal(tokensFrom(choices).length, 2)
    assert.deepEqual(current(), pair)
    const first = await edit({ occurrence: 1 })
    assert.equal(read(after)[0].context, `준비 날짜 ${after} / 공연 날짜 ${before}`)
    const edited = current()
    await find('공연 날짜')
    writeFileSync(file, revised)
    assert.equal(tokensFrom(await edit({})).length, 1)
    assert.deepEqual(current(), revised)
    writeFileSync(file, edited)
    await undo(first)
    begin(pair)
    const [disjoint] = await find('공연 날짜')
    assert.equal(tokensFrom(await edit({ tokens: [disjoint.token] })).length, 2)
    const byList = await edit({ occurrences: [2] })
    assert.equal(read(after)[0].context, `준비 날짜 ${before} / 공연 날짜 ${after}`)
    await undo(byList)
    begin(pair)
    assert.equal(tokensFrom(await edit({})).length, 2)
    const outside = makeHwpx([para(`변경한 ${text}`)])
    writeFileSync(file, outside)
    assert.equal(tokensFrom(await edit({ occurrence: 1 })).length, 2)
    assert.deepEqual(current(), outside)
    begin(pair)
    const [cue] = await find('공연 날짜')
    const dates = await find(before)
    assert.equal(cue.revision, dates[0].revision)
    assert.notEqual(dates[0].token, dates[1].token)
    const retry = await edit({ tokens: [cue.token] })
    assert.deepEqual(
      tokensFrom(retry),
      dates.map((m) => m.token)
    )
    assert.deepEqual(current(), pair)
    const second = await edit({ tokens: [tokensFrom(retry)[1]] })
    assert.equal(read(after)[0].context, `준비 날짜 ${before} / 공연 날짜 ${after}`)
    await undo(second)
    begin(pair)
    const [whole] = await find(text)
    assert.equal(tokensFrom(await edit({ tokens: [whole.token] })).length, 2)
    assert.deepEqual(current(), pair)
    const [long] = await find(`공연 날짜 ${before}`)
    const longer = await edit({ tokens: [long.token] })
    assert.equal(read(after)[0].context, `준비 날짜 ${before} / 공연 날짜 ${after}`)
    await undo(longer)
    begin(pair)
    const original = await find('8일')
    const early = await edit({ tokens: [original[0].token], after: '3월 9일' })
    const late = await edit({ tokens: [original[1].token] })
    assert.equal(late.status, 'changed')
    assert.equal(read(after)[0].context, `준비 날짜 3월 9일 / 공연 날짜 ${after}`)
    await undo(late)
    await undo(early)
    assert.deepEqual(current(), pair)

    const three = makeHwpx([title('공연'), para(line), para(line), title('준비'), para(line)])
    begin(three)
    const hits = await find('8일(월)')
    assert.equal(new Set(hits.map((m) => m.token)).size, 3)
    const shortened = await edit({ tokens: [hits[0].token], after: '3월 9일' })
    assert.equal(shortened.status, 'changed')
    const otherPlace = await edit({ tokens: [hits[1].token] })
    assert.equal(otherPlace.status, 'changed')
    assert.deepEqual(
      read(before).map((m) => m.heading),
      ['준비']
    )
    assert.deepEqual(
      read(after).map((m) => m.heading),
      ['공연']
    )
    await undo(otherPlace)
    await undo(shortened)
    assert.deepEqual(current(), three)
    begin(three)
    await find(before)
    const firstNumber = await edit({ occurrence: 1 })
    assert.equal(firstNumber.status, 'changed')
    const held = current()
    const moved = await edit({ occurrence: 2 })
    assert.equal(tokensFrom(moved).length, 2)
    assert.deepEqual(current(), held)
    const chosen = await edit({ tokens: [tokensFrom(moved)[0]] })
    assert.equal(chosen.status, 'changed')
    assert.equal(read(before)[0].heading, '준비')
    await undo(chosen)
    await undo(firstNumber)
    const sameLines = makeHwpx([para(line), para(line), para(line)])
    begin(sameLines)
    const oldNumbers = await find(before)
    const removed = await edit({ tokens: [oldNumbers[0].token], before: line, after: '' })
    assert.equal(removed.status, 'changed')
    const remaining = await find(before)
    assert.equal(remaining[1].occurrence, oldNumbers[1].occurrence)
    const mixed = await edit({
      occurrence: oldNumbers[1].occurrence,
      revision: remaining[1].revision
    })
    assert.deepEqual(
      tokensFrom(mixed),
      remaining.map((hit) => hit.token)
    )
    const afterChange = await edit({ occurrence: 1 })
    assert.equal(tokensFrom(afterChange).length, 2)
    assert.equal(read(after).length, 0)
    await undo(removed)
    assert.deepEqual(current(), sameLines)

    const table = makeHwpx([
      title('일정표'),
      {
        type: 'table',
        headers: ['활동', '날짜'],
        rows: [
          ['준비', line],
          ['공연', line]
        ]
      }
    ])
    begin(table)
    const cells = await find('8일(월)')
    const [row] = await find('공연')
    const list = await edit({ tokens: [cells[0].token, row.token] })
    assert.match(list, /제목 일정표.*행 공연.*열 날짜.*일시/)
    assert.deepEqual(current(), table)
    const savedRow = await edit({ tokens: [cells[1].token] })
    assert.equal(savedRow.status, 'changed')
    assert.equal(read(after)[0].rowLabel, '공연')
    assert.equal(read(before)[0].rowLabel, '준비')
    await undo(savedRow)
    begin(table)
    const [sameCell] = await find('일시')
    assert.equal(tokensFrom(await edit({ tokens: [sameCell.token] })).length, 2)
    assert.deepEqual(current(), table)
    begin(three)
    const old = await find(before)
    const other = makeHwpx([
      title('공연'),
      para(line),
      para(`변경한 ${line}`),
      title('준비'),
      para(line)
    ])
    writeFileSync(file, other)
    const fresh = await edit({ tokens: old.slice(0, 2).map((m) => m.token) })
    assert.match(fresh, /달라/)
    assert.deepEqual(current(), other)
    const together = await edit({ tokens: tokensFrom(fresh).slice(0, 2) })
    assert.equal(together.changedCount, 2)
    await undo(together)
    assert.deepEqual(current(), other)

    begin(pair)
    const [wrong] = await find('공연 날짜')
    for (let i = 0; i < 2; i++) {
      assert.equal(tokensFrom(await edit({ tokens: [wrong.token] })).length, 2)
    }
    assert.match(await edit({ tokens: [dates[1].token] }), /더 고치지 말고 선생님께/)
    const previous = calls
    assert.match(await edit({ tokens: [dates[1].token] }), /고칠 글/)
    assert.equal(calls, previous)
    assert.deepEqual(current(), pair)
    begin(pair)
    for (let i = 0; i < 2; i++) {
      assert.match(await edit({ before: '없는 글' }), /찾지 못했습니다/)
    }
    const missing = await edit({})
    assert.match(missing, /고칠 글을 찾지 못해/)
    assert.doesNotMatch(missing, /에서 문서에서/)
    assert.deepEqual(current(), pair)
    begin(pair)
    const newTurn = await edit({ tokens: [dates[1].token] })
    assert.equal(newTurn.status, 'changed')
    await undo(newTurn)
    console.log('가짜 모델로 글자 범위, 번호표, 옛 번호, 표와 문단, 재시도 제한과 새 부탁 확인')
  } finally {
    bridge.tickets.revoke(ticket)
    delete process.env.JBAI_BRIDGE
    delete process.env.JBAI_TICKET
  }
}
