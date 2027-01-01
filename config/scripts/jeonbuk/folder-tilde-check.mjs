import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { FolderFiles, transfer } from '../../../src/main/jeonbuk/folder.mjs'

assert.ok(process.argv[2])
const base = mkdtempSync(join(resolve(process.argv[2]), 'tilde-'))
try {
  const profile = join(base, 'profile')
  const root = join(base, '자료')
  mkdirSync(profile)
  mkdirSync(root)
  const school = new FolderFiles(profile, root)
  const name = '1~2학년 계획.hwpx'
  const dir = '1~2학년'
  const blocks = (text) => [{ type: 'paragraph', text }]
  school.hwpx([], name, blocks('처음 계획'))
  const original = readFileSync(join(root, name))
  assert.match(school.read([], name), /처음 계획/)
  school.mkdir([], dir)
  const hash = school.prepareMove([], name, [dir])
  transfer(join(root, name), join(root, dir, name), hash)
  assert.match(school.read([dir], name), /처음 계획/)
  const edit = school.hwpx([dir], name, blocks('바꾼 계획'), true)
  school.apply(edit)
  assert.match(school.read([dir], name), /바꾼 계획/)
  school.restore(edit.id)
  assert.deepEqual(readFileSync(join(root, dir, name)), original)

  writeFileSync(join(root, 'Program Files.txt'), '긴 이름')
  mkdirSync(join(root, 'Program Files'))
  writeFileSync(join(root, 'Program Files', '안.txt'), '하위 폴더')
  assert.throws(() => school.read([], 'PROGRA~1.TXT'))
  assert.throws(() => school.read(['PROGRA~1'], '안.txt'))
  writeFileSync(join(root, 'REAL~1.TXT'), '목록에 있는 이름', { flag: 'wx' })
  assert.equal(school.read([], 'REAL~1.TXT'), '목록에 있는 이름')
  console.log(
    '물결표 이름 읽기·이동·수정·복원 통과, 짧은 이름 실제 생성 여부',
    existsSync(join(root, 'PROGRA~1.TXT')),
    existsSync(join(root, 'PROGRA~1'))
  )
} finally {
  rmSync(base, { recursive: true, force: true })
}
