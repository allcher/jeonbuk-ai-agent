// Judges PowerShell lines by how they come to a file's address. No command is launched.
// An address that is written out is looked at. One that is calculated is always asked about.
// node command-places-check.mjs <parent folder for the test>
import { strict as assert } from 'node:assert'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { reviewOperation } from '../../../src/main/jeonbuk/command-review.mjs'
import { commandScope } from '../../../src/main/jeonbuk/command-scope.mjs'

assert.ok(process.argv[2], '시험용 상위 폴더를 지정해 주세요.')
const base = mkdtempSync(join(resolve(process.argv[2]), 'command-places-'))
const workspace = join(base, '작업실', '3반')
const profile = join(base, 'profile')
mkdirSync(join(workspace, '사진'), { recursive: true })
mkdirSync(join(profile, 'bots', '산'), { recursive: true })
const files = {
  '안.txt': '안',
  '게임.html': '<p>안녕</p>',
  '명단 표.csv': '이름,점수\n가,90\n',
  '합계.py': "rows = open('명단 표.csv', encoding='utf-8').read()\nprint(len(rows))\n",
  '계산.js': "const fs = require('fs')\nconsole.log(fs.readFileSync('안.txt', 'utf8').length)\n"
}
for (const [name, text] of Object.entries(files)) {
  writeFileSync(join(workspace, name), text)
}
// '# ' starts a heading. '#! ' marks a line that only the limited runtime lets through.
function linesOf(name) {
  const text = readFileSync(new URL(`./command-places/${name}.txt`, import.meta.url), 'utf8')
  let limited = false
  return text.split(/\r?\n/).flatMap((line) => {
    if (line.startsWith('#')) {
      limited = line.startsWith('#!')
      return []
    }
    return line ? [{ command: line, limited }] : []
  })
}
const wanted = { everyday: 'allow', asks: 'ask' }
const failures = []
const counts = {}
let total = 0
for (const [name, decision] of Object.entries(wanted)) {
  const lines = linesOf(name)
  counts[name] = lines.length
  for (const teacher of [true, false]) {
    const scope = commandScope({
      profile,
      home: join(profile, 'home'),
      program: join(base, 'program'),
      teacher,
      workroom: join(base, '작업실'),
      registered: join(base, '작업실'),
      folder: '산',
      workspace
    })
    for (const restricted of [true, false]) {
      for (const { command, limited } of lines) {
        if (limited && !restricted) {
          continue
        }
        const review = await reviewOperation({ tool: 'bash', args: { command } }, scope, restricted)
        total++
        // Reading the program's own places is refused outright, which is stronger than asking.
        if (decision === 'allow' ? review.decision !== 'allow' : review.decision === 'allow') {
          const mode = `${teacher ? '교사용' : '그대로'} ${restricted ? '제한' : '보통'}`
          failures.push(`${mode} | ${command} | 바람 ${decision} | ${review.title ?? ''}`)
        }
      }
    }
  }
}
console.log(JSON.stringify({ ...counts, total, failed: failures.length }))
failures.forEach((line) => console.log(line))
assert.equal(failures.length, 0)
