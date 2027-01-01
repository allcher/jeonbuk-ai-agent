const fs = require('node:fs')
const path = require('node:path')
const { createRequire } = require('node:module')
const resedit = createRequire(require.resolve('electron-builder'))('resedit')
const { join, dirname, basename } = path
const root = process.cwd()
const [target, nodeLicense] = process.argv.slice(2)
if (process.platform !== 'win32' || !path.isAbsolute(target) || fs.existsSync(target)) {
  throw new Error('새 Windows 배포 폴더를 지정하세요.')
}
const res = join(target, 'resources')
const app = join(res, 'app')
const {
  name: productName,
  fileName,
  version,
  shortName
} = require('../../../../src/shared/jeonbuk-product.json')
const { validate, writeGuides } = require('./product.cjs')
validate({ productName, fileName, shortName, version })
const installed = process.argv[4] === '--installed'
const binary = `${shortName}${installed ? 'App' : ''}.exe`
// Retain just the filenames in local CodeView and conpty assertion diagnostics.
function localDebugPaths(file) {
  const bytes = fs.readFileSync(file)
  const local = Buffer.from(root + path.sep)
  const wide = Buffer.from(root + path.sep, 'utf16le')
  const assertion = bytes.indexOf(wide)
  let start = bytes.indexOf(local)
  if (start === -1 && assertion === -1) {
    return
  }
  if (assertion !== -1) {
    const end = bytes.indexOf('\\conpty.cc\0', assertion, 'utf16le')
    if (
      !file.includes('node-pty') ||
      end === -1 ||
      bytes.readUInt16LE(assertion - 2) !== 0 ||
      bytes.toString('utf16le', assertion, end).includes('\0')
    ) {
      throw new Error('기본 모듈의 진단용 파일 경로를 확인하세요.')
    }
    bytes.fill(0, assertion, end + Buffer.byteLength('\\conpty.cc', 'utf16le'))
    bytes.write('conpty.cc', assertion, 'utf16le')
  }
  while (start !== -1) {
    const end = bytes.indexOf(0, start)
    const symbol = bytes.toString('utf8', start, end)
    if (
      end < start ||
      bytes.toString('ascii', start - 24, start - 20) !== 'RSDS' ||
      !symbol.endsWith('.pdb')
    ) {
      throw new Error('기본 모듈에 빌드 경로가 있습니다. 기호 파일의 위치를 확인하세요.')
    }
    bytes.fill(0, start, end)
    bytes.write(basename(symbol), start)
    start = bytes.indexOf(local, end)
  }
  fs.writeFileSync(file, bytes)
}
const copy = (source, dest) => {
  fs.mkdirSync(dirname(dest), { recursive: true })
  fs.copyFileSync(source, dest)
  if (dest.endsWith('.node')) {
    localDebugPaths(dest)
  }
}
function tree(source, dest, allow) {
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const src = join(source, entry.name),
      out = join(dest, entry.name)
    if (entry.isSymbolicLink() || !allow(entry, src)) {
      continue
    }
    if (entry.isDirectory()) {
      tree(src, out, allow)
    } else if (entry.isFile()) {
      copy(src, out)
    }
  }
}
const dist = join(root, 'node_modules/electron/dist')
tree(
  dist,
  target,
  (f, s) =>
    !['electron.exe', 'default_app.asar'].includes(f.name) &&
    (basename(dirname(s)) !== 'locales' || ['ko.pak', 'en-US.pak'].includes(f.name))
)
const icon = fs.readFileSync(join(root, 'resources', 'build', 'icon.ico'))
fs.writeFileSync(join(target, 'classroom.ico'), icon)
const exe = resedit.NtExecutable.from(fs.readFileSync(join(dist, 'electron.exe')), {
  ignoreCert: true
})
const resources = resedit.NtExecutableResource.from(exe)
const icons = resedit.Data.IconFile.from(icon).icons.map((item) => item.data)
for (const group of resedit.Resource.IconGroupEntry.fromEntries(resources.entries)) {
  resedit.Resource.IconGroupEntry.replaceIconsForResource(
    resources.entries,
    group.id,
    group.lang,
    icons
  )
}
const info = resedit.Resource.VersionInfo.fromEntries(resources.entries)[0]
const numbers = version.split('.').map(Number)
info.setFileVersion(...numbers, 0, 1033)
info.setProductVersion(...numbers, 0, 1033)
info.setStringValues(
  { lang: 1033, codepage: 1200 },
  {
    FileDescription: productName,
    ProductName: productName,
    CompanyName: 'Jeonbuk AI Classroom',
    InternalName: shortName,
    OriginalFilename: binary
  }
)
info.outputToResourceEntries(resources.entries)
resources.outputResource(exe)
fs.writeFileSync(join(target, binary), Buffer.from(exe.generate()))
copy(join(__dirname, 'entry.cjs'), join(app, 'entry.cjs'))
fs.writeFileSync(
  join(app, 'package.json'),
  JSON.stringify({
    name: 'jeonbuk-classroom-02',
    productName,
    fileName,
    shortName,
    version,
    main: installed ? 'installed.cjs' : 'entry.cjs',
    private: true
  })
)
// Vite's build manifest includes local source paths. The desktop opens index.html directly.
const rendererManifest = join(root, 'out', 'renderer', '.vite', 'manifest.json')
const keep = (entry, file) =>
  file !== rendererManifest &&
  !/(?:\.map|\.tsbuildinfo|\.d\.ts|\.test\.js|\.log|\.pdb)$/i.test(entry.name) &&
  !['__tests__', '__fixtures__', 'test-results', '.cache', '.git'].includes(entry.name) &&
  !entry.name.startsWith('.env')
