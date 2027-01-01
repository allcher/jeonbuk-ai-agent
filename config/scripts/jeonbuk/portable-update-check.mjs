import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { EventEmitter, once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { setImmediate as next } from 'node:timers/promises'
import { chromium } from 'playwright'
import { configureSchoolNetwork } from '../../../src/main/jeonbuk/desktop-mode.mjs'
import { commandScope } from '../../../src/main/jeonbuk/command-scope.mjs'
import { reviewOperation } from '../../../src/main/jeonbuk/command-review.mjs'
import { lessonHtml } from '../../../src/main/jeonbuk/lesson-html.mjs'
import { portableUpdate } from '../../../src/main/updater/jeonbuk/portable.mjs'

assert.equal(process.platform, 'win32')
assert.equal(process.env.ORCA_BACKGROUND_LAUNCH, '1')
assert.ok(process.argv[2])
const base = mkdtempSync(join(resolve(process.argv[2]), 'update-'))
const workroom = join(base, '작업실')
const launcher = join(base, '선생님이 고른 이름 (1).exe')
const profile = join(base, '개인 설정')
const originalFetch = globalThis.fetch
const options = {
  cwd: base,
  windowsHide: true,
  timeout: 30000,
  env: { ...process.env, LOCALAPPDATA: profile, TEMP: base, TMP: base }
}
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
function compile(name, source, flags = []) {
  writeFileSync(join(base, 'launcher.cs'), `\ufeff${source}`)
  execFileSync(
    join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
    ['/nologo', '/target:winexe', '/platform:x64', `/out:${name}.exe`, ...flags, 'launcher.cs'],
    options
  )
  return readFileSync(join(base, `${name}.exe`))
}
const tiny = (name, code) =>
  compile(
    name,
    `using System.IO;
class Tiny { static int Main() {
 File.AppendAllText("opened.txt", "${name} ");
 return ${code};
} }`
  )
const api = '/repos/allcher/jeonbuk-ai-agent/releases'
let data
let bytes
let redirect
let calls = []
const cdn = 'https://release-assets.githubusercontent.com/github-production-release-asset/100/asset'
const server = createServer((req, res) => {
  calls.push(req.url)
  assert.equal(req.method, 'GET')
  assert.equal(req.headers['user-agent'], 'jeonbuk-ai-agent')
  assert.equal(req.headers.authorization, undefined)
  assert.equal(req.headers.cookie, undefined)
  if (req.url === `${api}/latest`) {
    if (!data) {
      res.destroy()
      return
    }
    res.end(JSON.stringify(data))
  } else if (req.url === `${api}/assets/7` && redirect) {
    res.writeHead(302, { location: redirect })
    res.end()
  } else {
    assert.ok([new URL(cdn).pathname, `${api}/assets/7`].includes(req.url))
    res.end(bytes)
  }
})
try {
  mkdirSync(workroom)
  mkdirSync(profile)
  const original = tiny('old', 0)
  const updated = tiny('new', 0)
  const broken = tiny('failed', 2)
  const code = readFileSync(new URL('./desktop/Portable.cs', import.meta.url), 'utf8')
    .replaceAll('@VERSION@', '0.3.0')
    .replaceAll('@PRODUCT@', '교실')
    .replaceAll('@SHORT@', 'Sample')
    .replaceAll('@EDITION@', '123456789012345678901234')
  compile('portable', code, ['/define:SINGLE', '/reference:System.IO.Compression.dll'])
  writeFileSync(launcher, original)
  const keep = [
    join(profile, 'key.sample'),
    join(profile, 'chat.sample'),
    join(workroom, '기존 자료.txt')
  ]
  for (const file of keep) {
    writeFileSync(file, '원본')
  }
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = `http://127.0.0.1:${server.address().port}`
  // No request ever goes to the original hosts, including when a policy check fails.
  globalThis.fetch = (url, init) => {
    const target = new URL(url)
    assert.ok(['api.github.com', 'release-assets.githubusercontent.com'].includes(target.hostname))
    assert.equal(init.redirect, 'manual')
    assert.equal(init.credentials, 'omit')
    return originalFetch(new URL(target.pathname, address), init)
  }
  let rules
  const request = configureSchoolNetwork(
    {
      commandLine: {
        appendSwitch: (key, value) => {
          assert.equal(key, 'host-resolver-rules')
          rules = value
        }
      }
    },
    'teacher'
  )
  assert.match(rules, /^MAP \* ~NOTFOUND/)
  assert.doesNotMatch(rules, /github/i)
  const scope = commandScope({ teacher: true, workspace: workroom, workroom, profile })
  for (const url of [
    `https://api.github.com${api}/latest`,
    cdn,
    'https://github.com/allcher/jeonbuk-ai-agent'
  ]) {
    await assert.rejects(fetch(url), /연결하지 않습니다/)
    const result = await reviewOperation(
      { tool: 'bash', args: { command: `Invoke-WebRequest '${url}'` } },
      scope,
      true
    )
    assert.notEqual(result.decision, 'allow')
  }
  const html = lessonHtml('<html><body>확인</body></html>')
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1]
  assert.match(csp, /default-src 'none'/)
  assert.doesNotMatch(csp, /github|connect-src|https:/)
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.QUIZ_CHROMIUM
      ? { executablePath: process.env.QUIZ_CHROMIUM }
      : { channel: 'msedge' }),
    env: options.env,
    args: [`--host-resolver-rules=${rules}`, '--disable-background-networking', '--no-first-run']
  })
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
    await page.setContent(html)
    const blocked = await page.evaluate(
      (url) =>
        new Promise((done) => {
          document.addEventListener(
            'securitypolicyviolation',
            (event) => done(event.effectiveDirective),
            { once: true }
          )
          void fetch(url).then(
            () => done('allowed'),
            () => {}
          )
          setTimeout(() => done('timeout'), 3000)
        }),
      address
    )
    assert.equal(blocked, 'connect-src')
  } finally {
    await browser.close()
  }
  assert.deepEqual(calls, [])
  console.log(
    '일반 통신 차단, 봇 명령 자동 허용 안 함, 숨긴 브라우저에서 수업 화면의 실제 요청 차단 통과'
  )
  let working = false
  let quits = 0
  const app = new EventEmitter()
  app.quit = () => quits++
  const states = []
  const connect = async (target = app) => {
    const updater = portableUpdate({
      app: target,
      launcher,
      workroom,
      env: options.env,
      node: process.execPath,
      version: '0.3.9',
      request
    })
    await updater.connect(
      (s) => states.push(s),
      () => working
    )
    return updater
  }
  const file = {
    name: 'jeonbuk-ai-agent.exe',
    state: 'uploaded',
    id: 7,
    digest: `sha256:${sha(updated)}`,
    size: updated.length
  }
  for (const item of [
    null,
    { tag_name: 'v0.3.9', assets: [file] },
    { tag_name: 'v0.2.99', assets: [file] },
    { tag_name: 'v0.3.10', assets: [{ ...file, digest: null }] },
    { tag_name: 'v0.3.10', assets: [] }
  ]) {
    data = item
    await connect()
  }
  assert.deepEqual(states, [])
  const notes = async (body) => {
    data = { tag_name: 'v0.3.10', assets: [file], body }
    const count = calls.length
    await connect(new EventEmitter())
    assert.deepEqual(calls.slice(count), [`${api}/latest`])
    assert.equal(states.at(-1).state, 'available')
    return states.at(-1).changelog
  }
  assert.equal(await notes('   \n'), null)
  assert.deepEqual(await notes('1. 새 단추를 넣었습니다. www.example.invalid'), {
    release: { title: '새 단추를 넣었습니다.', description: '', releaseNotesUrl: '' },
    releasesBehind: null
  })
  assert.equal(
    await notes(
      '## Orca release notes\n![그림](https://example.invalid/a.png)\nhttps://example.invalid/외부'
    ),
    null
  )
  assert.deepEqual(
    await notes(
      '## **한글 문서**를 고쳤습니다.\r\n\r\n- [새 안내](https://example.invalid/n)와 <b>표</b>를 확인하세요. <img src="https://example.invalid/a.png">\n세 번째 줄'
    ),
    {
      release: {
        title: '한글 문서를 고쳤습니다.',
        description: '새 안내와 표를 확인하세요.',
        releaseNotesUrl: ''
      },
      releasesBehind: null
    }
  )
  assert.deepEqual(
    await notes(`* 그림을 고쳤습니다. https://example.invalid/news\n${'나'.repeat(79)}🌱끝`),
    {
      release: {
        title: '그림을 고쳤습니다.',
        description: `${'나'.repeat(79)}🌱`,
        releaseNotesUrl: ''
      },
      releasesBehind: null
    }
  )
  calls = []
  data = { tag_name: 'v0.3.10', assets: [file] }
  const updater = await connect()
  assert.equal(states.at(-1).state, 'available')
  assert.equal(states.at(-1).changelog, null)
  console.log('새 판의 한국어 두 줄과 80자 제한, 꾸밈·그림·주소 제외, 본문 없을 때 숨김 통과')
  assert.deepEqual(calls, [`${api}/latest`])
  redirect = 'https://example.invalid/file'
  await updater.download()
  assert.equal(states.at(-1).state, 'error')
  assert.deepEqual(calls, [`${api}/latest`, `${api}/assets/7`])
  redirect = cdn
  for (const damaged of [updated.subarray(0, 100), Buffer.alloc(updated.length)]) {
    bytes = damaged
    await updater.download()
    assert.equal(states.at(-1).state, 'error')
    assert.equal(
      readdirSync(base).some((n) => n.endsWith('.part')),
      false
    )
    assert.deepEqual(readFileSync(launcher), original)
  }
  bytes = updated
  await updater.download()
  assert.equal(states.at(-1).state, 'downloaded')
  assert.deepEqual(readFileSync(launcher), original)
  const pending = join(
    base,
    readdirSync(base).find((n) => n.endsWith('.part'))
  )
  assert.deepEqual(readFileSync(pending), updated)
  working = true
  assert.equal(updater.install().accepted, false)
  assert.equal(states.at(-1).automaticInstallHeld, true)
  await next()
  assert.equal(quits, 0)
  assert.equal(updater.install().accepted, true)
  await next()
  assert.equal(quits, 1)
  console.log(
    '접속 불가·구판·해시 없음 무응답, 눌러야 받기, 다른 주소·중단·해시 불일치 거절, 작업 중 재확인 통과'
  )
  const exited = spawnSync(process.execPath, ['-e', ''], options)
  assert.equal(exited.status, 0)
  const swap = (path, expected) =>
    execFileSync(
      process.execPath,
      [
        resolve('src/main/updater/jeonbuk/swap.mjs'),
        String(exited.pid),
        launcher,
        path,
        sha(original),
        sha(expected)
      ],
      options
    )
  swap(pending, updated)
  assert.deepEqual(readFileSync(launcher), updated)
  const log = join(base, 'opened.txt')
  assert.equal(readFileSync(log, 'utf8'), 'new ')
  writeFileSync(launcher, original)
  const fail = join(base, `.jbai-${randomUUID()}.part`)
  writeFileSync(fail, broken)
  swap(fail, broken)
  assert.deepEqual(readFileSync(launcher), original)
  assert.equal(readFileSync(log, 'utf8'), 'new failed old ')
  for (const fileName of keep) {
    assert.equal(readFileSync(fileName, 'utf8'), '원본')
  }
  console.log(
    '휴대판 컴파일, 이름 유지, 시험 실행 파일 교체·재시작, 실패 시 이전 판 복원·재시작, 설정·대화·폴더 보존 통과'
  )
} finally {
  globalThis.fetch = originalFetch
  server.closeAllConnections()
  await new Promise((finish) => server.close(finish))
  rmSync(base, { recursive: true, force: true })
}
