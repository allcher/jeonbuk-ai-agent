import { strict as assert } from 'node:assert'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { documentText } from '../../../src/main/jeonbuk/documents.mjs'
import { makeHwpx } from '../../../src/main/jeonbuk/hwpx.mjs'
import { readOriginal } from '../../../src/main/jeonbuk/hwpx-polish.mjs'
import { rewrites } from '../../../src/main/jeonbuk/hwpx-rewrite.mjs'

const { previous, revised, subjects } = JSON.parse(
  readFileSync(new URL('./hwpx-polish-rewrites.json', import.meta.url), 'utf8')
)

export function groupNotes(request) {
  // 첫 줄과 쪽 나눔을 따로 보려고, 겹친 말과 표 밑 한 줄은 미리 고친다.
  for (const key of ['first', 'second', 'thirdFixed']) {
    const note = request[key].find((b) => b.text?.includes('입자 모형은'))
    request[key] = request[key]
      .filter((b) => b !== note)
      .map((b) => {
        if (!b.text) {
          return b
        }
        const text = b.text.replace('그다음에는 짝과', '짝과')
        return { ...b, text: text.includes('기구와 연결') ? `${text} ${note.text}` : text }
      })
  }
}

export async function checkRewrites({ check, open, pages, images, base, change, says }) {
  await check('다듬기 때만 읽기 안내를 한 번 주고, 남은 여섯 곳을 한꺼번에 짚음', async () => {
    const normal = open('보기', { said: '몇 쪽인지 알려 줘.' })
    assert.equal((await normal.read(1))['고쳐 쓸 문장'], undefined)
    const it = open('다듬기')
    const read = await it.read()
    const hints = read['고쳐 쓸 문장']
    assert.match(hints, /길어서 나누기/)
    assert.equal((await it.read(1))['고쳐 쓸 문장'], undefined)
    console.log(
      '읽기 안내',
      hints.length,
      '자, JSON 포함',
      JSON.stringify(read).length - JSON.stringify({ ...read, '고쳐 쓸 문장': undefined }).length,
      '자'
    )
    const refused = await it.refusal({ blocks: previous })
    assert.match(refused, /고칠 곳 6군데/)
    for (const why of ['앞말 의존', '표 밑 한 줄', '행동한 이와 시킨 이', '겹침', '까닭과 판단']) {
      assert.ok(hints.includes(why) && refused.includes(why), why)
    }
    assert.match(refused, /냉각하지도[^]*살피’ 겹침[^]*이렇게’ 앞말 의존/)
    await it.save({ blocks: previous })
    assert.equal(pages(it.bytes()).count, 2)
    assert.equal(it.text(), documentText('뒤.hwpx', makeHwpx(previous)))
  })
  await check('고쳐 쓴 글은 첫 시도에 두 쪽으로 저장되고 숫자, 예시와 강조가 남음', async () => {
    const it = open('고친 글')
    const before = it.bytes('초안.hwpx')
    await it.save({ blocks: revised })
    assert.deepEqual(it.bytes('초안.hwpx'), before)
    const { count, tables, alone, apart, edges } = pages(it.bytes(), '고친 글')
    assert.deepEqual([count, alone, apart], [2, [], []])
    assert.ok(edges.from > -0.3 && edges.to < 0.3)
    assert.equal(tables.length, 5)
    assert.ok(tables.every((t) => t.pages.length === 1 && t.heading === t.pages[0]))
    assert.match(it.text(), /9명\(예시\) → 17명\(예시\) 8명\(예시\) 늘어남/)
    assert.doesNotMatch(it.text(), /\d명(?!\(예시\))/)
    const second = readFileSync(join(images, '고친 글-2쪽.svg'), 'utf8')
    assert.equal(second.match(/<rect[^>]*fill="#e6edf8"/g)?.length, 3)
  })
  await check(
    '간격을 줄여도 짧은 마지막 쪽은 한 번만 알리고, 둘째 시도에도 바뀐 사실은 막음',
    async () => {
      const it = open('쪽 나눔')
      const blocks = previous.toSpliced(-3, 0, { type: 'pageBreak' })
      const first = await it.refusal({ blocks })
      assert.match(first, /표 밑 한 줄[^]*마지막 쪽/)
      const wrong = change(blocks, says('입자 모형은'), (b) => ({
        ...b,
        text: b.text.replace('넣지 않았다', '넣었다')
      }))
      const second = await it.refusal({ blocks: wrong })
      assert.match(second, /하지 않은 것/)
      assert.doesNotMatch(second, /표 밑 한 줄|마지막 쪽|앞말 의존/)
      await it.save({ blocks })
    }
  )
  await check('앞 문장에 부정이 있어도 한계를 뒤집으면 막음', async () => {
    const wrong = change(revised, says('판단하기 어려웠다'), (b) => ({
      ...b,
      text: b.text.replace('판단하기 어려웠다', '판단할 수 있었다')
    }))
    assert.match(await open('한계').refusal({ blocks: wrong }), /따로 떼어 판단/)
  })

  const review = ['| 과목 | 초안에서 짚은 문장 | 까닭 |', '| --- | --- | --- |']
  for (const [key, { title, lead, topic, lines }] of Object.entries(subjects)) {
    await check(`${key}의 지어낸 초안과 고친 글`, async () => {
      const row = (text, type = 'paragraph') => ({ type, text })
      const original = [row(title, 'title'), row(topic, 'heading')]
      const fixed = [original[0], row(lead, 'lead'), original[1]]
      const wanted = []
      const good = []
      for (const item of lines) {
        if (!Array.isArray(item)) {
          const block =
            typeof item === 'string' ? row(item.slice(1), 'heading') : { type: 'table', ...item }
          original.push(block)
          fixed.push(block)
          continue
        }
        const [before, after] = item
        original.push(row(before))
        if (after) {
          wanted.push(before)
        } else {
          good.push(...before.split(/(?<=다\.) /u))
        }
        if (after === '앞으로') {
          fixed.at(-2).text += ` ${before}`
        } else {
          fixed.push(row(after ?? before))
        }
      }
      const it = open(key, { original })
      const notes = rewrites(readOriginal(it.text('초안.hwpx')))
      const hints = (await it.read(1))['고쳐 쓸 문장']
      const copied = original.toSpliced(1, 0, row(lead, 'lead'))
      const refusal = await it.refusal({ blocks: copied })
      for (const { text, why, hint } of notes) {
        review.push(`| ${key} | ${text} | ${why.join(', ')} |`)
        assert.ok(hints.includes(hint) && refusal.includes(hint), text)
      }
      const wrong = notes.filter(({ text }) => good.includes(text))
      console.log(key, '잘못 짚음', wrong.length, '/', good.length)
      assert.deepEqual(
        notes.map(({ text }) => text),
        wanted
      )
      await it.save({ blocks: copied })
      const fresh = open(key, { original })
      await fresh.save({ blocks: fixed })
      assert.match(fresh.text(), /명\(예시\)/)
      const [note] = lines.find((line) => line[1] === '앞으로')
      const { headers } = lines.find((line) => line.headers)
      const written = fresh.text()
      assert.ok(
        written.includes(note) && written.indexOf(note) < written.indexOf(`| ${headers[0]}`)
      )
      pages(fresh.bytes(), key)
    })
  }
  writeFileSync(join(base, '문장 검토.md'), `${review.join('\n')}\n`)
}