for (const part of ['main', 'preload', 'renderer', 'cli', 'shared']) {
  tree(join(root, 'out', part), join(app, 'out', part), keep)
}
copy('out/package.json', join(app, 'out/package.json'))
const indexHtml = join(app, 'out/renderer/index.html')
fs.writeFileSync(
  indexHtml,
  fs.readFileSync(indexHtml, 'utf8').replace('<title>Orca</title>', `<title>${productName}</title>`)
)
copy('src/shared/jeonbuk-scenes.json', join(res, 'src/shared/jeonbuk-scenes.json'))
copy('src/shared/jeonbuk-product.json', join(res, 'src/shared/jeonbuk-product.json'))
for (const file of ['portable.mjs', 'swap.mjs']) {
  copy(join('src/main/updater/jeonbuk', file), join(res, 'src/main/updater/jeonbuk', file))
}
for (const asset of ['icon.png', 'app-icons/orca-blue.png', 'app-icons/orca-watercolor.png']) {
  copy(join('resources', asset), join(app, 'resources', asset))
}
copy('LICENSE', join(res, 'Orca-LICENSE'))
const pdf = require('../resources.cjs').find((item) => item.to === 'node_modules/pdfjs-dist')
for (const pattern of pdf.filter) {
  if (pattern.endsWith('/**/*')) {
    const dir = pattern.slice(0, -5)
    tree(join(pdf.from, dir), join(res, pdf.to, dir), () => true)
  } else {
    copy(join(pdf.from, pattern), join(res, pdf.to, pattern))
  }
}
tree(
  'src/main/jeonbuk',
  join(res, 'src/main/jeonbuk'),
  (f, file) =>
    ['vendor', 'standards', 'sitecustomize.py', 'node-limits.cjs'].includes(f.name) ||
    f.name.endsWith('.mjs') ||
    (basename(dirname(file)) === 'standards' && f.name.endsWith('.json'))
)
const bin = join(res, 'school-bin')
const oc = join(process.env.APPDATA, 'npm/node_modules/opencode-ai')
copy(join(oc, 'bin/opencode.exe'), join(bin, 'opencode.exe'))
copy(join(oc, 'LICENSE'), join(bin, 'OpenCode-LICENSE'))
copy(process.execPath, join(bin, 'node.exe'))
copy(nodeLicense, join(bin, 'Node-LICENSE'))
const included = new Map()
function dep(name, from, parent = res) {
  const paths = createRequire(join(from, 'package.json')).resolve.paths(name)
  const dir = paths
    ?.map((folder) => join(folder, name))
    .find((folder) => fs.existsSync(join(folder, 'package.json')))
  if (!dir) {
    throw new Error(name)
  }
  const src = fs.realpathSync(dir)
  const pkg = JSON.parse(fs.readFileSync(join(src, 'package.json'), 'utf8'))
  const top = join(res, 'node_modules', name)
  if (included.get(top) === pkg.version) {
    return
  }
  const dest = included.has(top) ? join(parent, 'node_modules', name) : top
  if (included.has(dest)) {
    throw new Error(`중복 모듈 버전을 확인하세요. ${name}`)
  }
  included.set(dest, pkg.version)
  tree(src, dest, (e, file) => {
    if (
      !keep(e) ||
      [
        'test',
        'tests',
        '__mocks__',
        'node_modules',
        'examples',
        'example',
        'bench',
        'scripts',
        'docs',
        'obj',
        'Debug',
        'vendor',
        '.github'
      ].includes(e.name)
    ) {
      return false
    }
    if (e.isDirectory()) {
      return true
    }
    return (
      /(?:\.(?:js|cjs|mjs|json|wasm|node|exe|dll|txt|dat)|license(?:\..*)?|notice(?:\..*)?|copying)$/i.test(
        e.name
      ) || file.includes('notices')
    )
  })
  for (const other of Object.keys(pkg.dependencies ?? {})) {
    if (other !== 'node-addon-api') {
      dep(other, src, dest)
    }
  }
  if (name === '@parcel/watcher') {
    dep('@parcel/watcher-win32-x64', src, dest)
  }
}
for (const name of [
  '@orca/windows-security',
  '@orca/windows-notifications',
  '@orca/windows-power',
  '@orca/windows-registry',
  '@vscode/windows-process-tree',
  '@orca/process-host',
  '@rhwp/core',
  '@parcel/watcher',
  'parse5',
  'fflate',
  'sax',
  'iconv-lite',
  'zod',
  '@anthropic-ai/claude-agent-sdk',
  'node-pty',
  'ws',
  'undici',
  'jsonc-parser',
  'i18next',
  'yaml',
  'opencc-js',
  'tweetnacl',
  'ssh2',
  'smol-toml'
]) {
  dep(name, root)
}
if (installed) {
  copy(join(__dirname, 'installed.cjs'), join(app, 'installed.cjs'))
  copy(
    'src/main/updater/jeonbuk/installed.cjs',
    join(res, 'src/main/updater/jeonbuk/installed.cjs')
  )
  dep('electron-updater', root)
} else {
  writeGuides(target, { productName, fileName, shortName, version })
}
console.log(version, included.size)
