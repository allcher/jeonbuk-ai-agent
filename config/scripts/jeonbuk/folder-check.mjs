import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { zipSync, strToU8 } from 'fflate'
import { FolderFiles } from '../../../src/main/jeonbuk/folder.mjs'
import { locations } from '../../../src/main/jeonbuk/locations.mjs'
import { openWorkspaceService } from '../../../src/main/jeonbuk/workspace-service.mjs'

assert.equal(process.platform, 'win32')
assert.ok(process.argv[2], '시험용 상위 폴더를 지정해 주세요.')
const base = mkdtempSync(join(resolve(process.argv[2]), 'school-'))
function dir(...parts) {
  const path = join(base, ...parts)
  mkdirSync(path, { recursive: true })
  return path
}

try {
  const profile = dir('profile')
  const home = dir('선생님')
  const known = ['Desktop', 'Documents', 'Downloads', 'OneDrive'].map((name) => dir('선생님', name))
  const redirected = dir('선생님', 'OneDrive', '학교 문서')
  const app = dir('프로그램', '전북')
  Object.assign(process.env, { USERPROFILE: home, HOME: home, OneDrive: known[3] })
  dir('선생님', 'AppData')
  const places = locations([...known.slice(0, 3), redirected], [app])
  const service = openWorkspaceService(resolve('.'), profile, places)
  try {
    for (const [i, name] of ['-학급', '@수업', '+연구', '계획~ (6반)', 'HaNGul'].entries()) {
      const p = join([...known, redirected][i], name)
      mkdirSync(p)
      const state = await service.verify(p.toLowerCase())
      assert.equal(state, p)
      assert.deepEqual((await service.run(state, 'status')).files, [])
    }
    const cases = [
      [home, /사용자 폴더/],
      [dir('선생님', '사진'), /개인 폴더/],
      [join(home, 'AppData'), /AppData/],
      [dir('선생님', 'Desktop', '.숨김', '안'), /점으로/],
      [dir('프로그램'), /전북AI/],
      [profile, /전북AI/],
      [join(home, 'Documents', '없는 폴더'), /찾지 못/],
      [base.slice(0, 3), /드라이브 전체/],
      [process.env.WINDIR, /Windows/],
      [process.env.ProgramFiles, /프로그램/],
      [process.env.PROGRAMDATA, /ProgramData/],
      ...[...known, redirected].map((p) => [p, /하나 만들어/])
    ]
    for (const [p, reason] of cases) {
      await assert.rejects(service.verify(p), reason)
    }
    console.log('가상 사용자 하위 폴더 5개 선택·복원, 거절 사유', cases.length, '개 통과')
  } finally {
    await service.close()
  }
  const root = dir('수업 자료')
  const school = new FolderFiles(profile, root)
  const put = (name, data) => writeFileSync(join(root, name), data, { flag: 'wx' })
  put(
    '표B.xlsx',
    zipSync({
      'xl/worksheets/sheet1.xml': strToU8('<sheet><t>&#52397;&#xC18C; 구역</t></sheet>')
    })
  )
  assert.equal(school.read([], '표B.xlsx').trim(), '청소 구역')
  put('손상.xlsx', '잘못된 문서')
  assert.throws(() => school.read([], '손상.xlsx'))
  assert.equal(school.inspect().find((item) => item.name === '손상.xlsx').blocked, true)
  console.log('엑셀 십진수·십육진수 한글, 손상 파일 분리 통과')
  for (const [name, bytes, text] of [
    ['엑셀.csv', Buffer.from([0xb0, 0xa1, 0x2c, 0x81, 0x41]), '가,갂'],
    ['메모.txt', Buffer.from([0xb0, 0xa1]), '가'],
    ['유니코드.txt', Buffer.from('교실과 학교'), '교실과 학교'],
    ['긴글.txt', Buffer.from('\ufeff학교 공부', 'utf16le'), '학교 공부'],
    ['다른글.txt', Buffer.from('\ufeff별 모둠', 'utf16le').swap16(), '별 모둠'],
    ['표.csv', Buffer.from('칸,내용\r\n1,학교', 'utf16le'), '칸,내용\r\n1,학교']
  ]) {
    put(name, bytes)
    assert.equal(school.read([], name), text)
  }
  const text = `${'가'.repeat(2399)}😀${'나'.repeat(2600)}`
  put('긴 문서.txt', text)
  const first = school.inspect().find((item) => item.name === '긴 문서.txt')
  assert.equal(first.next, 2399)
  const second = school.read([], first.name, first.next)
  const last = school.read([], first.name, second.next)
  assert.equal(first.text + second.text + last, text)
  for (const offset of [-1, 1.5, 2400, text.length]) {
    assert.throws(() => school.read([], first.name, offset), /이어 읽을 위치/)
  }
  put('깨진.hwpx', '올바른 문서가 아님')
  assert.throws(() => school.read([], '깨진.hwpx'), /손상/)
  console.log('문자 방식 6건, 세 번 이어 읽기, 잘못된 위치 4건, 손상 한글 안내 통과')
  const lesson = `<!doctype html><html lang="ko"><body>${'<p>모둠별로 표를 완성하세요.</p>'.repeat(
    3500
  )}</body></html>`
  assert.ok(lesson.length > 65536)
  school.create([], '활동.html', lesson)
  const preview = school.preview([], '활동.html')
  assert.match(
    preview,
    /^<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'/
  )
  assert.equal(
    preview.slice(preview.indexOf('<html lang=')),
    lesson.slice('<!doctype html>'.length)
  )
  const three = '<script data-school-lib="three"></script><p>입체 도형</p>'
  school.create([], '입체.html', three)
  assert.match(school.preview([], '입체.html'), /The MIT License/)
  assert.ok(school.read([], '입체.html').endsWith(three))
  assert.throws(() => school.create([], '외부.html', three.replace('three', 'unlisted')), /3D/)
  assert.ok(school.read([], '활동.html').next)
  assert.throws(() => school.create([], '활동.html', '새 글'))
  assert.throws(() => school.preview([], '긴 문서.txt'))
  assert.throws(() => school.create([], '초과.html', '가'.repeat(524289)))
  console.log('수업 화면 생성·열기·이어 읽기와 중복·형식·크기 거절 통과', lesson.length)
} finally {
  rmSync(base, { recursive: true, force: true })
}
