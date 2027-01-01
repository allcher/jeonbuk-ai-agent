// 허락한 덮어쓰기의 원본을 보관하고 되돌리는지, 진짜 플러그인과 PowerShell을 거쳐 확인한다. AI와 허락 창만 흉내 낸다.
// node command-overwrite-check.mjs <시험용 상위 폴더> [이름 일부] [견줄 다른 코드 폴더]
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  truncateSync,
  writeFileSync
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

assert.equal(process.platform, 'win32')
assert.ok(process.argv[2], '시험할 임시 폴더를 지정해 주세요.')
const [, self, first, only = '', source = '.', dying] = process.argv
const parent = resolve(first)
const all = dying ? parent : mkdtempSync(join(parent, 'overwrite-'))
const code = (name) =>
  import(pathToFileURL(join(resolve(source), 'src', 'main', 'jeonbuk', name)).href)
process.env.JBAI_NATIVE_FILES = 'teacher'
const { startBridge } = await code('bridge.mjs')
const { Classroom } = await code('plugin.mjs')
const python = (text) => `python -c "${text}"`
const shell = (command, cwd) =>
  spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', command], {
    cwd,
    encoding: 'utf8',
    windowsHide: true
  })

async function open(label, teacher = true) {
  const base = join(all, label)
  const room = join(base, '작업실')
  const profile = join(base, 'profile')
  for (const dir of [profile, join(base, 'home'), room]) {
    mkdirSync(dir, { recursive: true })
  }
  process.env.JBAI_WORKROOM = room
  const bots = new Map([
    ['leader', { id: 'leader', name: '비서', agent: 'opencode', folder: 'leader' }],
    ['a', { id: 'a', name: '모임', agent: 'opencode', folder: 'a' }]
  ])
  const it = { label, room, asked: [], refused: undefined, answer: true }
  let turn
  const permission = {
    get signal() {
      return turn.signal
    },
    get refused() {
      return !!it.refused
    },
    refuse(why = '거절') {
      it.refused ??= why
    },
    reviewed() {},
    fileSaved() {},
    fileGone() {},
    async ask(_, title, _signal, _outside, detail) {
      it.asked.push(title)
      it.lastDetail = detail
      if (!it.answer) {
        this.refuse()
      }
      await it.whileAsking?.()
      return it.answer
    }
  }
  it.begin = () => {
    turn?.abort()
    turn = new AbortController()
    it.refused = undefined
  }
  it.end = async () => {
    turn.abort()
    // The record is closed in the folder queue, which this read waits for.
    await new Promise((done) => setTimeout(done, 50))
    await it.report()
  }
  it.start = async () => {
    it.bridge = await startBridge({
      repo: resolve(source),
      teacher,
      profile,
      home: join(base, 'home'),
      places: { homes: [], known: [], reserved: [] },
      models: [{ id: 'claude-haiku-5-5', label: '모의' }],
      sessionBot: (session) => session,
      lookup: (id) => bots.get(id),
      requireKey() {},
      filesChanged() {},
      inspectLesson: async () => 'ok',
      nativeWorkspace: teacher ? undefined : (path) => path,
      forward() {
        throw new Error('외부 요청은 허용하지 않습니다.')
      }
    })
    if (teacher) {
      for (let i = 0; i < 3; i++) {
        await it.desk({ action: 'workroom' })
      }
    } else {
      await it.report()
      await it.report()
    }
  }
  it.desk = (input) => it.bridge.desk.handle(input)
  it.report = async () => (await it.desk({ action: 'report' })).sorting
  it.undo = async (id) => (await it.desk({ action: 'undo', id })).sorting
  it.row = () => it.bridge.rooms.catalog.byBot('a')
  it.connect = () => {
    const ticket = it.bridge.tickets.issue('a', it.root)
    it.bridge.tickets.started(ticket, { onExit() {}, schoolCommands: permission })
    process.env.JBAI_BRIDGE = it.bridge.environment.JBAI_BRIDGE
    process.env.JBAI_TICKET = ticket
    it.begin()
  }
  let calls = 0
  /** Goes through the same hooks as the engine. `run` replaces the shell; false stops before it ends. */
  it.command = async (command, { finish = true, run = shell } = {}) => {
    const hooks = await Classroom()
    const callID = `call-${++calls}`
    const args = { command }
    await hooks['tool.execute.before']({ tool: 'bash', callID }, { args })
    const result = await run(args.command, it.root)
    if (finish) {
      await hooks['tool.execute.after']({ tool: 'bash', callID }, { output: '' })
    }
    return result
  }
  it.write = (name, text) => writeFileSync(join(it.root, name), text)
  it.text = (name) =>
    readFileSync(join(it.root, name), 'utf8')
      .replace(/^\uFEFF/, '')
      .trim()
  it.kept = () => {
    const dir = [profile, join(profile, 'orca-sorting')]
      .map((path) => join(path, 'school-originals'))
      .find((path) => existsSync(path))
    return dir ? readdirSync(dir).length : 0
  }
  await it.start()
  if (dying) {
    it.root = it.row().root
  } else if (teacher) {
    it.bridge.rooms.catalog.setAssistant(bots.get('leader'))
    const { candidate } = await it.desk({ action: 'createFolder', name: '모임' })
    await it.desk({ action: 'attach', root: candidate.root, botId: 'a' })
    it.root = candidate.root
  } else {
    it.root = join(room, '모임')
    mkdirSync(it.root)
  }
  it.connect()
  return it
}

