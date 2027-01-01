const assert = require('node:assert/strict')
const fs = require('node:fs')
const { join, resolve } = require('node:path')
const { createHash } = require('node:crypto')
const { inflateRawSync } = require('node:zlib')
const { load } = require('js-yaml')
const product = require('../../../../src/shared/jeonbuk-product.json')
const signature = Buffer.from('efbeadde4e756c6c736f6674496e7374', 'hex')
const forbidden =
  /(?:\borca\.exe\b|orca-terminal-daemon|com\.stablyai\.orca|2b325ec9-|programs[\\/]orca\b|orca:\/\/|[\\/]Orca(?:[\\/."']|$)|\borca\.lnk|\borca\.(?:markdown|tabular)\b|stablyai\/orca|taskkill|nsprocess|terminateprocess|stop-process|win32_process|kill_process|\.orca[\\/])/i
const warning =
  '학교 컴퓨터라면 먼저 프로그램의 연결 끊기를 눌러 전북AI 키를 지워 주세요. 작업실과 설정은 그대로 남습니다'
const digest = (blob, format = 'hex') => createHash('sha512').update(blob).digest(format)
function inspect(label, text) {
  const hit = text.match(forbidden)
  assert(!hit, `${label}에서 허용하지 않은 항목을 찾았습니다. ${hit?.[0]}`)
}

// NSIS 3.12 x86 Unicode, non-solid zlib blocks. Read both compiled instruction and string tables.
function decode(file, label) {
  assert.equal(file.toString('ascii', 0, 2), 'MZ')
  const start = file.indexOf(signature) - 4
  assert(start > 0 && start + file.readUInt32LE(start + 24) === file.length)
  const size = file.readUInt32LE(start + 20)
  const end = file.length - 4
  const blocks = []
  let offset = start + 28
  while (offset < end) {
    const packed = file.readUInt32LE(offset)
    const len = packed & 0x7fffffff
    offset += 4
    assert(offset + len <= end)
    const bytes = file.subarray(offset, offset + len)
    blocks.push(packed >>> 31 ? inflateRawSync(bytes) : bytes)
    offset += len
  }
  assert.equal(offset, end)
  const head = blocks.shift()
  assert.equal(head.length, size)
  const code = head.readUInt32LE(20)
  const count = head.readUInt32LE(24)
  const strings = head.readUInt32LE(28)
  const languages = head.readUInt32LE(36)
  assert(
    code > 0 &&
      count > 0 &&
      strings === code + count * 28 &&
      strings < languages &&
      languages <= size
  )
  const commands = head.subarray(code, strings)
  const text = head.subarray(strings, languages).toString('utf16le')
  inspect(label, text)
  for (const encoding of ['utf16le', 'latin1']) {
    inspect(label, file.subarray(0, start).toString(encoding))
  }
  assert(text.includes(product.name) && text.includes(`${product.shortName}App.exe`))
  assert(text.includes('31fb89e7-178a-52ca-9593-9469fc8aa736'))
  return { text, commands, count, blocks }
}

// NSIS 3.12 stores seven int32s per instruction. Branch destinations are one-based.
function checkLaunchPaths({ commands, text }) {
  const code = Array.from({ length: commands.length / 28 }, (_, i) =>
    Array.from({ length: 7 }, (_, field) => commands.readInt32LE(i * 28 + field * 4))
  )
  const value = (offset) => text.slice(offset, text.indexOf('\0', offset))
  const plugin = (row, name) =>
    row[0] === 44 && value(row[1]).endsWith('\\StdUtils.dll') && value(row[2]) === name
  const launches = { finish: [], silentForceRun: [] }
  for (const [i, row] of code.entries()) {
    if (!plugin(row, 'ExecShellAsUser')) {
      continue
    }
    const guarded = code.slice(0, i).some(([op, arg, pop], start) => {
      if (op !== 31 || pop || value(arg) !== 'force-run' || start + 7 >= i) {
        return false
      }
      const compare = code[start + 6]
      const silent = code[start + 7]
      const skip = silent[2]
      return (
        plugin(code[start + 4], 'TestParameter') &&
        compare[0] === 26 &&
        value(compare[2]) === 'true' &&
        compare[3] === 0 &&
        compare[4] === skip &&
        silent[0] === 14 &&
        silent[1] === 0 &&
        silent[3] === 8 &&
        skip > i + 1 &&
        code[skip - 1]?.[0] === 1 &&
        code[i - 5][0] === 31 &&
        value(code[i - 5][1]) === 'open'
      )
    })
    launches[guarded ? 'silentForceRun' : 'finish'].push(i + 1)
  }
  assert.equal(launches.finish.length, 0, `마침 화면의 실행 명령 ${launches.finish.join(', ')}`)
  assert.equal(launches.silentForceRun.length, 1, '조용한 업데이트의 다시 켜기 명령을 확인하세요.')
  return launches
}

function verify(stage, output) {
  const build = join(output, 'build'),
    dist = join(output, 'dist')
  const artifact = `${product.repository.split('/')[1]}-setup.exe`
  const read = (file) => fs.readFileSync(join(build, file), 'utf8')
  for (const file of [
    'settings.json',
    'install.json',
    'remove.json',
    'install.nsi',
    'remove.nsi',
    'school.nsh',
    'school-directory.nsh',
    'school-files.nsh'
  ]) {
    inspect(file, read(file))
  }
  const cfg = JSON.parse(read('settings.json'))
  assert.equal(cfg.appId, product.appId)
  assert.equal(cfg.win.executableName, `${product.shortName}App`)
  assert.equal(cfg.nsis.shortcutName, '${productName}')
  assert.equal(cfg.nsis.createDesktopShortcut, 'always')
  assert.equal(cfg.nsis.perMachine, false)
  assert.equal(cfg.nsis.oneClick, false)
  assert.equal(cfg.nsis.runAfterFinish, false)
  assert.equal(cfg.nsis.allowElevation, false)
  assert.equal(cfg.nsis.deleteAppDataOnUninstall, false)
  assert.equal(`${cfg.publish.owner}/${cfg.publish.repo}`, product.repository)
  for (const section of ['install', 'remove']) {
    const { defines } = JSON.parse(read(`${section}.json`))
    assert.equal(defines.APP_ID, product.appId)
    assert.equal(defines.SHORTCUT_NAME, product.name)
    assert.notEqual(defines.SHORTCUT_NAME, '전북AI 에이전트')
    assert('HIDE_RUN_AFTER_FINISH' in defines)
    assert.equal(defines.UNINSTALL_APP_KEY, '31fb89e7-178a-52ca-9593-9469fc8aa736')
  }
  const file = fs.readFileSync(join(dist, artifact))
  const setup = decode(file, '설치 명령')
  const launches = checkLaunchPaths(setup)
  const nested = setup.blocks.filter(
    (b) => b.toString('ascii', 0, 2) === 'MZ' && b.includes(signature)
  )
  assert.equal(nested.length, 1)
  const remove = decode(nested[0], '제거 명령')
  for (const section of [setup, remove]) {
    assert(!/JeonbukAgent|전북AI 에이전트\.lnk/i.test(section.text))
  }
  assert(remove.text.includes(warning))
  assert(!/JeonbukClassroom02|jeonbuk-key\.bin|school-catalog\.json/i.test(remove.text))
  const app = setup.blocks.filter((b) =>
    b.subarray(0, 6).equals(Buffer.from('377abcaf271c', 'hex'))
  )
  assert.equal(app.length, 1)
  const { defines } = JSON.parse(read('install.json'))
  assert.equal(digest(app[0]).toUpperCase(), defines.APP_64_HASH)
  const update = load(fs.readFileSync(join(dist, 'latest.yml'), 'utf8'))
  assert.equal(update.version, product.version)
  assert.equal(update.files.length, 1)
  assert.equal(update.files[0].url, artifact)
  assert.equal(update.files[0].sha512, digest(file, 'base64'))
  assert.equal(update.files[0].size, file.length)
  const installed = load(fs.readFileSync(join(stage, 'resources/app-update.yml'), 'utf8'))
  assert.equal(installed.url, `https://github.com/${product.repository}/releases/latest/download`)
  assert(!fs.existsSync(join(stage, 'resources/elevate.exe')))
  const audit = join(output, 'audit')
  fs.mkdirSync(audit)
  for (const [name, section] of [
    ['install', setup],
    ['remove', remove]
  ]) {
    fs.writeFileSync(join(audit, `${name}.commands.bin`), section.commands)
    fs.writeFileSync(join(audit, `${name}.txt`), section.text.split('\0').join('\n'))
  }
  const result = {
    version: product.version,
    artifact,
    sha256: createHash('sha256').update(file).digest('hex'),
    bytes: file.length,
    installCommands: setup.count,
    launches,
    removeCommands: remove.count,
    forbidden: 0,
    keyWarning: true,
    updateHash: true,
    embeddedArchiveHash: true,
    executed: false
  }
  fs.writeFileSync(join(audit, 'verified.json'), JSON.stringify(result, null, 2))
  console.log(result)
}

if (require.main === module) {
  verify(...process.argv.slice(2).map((p) => resolve(p)))
}
module.exports = { inspect, decode, checkLaunchPaths }
