import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import product from './product.cjs'

const [folder, output, sevenZip, makensis] = process.argv.slice(2).map((v) => resolve(v))
const run = (file, args, cwd) =>
  execFileSync(file, args, { cwd, windowsHide: true, timeout: 480000, stdio: 'inherit' })
const hash = (buf) => createHash('sha256').update(buf).digest('hex')
const list = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath.slice(dir.length + 1), e.name))
    .sort()
assert.equal(process.platform, 'win32')
assert(!existsSync(output))
const info = JSON.parse(readFileSync(join(folder, 'resources/app/package.json'), 'utf8'))
product.validate(info)
assert(existsSync(join(folder, `${info.shortName}.exe`)))
mkdirSync(output, { recursive: true })
product.prepareInstaller(output, info)
copyFileSync(join(folder, 'classroom.ico'), join(output, 'classroom.ico'))
const before = list(folder)
const dirs = new Set()
const deletes = []
for (const p of before) {
  assert(!p.includes('$') && !p.includes('"'))
  deletes.push(`Delete "$INSTDIR\\${p}"`)
  for (let d = dirname(p); d !== '.'; d = dirname(d)) {
    dirs.add(d)
  }
}
for (const d of [...dirs].sort((a, b) => b.length - a.length)) {
  deletes.push(`RMDir "$INSTDIR\\${d}"`)
}
writeFileSync(join(output, 'files.nsh'), `\ufeff${deletes.join('\r\n')}`)
if (process.argv[4] === '--prepare-only') {
  process.exit(0)
}
const archive = join(output, 'classroom.7z')
run(
  sevenZip,
  ['a', '-t7z', '-mx=5', '-m0=lzma:d=32m', '-mmt=2', '-ms=on', '-bd', archive, '.\\*'],
  folder
)
run(makensis, ['/V2', '/INPUTCHARSET', 'UTF8', 'installer.nsi'], output)
const installer = join(output, `${info.fileName ?? info.productName} 설치.exe`)
const exe = readFileSync(installer)
const payload = readFileSync(archive)
const start = exe.indexOf(payload.subarray(0, 48))
assert(start > 0)
const part = exe.subarray(start, start + payload.length)
assert.equal(hash(part), hash(payload))
const extract = join(output, 'from-installer.7z')
const app = join(output, 'extracted')
writeFileSync(extract, part)
run(sevenZip, ['x', '-bd', extract, `-o${app}`], output)
const after = list(app)
assert.deepEqual(after, before)
const hashes = {}
for (const name of before) {
  const src = hash(readFileSync(join(folder, name)))
  assert.equal(src, hash(readFileSync(join(app, name))), name)
  hashes[name] = src
}
writeFileSync(join(output, 'hashes.json'), JSON.stringify(hashes, null, 2))
const report = {
  installer: hash(exe),
  bytes: exe.length,
  embedded: hash(part),
  files: before.length,
  changed: 0
}
writeFileSync(join(output, 'verified.json'), JSON.stringify(report, null, 2))
console.log(report)