if (dying) {
  // 보관까지 마친 뒤 앱이 갑자기 꺼지는 쪽이다.
  const it = await open(only)
  await it.command("Set-Content 안.txt '새 글'", {
    run(command, cwd) {
      if (dying === '바뀐 뒤') {
        shell(command, cwd)
      }
      process.exit(9)
    }
  })
}
const crash = (it, when) => {
  it.bridge.close()
  const child = spawnSync(process.execPath, [self, all, it.label, source, when], {
    windowsHide: true,
    encoding: 'utf8'
  })
  assert.equal(child.status, 9, child.stderr)
}
async function locked(path, work) {
  const holder = spawn(
    'powershell',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `$f=[IO.File]::Open('${path}','Open','ReadWrite','None'); 'on'; [Console]::In.ReadLine(); $f.Close()`
    ],
    { windowsHide: true }
  )
  const over = new Promise((done) => holder.once('exit', done))
  await new Promise((done) => holder.stdout.once('data', done))
  try {
    return await work()
  } finally {
    holder.stdin.end('\n')
    await over
  }
}

const cases = {
  async '허락하고 덮어쓴 뒤 되돌리기 (셸, 파이썬, 노드)'(it) {
    for (const command of [
      "Set-Content 안.txt '새 글'",
      python("open('안.txt','w').close()"),
      `node -e "require('fs').writeFileSync('안.txt','')"`
    ]) {
      it.write('안.txt', '원래 글')
      await it.command(command)
      assert.match(it.asked.at(-1), /‘안\.txt’의 원본을 먼저 보관합니다\. 허락할까요\?$/)
      assert.notEqual(it.text('안.txt'), '원래 글')
      const { id, undoable, files } = await it.report()
      assert.ok(undoable)
      assert.equal(files[0].reason, '명령으로 덮어쓰기 전 원본')
      const after = await it.undo(id)
      assert.equal(after.files[0].issue, undefined)
      assert.equal(it.text('안.txt'), '원래 글')
      assert.deepEqual(readdirSync(it.root), ['안.txt'])
    }
  },
  async '여러 파일은 실제로 바뀐 것만 남기고 함께 되돌리기'(it) {
    mkdirSync(join(it.root, '하위'))
    for (const name of ['가.txt', '나.txt', '하위/가.txt', '하위/나.txt', '하위/다.txt']) {
      it.write(name, `${name} 처음`)
    }
    it.write('나.txt', '하위/나.txt 처음')
    await it.command('Copy-Item *.txt 하위')
    assert.match(it.asked.at(-1), /파일 3개의 원본을 먼저 보관합니다/)
    const { id, files } = await it.report()
    assert.deepEqual(
      files.map((file) => file.name),
      ['하위\\가.txt']
    )
    await it.undo(id)
    assert.equal(it.text('하위/가.txt'), '하위/가.txt 처음')
    await it.command("Set-Content 가.txt,나.txt '같은 글'")
    const both = await it.undo((await it.report()).id)
    assert.equal(both.files.filter((file) => file.restored).length, 2)
    assert.equal(it.text('가.txt'), '가.txt 처음')
    assert.equal(it.text('나.txt'), '하위/나.txt 처음')
  },
  async '실패했거나 바뀌지 않은 명령은 기록도 사본도 남기지 않음'(it) {
    it.write('안.txt', '원래 글')
    for (const command of [
      'Copy-Item 없음.txt 안.txt',
      python("x=1/0; open('안.txt','w')"),
      python("open('안.txt','w',encoding='utf-8').write('원래 글')")
    ]) {
      await it.command(command)
      assert.equal(it.asked.length > 0, true)
      assert.equal(await it.report(), undefined)
      assert.equal(it.kept(), 0)
      assert.equal(it.text('안.txt'), '원래 글')
    }
  },
  async '실패했어도 파일이 이미 바뀌었으면 되돌릴 수 있음'(it) {
    it.write('안.txt', '원래 글')
    const { status } = await it.command(python("open('안.txt','w').close(); 1/0"))
    assert.notEqual(status, 0)
    assert.equal(it.text('안.txt'), '')
    await it.undo((await it.report()).id)
    assert.equal(it.text('안.txt'), '원래 글')
  },
  async '그 뒤에 선생님이 또 고친 파일은 덮지 않고 원본을 옆에 둠'(it) {
    it.write('안.txt', '원래 글')
    await it.command("Set-Content 안.txt '봇의 글'")
    it.write('안.txt', '선생님이 고친 글')
    const { files } = await it.undo((await it.report()).id)
    assert.equal(it.text('안.txt'), '선생님이 고친 글')
    assert.equal(it.text('원본 - 안.txt'), '원래 글')
    assert.match(files[0].issue, /원본 - 안\.txt/)
  },
  async '덮어쓴 파일을 지웠으면 제자리에 되살림'(it) {
    it.write('안.txt', '원래 글')
    await it.command("Set-Content 안.txt '봇의 글'")
    rmSync(join(it.root, '안.txt'))
    await it.undo((await it.report()).id)
    assert.equal(it.text('안.txt'), '원래 글')
  },
  async '두 번 덮어쓴 파일을 차례로 되돌리기'(it) {
    it.write('안.txt', '하나')
    await it.command("Set-Content 안.txt '둘'")
    await it.command("Set-Content 안.txt '셋'")
    await it.undo((await it.report()).id)
    assert.equal(it.text('안.txt'), '둘')
    await it.undo((await it.report()).id)
    assert.equal(it.text('안.txt'), '하나')
    assert.equal(await it.report(), undefined)
  },
  async '폴더 이름을 바꾼 뒤에도 되돌리기'(it) {
    it.write('안.txt', '원래 글')
    await it.command("Set-Content 안.txt '새 글'")
    const { id } = await it.report()
    await it.desk({ action: 'renameFolder', id: it.row().id, name: '새 모임' })
    it.bridge.close()
    await it.start()
    const old = it.root
    it.root = join(it.room, '새 모임')
    await it.undo(id)
    assert.equal(it.text('안.txt'), '원래 글')
    assert.ok(!existsSync(old))
  },
  async '보관 뒤 앱이 끊김: 바뀌기 전이면 기록을 남기지 않음'(it) {
    it.write('안.txt', '원래 글')
    crash(it, '바뀌기 전')
    assert.equal(it.kept(), 1)
    await it.start()
    assert.equal(await it.report(), undefined)
    assert.equal(it.kept(), 0)
    assert.equal(it.text('안.txt'), '원래 글')
  },
  async '보관 뒤 앱이 끊김: 바뀐 뒤면 원본을 옆에 되살림'(it) {
    it.write('안.txt', '원래 글')
    crash(it, '바뀐 뒤')
    await it.start()
    await it.undo((await it.report()).id)
    assert.equal(it.text('안.txt'), '새 글')
    assert.equal(it.text('원본 - 안.txt'), '원래 글')
  },
  async '끝났다는 알림이 없어도 대화 차례가 끝나면 기록을 마침'(it) {
    it.write('안.txt', '원래 글')
    await it.command("Set-Content 안.txt '새 글'", { finish: false })
    assert.equal(await it.report(), undefined)
    await it.end()
    await it.undo((await it.report()).id)
    assert.equal(it.text('안.txt'), '원래 글')
    // 늦게 쓰는 명령: 차례가 끝날 때 아직 그대로였으면 기다렸다가 다음에 다시 본다.
    it.begin()
    await it.command("Set-Content 안.txt '늦은 글'", { finish: false, run() {} })
    await it.end()
    assert.equal(await it.report(), undefined)
    it.write('안.txt', '늦은 글')
    it.begin()
    await it.command("Set-Content 새.txt '1'")
    it.write('둘.txt', '둘')
    await it.command("Set-Content 둘.txt '2'", { finish: false })
    await it.end()
    await it.undo((await it.report()).id)
    await it.undo((await it.report()).id)
    assert.equal(it.text('안.txt'), '원래 글')
    assert.equal(it.text('둘.txt'), '둘')
  },
  async '너무 큰 파일은 묻지도 돌리지도 않고 까닭을 알림'(it) {
    it.write('안.txt', '원래 글')
    truncateSync(join(it.root, '안.txt'), 201 * 1024 * 1024)
    let ran = false
    const run = () => (ran = true)
    await assert.rejects(it.command("Set-Content 안.txt ''", { run }), /200MB를 넘어 보관하지 못/)
    assert.deepEqual([ran, it.asked.length], [false, 0])
    assert.match(it.refused, /덮어쓰기를 멈췄습니다/)
  },
  async '다른 프로그램이 잡고 있는 파일은 돌리지 않고 까닭을 알림'(it) {
    it.write('안.txt', '원래 글')
    let ran = false
    const run = () => (ran = true)
    await locked(join(it.root, '안.txt'), () =>
      assert.rejects(it.command("Set-Content 안.txt ''", { run }), /다른 프로그램에서 쓰고 있어/)
    )
    assert.equal(ran, false)
    assert.equal(it.text('안.txt'), '원래 글')
    assert.equal(await it.report(), undefined)
  },
  async '되돌릴 때 잡고 있으면 그대로 두고, 닫은 뒤 다시 되돌림'(it) {
    it.write('안.txt', '원래 글')
    await it.command("Set-Content 안.txt '새 글'")
    const { id } = await it.report()
    const { files } = await locked(join(it.root, '안.txt'), () => it.undo(id))
    assert.match(files[0].issue, /닫고 다시/)
    assert.equal(it.text('안.txt'), '새 글')
    assert.deepEqual(readdirSync(it.root), ['안.txt'])
    assert.equal((await it.undo(id)).files[0].issue, undefined)
    assert.equal(it.text('안.txt'), '원래 글')
  },
  async '허락하지 않거나 허락하는 사이 바뀌면 덮지 않음'(it) {
    it.write('안.txt', '원래 글')
    it.answer = false
    await assert.rejects(it.command("Set-Content 안.txt ''"))
    assert.equal(it.kept(), 0)
    it.begin()
    it.answer = true
    it.whileAsking = () => rmSync(join(it.root, '안.txt'))
    await assert.rejects(it.command("Set-Content 안.txt ''"), /덮어쓸 파일이 달라져/)
    assert.equal(await it.report(), undefined)
  },
  async '어느 파일인지 모르면 되돌릴 수 없다고 말함'(it) {
    it.write('안.txt', '원래 글')
    const run = () => {}
    for (const [command, note] of [
      [
        "Set-Content ('안'+'.txt') ''",
        /이 명령으로 바뀐 파일은 되돌릴 수 없습니다\. 허락할까요\?$/
      ],
      [python("p='안'+'.txt'; open(p,'w')"), /이 명령으로 바뀐 파일은 되돌릴 수 없습니다/],
      [
        python("p='가'+'.txt'; open(p,'w'); open('안.txt','w')"),
        /‘안\.txt’의 원본을 먼저 보관합니다\. 그 밖에 바뀐 파일은 되돌릴 수 없습니다/
      ],
      [`Set-Content '${join(it.room, '..', '밖.txt')}' ''`, /밖이나 연결된 곳의 파일은 덮어쓰면/]
    ]) {
      await it.command(command, { run })
      assert.match(it.asked.at(-1), note)
    }
    await it.command('Get-Content (Get-Content 안.txt)', { run })
    assert.doesNotMatch(it.asked.at(-1), /되돌릴 수 없/)
  },
  async '지우기는 전과 같이 보관하고 되돌림'(it) {
    it.write('안.txt', '원래 글')
    await it.command('Remove-Item 안.txt')
    assert.equal(it.asked.at(-1), "'안.txt'를 지울까요? 따로 보관해 두니 되돌릴 수 있습니다.")
    assert.equal(it.lastDetail.deletion, true)
    const { id, files } = await it.report()
    assert.equal(files[0].reason, '명령으로 지우기 전 원본')
    await it.undo(id)
    assert.equal(it.text('안.txt'), '원래 글')
  },
  async '파일 여러 개와 폴더를 지울 때 수와 이름을 확인하고 되돌리기'(it) {
    const names = ['가.txt', '나.txt', '다.txt']
    for (const name of names) {
      it.write(name, name)
    }
    await it.command("Remove-Item -LiteralPath '가.txt','나.txt','다.txt'")
    assert.equal(it.asked.at(-1), '파일 3개를 지울까요? 따로 보관해 두니 되돌릴 수 있습니다.')
    for (const name of names) {
      assert.ok(it.lastDetail.text.includes(name))
      assert.ok(!existsSync(join(it.root, name)))
    }
    await it.undo((await it.report()).id)
    for (const name of names) {
      assert.equal(it.text(name), name)
    }
    mkdirSync(join(it.root, '활동지'))
    for (const name of names) {
      it.write(join('활동지', name), name)
    }
    await it.command("Remove-Item -LiteralPath '활동지' -Recurse")
    assert.equal(
      it.asked.at(-1),
      "'활동지' 폴더와 그 안의 파일 3개를 지울까요? 따로 보관해 두니 되돌릴 수 있습니다."
    )
    assert.ok(!existsSync(join(it.root, '활동지')))
    await it.undo((await it.report()).id)
    for (const name of names) {
      assert.ok(it.lastDetail.text.includes(name))
      assert.equal(it.text(join('활동지', name)), name)
    }
    mkdirSync(join(it.root, '활동지', '빈 곳'))
    await it.command("Remove-Item -LiteralPath '활동지' -Recurse", { run: () => {} })
    assert.match(it.asked.at(-1), /빈 폴더는 되돌릴 수 없습니다/)
    assert.doesNotMatch(it.asked.at(-1), /되돌릴 수 있습니다/)
  },
  async '원본 모드에서도 덮어쓰고 되돌리기'(it) {
    it.write('안.txt', '원래 글')
    await it.command("Set-Content 안.txt '새 글'")
    await it.undo((await it.report()).id)
    assert.equal(it.text('안.txt'), '원래 글')
  }
}

let failed = 0
try {
  for (const [index, [name, run]] of Object.entries(cases).entries()) {
    if (!name.includes(only)) {
      continue
    }
    const it = await open(String(index), !name.startsWith('원본 모드'))
    try {
      await run(it)
      console.log('통과', name)
    } catch (error) {
      failed++
      console.log('실패', name, '-', String(error.stack).split('\n').slice(0, 14).join(' ⏎ '))
    } finally {
      it.bridge.close()
    }
  }
} finally {
  if (dirname(all) === parent) {
    rmSync(all, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}
assert.equal(failed, 0, `${failed}가지가 실패했습니다.`)
