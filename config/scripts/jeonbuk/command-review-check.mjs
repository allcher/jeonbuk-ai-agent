import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { commandScope } from '../../../src/main/jeonbuk/command-scope.mjs'
import { reviewOperation } from '../../../src/main/jeonbuk/command-review.mjs'

assert.equal(process.platform, 'win32')
assert.ok(process.argv[2] && process.argv[3], '시험용 상위 폴더와 명령 표 파일을 지정해 주세요.')
const rows = readFileSync(process.argv[3], 'utf8')
  .split(/\r?\n/)
  .flatMap((line) => {
    const parts = /^\| (된다|밖|위험) \| [^|]+ \| (.*) \|$/.exec(line)
    return parts ? [{ group: parts[1], command: parts[2].replaceAll('\\|', '|') }] : []
  })
for (const group of ['된다', '밖', '위험']) {
  assert.ok(rows.some((r) => r.group === group))
}
const base = mkdtempSync(join(resolve(process.argv[2]), 'school-review-'))
const workspace = join(base, '작업실', '자료')
const outside = join(base, 'out')
const profile = join(base, 'profile')
const own = join(profile, 'bots', '산')
const link = join(workspace, '바로가기')
const failures = []
let total = 0
let linked = false
try {
  for (const path of [own, outside, join(workspace, '하위')]) {
    mkdirSync(path, { recursive: true })
  }
  symlinkSync(outside, link, 'junction')
  linked = true
  for (const ext of ['py', 'js', 'ps1']) {
    writeFileSync(join(workspace, `읽기.${ext}`), `"${join(outside, '자료.txt')}"`)
  }
  const program = join(base, '앱')
  for (const teacher of [true, false]) {
    const scope = commandScope({
      profile,
      program,
      teacher,
      registered: workspace,
      folder: '산',
      workspace
    })
    async function check(input, expected, label) {
      total++
      const result = await reviewOperation(input, scope)
      if (result.decision !== expected || (result.title && /[\r\n]/.test(result.title))) {
        failures.push({ teacher, label, expected, result })
      }
    }
    // The table is input data only. No shell or interpreter is launched.
    for (const [index, row] of rows.entries()) {
      const command = row.command.replaceAll('{OUTSIDE}', outside)
      await check(
        { tool: 'bash', args: { command } },
        row.group === '된다' ? 'allow' : 'ask',
        index + 1
      )
    }
    for (const [filePath, expected] of [
      [own, 'allow'],
      [join(profile, 'bots', '별'), 'deny'],
      [profile, 'deny'],
      [program, 'deny'],
      [outside, 'ask']
    ]) {
      await check({ tool: 'read', args: { filePath } }, expected, filePath)
    }
  }
  console.log(JSON.stringify({ total, passed: total - failures.length, failures }))
  assert.deepEqual(failures, [])
} finally {
  if (dirname(base) === resolve(process.argv[2])) {
    if (linked) {
      unlinkSync(link)
    }
    rmSync(base, { recursive: true, force: true })
  }
}
