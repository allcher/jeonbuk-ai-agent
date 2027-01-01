const assert = require('node:assert/strict')
const fs = require('node:fs')
const { basename, dirname, join, relative, resolve } = require('node:path')
const child = require('node:child_process')
const { load, dump } = require('js-yaml')
const { createRequire } = require('node:module')
const product = require('../../../../src/shared/jeonbuk-product.json')
const { validate } = require('./product.cjs')

const [stage, output] = process.argv.slice(2).map((p) => resolve(p))
assert(process.platform === 'win32' && process.env.ORCA_BACKGROUND_LAUNCH === '1')
assert(stage && output && !fs.existsSync(output) && fs.realpathSync.native(stage) === stage)
const meta = JSON.parse(fs.readFileSync(join(stage, 'resources/app/package.json'), 'utf8'))
validate(meta)
const binary = `${product.shortName}App`
assert(
  meta.main === 'installed.cjs' &&
    meta.version === product.version &&
    meta.productName === product.name
)
assert(fs.existsSync(join(stage, `${binary}.exe`)))
assert(!fs.existsSync(join(stage, 'resources/elevate.exe')))
assert.equal(product.repository, 'allcher/jeonbuk-ai-agent')
const [owner, repo] = product.repository.split('/')
const project = join(output, 'build')
const dist = join(output, 'dist')
const save = (file, body) => fs.writeFileSync(join(project, file), body, { flag: 'wx' })
const write = (file, obj) => save(file, JSON.stringify(obj, null, 2))
const read = (file) => fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
const { ELECTRON_BUILDER_NSIS_DIR: nsis, ELECTRON_BUILDER_7ZIP_PATH: zip } = process.env
assert(nsis && zip)
const compiler = join(nsis, 'Bin', 'makensis.exe')
for (const tool of [zip, compiler]) {
  assert(fs.statSync(tool).isFile())
}
process.env.ELECTRON_BUILDER_NSIS_RESOURCES_DIR = nsis
process.env.CSC_IDENTITY_AUTO_DISCOVERY = 'false'
process.env.ELECTRON_BUILDER_COMPRESSION_LEVEL = '5'

// Neither a temporary installer nor an uninstaller may run on the build machine.
for (const key of ['spawn', 'spawnSync', 'execFile', 'execFileSync']) {
  const run = child[key]
  child[key] = function (file, args, ...rest) {
    const path = resolve(file).toLowerCase()
    assert(
      [compiler, zip].some((tool) => tool.toLowerCase() === path),
      `묶기 도구 외 실행 금지: ${basename(file)}`
    )
    if (path === zip.toLowerCase() && args.includes('a') && !args.includes('-mmt=2')) {
      args = [...args, '-mmt=2']
    }
    return run.call(this, file, args, ...rest)
  }
}
const { build, Platform, Arch } = require('electron-builder')
const builder = createRequire(require.resolve('electron-builder'))
assert.equal(builder('app-builder-lib/package.json').version, '26.15.3')
const { NsisTarget } = builder('app-builder-lib/out/targets/nsis/NsisTarget.js')
const { nsisTemplatesDir, UninstallerReader } = builder(
  'app-builder-lib/out/targets/nsis/nsisUtil.js'
)
const original = require('../../../electron-builder.config.cjs')
const nsisText = (name) => read(join(nsisTemplatesDir, name))
const icon = join(stage, 'classroom.ico')
const config = {
  extends: null,
  appId: product.appId,
  productName: product.name,
  electronVersion: require('electron/package.json').version,
  directories: { output: dist, buildResources: project },
  npmRebuild: false,
  win: {
    target: 'nsis',
    icon,
    executableName: binary,
    signAndEditExecutable: false,
    verifyUpdateCodeSignature: false
  },
  nsis: {
    ...original.nsis,
    include: join(project, 'school.nsh'),
    artifactName: `${repo}-setup.exe`,
    installerIcon: icon,
    uninstallerIcon: icon,
    perMachine: false,
    runAfterFinish: false,
    allowElevation: false,
    packElevateHelper: false,
    deleteAppDataOnUninstall: false,
    differentialPackage: false,
    installerLanguages: ['ko_KR'],
    multiLanguageInstaller: true
  },
  publish: { provider: 'github', owner, repo, releaseType: 'draft' }
}

const uninstaller = nsisText('uninstaller.nsh')
  .replace(/Function un\.atomicRMDir[^]*?(?=!ifndef UNINSTALL_SECTION_NAME)/, '')
  .replace(/  Var \/GLOBAL isDeleteAppData[^]*?(?=  DeleteRegKey SHELL_CONTEXT)/, '')
assert(!uninstaller.includes('isDeleteAppData'))
const script = nsisText('installer.nsi').replace('!include "uninstaller.nsh"', () => uninstaller)
assert(script.includes('customRemoveFiles'))
// In place of the builder's Windows path that launches the intermediate EXE, use its offline reader.
NsisTarget.prototype.computeScriptAndSignUninstaller = async function (
  defines,
  commands,
  file,
  header,
  archs
) {
  const dest = join(project, 'uninstaller.bin')
  defines.BUILD_UNINSTALLER = null
  defines.UNINSTALLER_OUT_FILE = dest
  await this.executeMakensis(
    defines,
    commands,
    header + (await this.computeFinalScript(script, false, archs))
  )
  await UninstallerReader.exec(file, dest)
  delete defines.BUILD_UNINSTALLER
  return { script, isCustomScript: false }
}
const compile = NsisTarget.prototype.executeMakensis
NsisTarget.prototype.executeMakensis = async function (defines, commands, source, options) {
  const id = 'BUILD_UNINSTALLER' in defines ? 'remove' : 'install'
  // NSIS 3.12 loads its bundled Plugins directory before the builder adds the same path again.
  source = source.replace(/^!addplugindir \/x86-unicode "([^"]+)"\r?$/gim, (line, dir) =>
    resolve(dir).toLowerCase() === join(nsis, 'Plugins', 'x86-unicode').toLowerCase() ? '' : line
  )
  assert.equal(defines.APP_ID, product.appId)
  assert.equal(defines.PRODUCT_FILENAME, binary)
  assert.equal(defines.APP_FILENAME, binary)
  assert.equal(defines.SHORTCUT_NAME, product.name)
  assert.notEqual(defines.SHORTCUT_NAME, '전북AI 에이전트')
  assert('HIDE_RUN_AFTER_FINISH' in defines)
  assert.equal(defines.APP_GUID, '31fb89e7-178a-52ca-9593-9469fc8aa736')
  assert(
    ![
      'ONE_CLICK',
      'INSTALL_MODE_PER_ALL_USERS',
      'MULTIUSER_INSTALLMODE_ALLOW_ELEVATION',
      'DELETE_APP_DATA_ON_UNINSTALL'
    ].some((k) => k in defines)
  )
  write(`${id}.json`, { defines, commands })
  save(`${id}.nsi`, source)
  return compile.call(this, defines, commands, source, options)
}

async function main() {
  fs.mkdirSync(output)
  fs.mkdirSync(project)
  write('package.json', {
    name: meta.name,
    productName: product.name,
    version: product.version,
    description: product.name,
    author: product.shortName,
    main: meta.main
  })
  write('settings.json', config)
  const directory = read(join(dirname(original.nsis.include), 'orca-install-directory.nsh'))
    .split('!macro customFinishPage')[0]
    .replace(/^\s*;.*$/gm, '')
    .replaceAll('ORCA_', 'SCHOOL_')
    .replaceAll('orca', 'school')
    .replaceAll('Orca', 'School')
    .replace("This folder's path is too long for ${PRODUCT_NAME}.", '폴더 경로가 너무 깁니다.')
    .replace(
      '${PRODUCT_NAME} cannot use a folder with a semicolon in its path.',
      '폴더 경로에 쌍반점이 있습니다.'
    )
    .replaceAll('${PRODUCT_NAME} cannot write to this folder.', '이 폴더에는 저장할 수 없습니다.')
    .replace('Choose another one.', '다른 폴더를 골라 주세요.')
  assert(directory.includes('!macro SCHOOL_INIT_INSTALL_DIRECTORY'))
  assert(!/customFinishPage|MUI_FINISHPAGE_RUN|FOLLOW_MOVED_INSTALL/i.test(directory))
  save('school-directory.nsh', `\ufeff${directory}`)
  save('school.nsh', `\ufeff${read(join(__dirname, 'installed.nsh'))}`)
  const cfg = join(stage, 'resources/app-update.yml')
  fs.writeFileSync(
    cfg,
    JSON.stringify({
      provider: 'generic',
      url: `https://github.com/${product.repository}/releases/latest/download`,
      updaterCacheDirName: `${meta.name}-updater`
    }),
    { flag: 'wx' }
  )
  const dirs = [],
    files = []
  for (const entry of fs.readdirSync(stage, { recursive: true, withFileTypes: true })) {
    assert(!entry.isSymbolicLink() && (entry.isFile() || entry.isDirectory()))
    const path = relative(stage, join(entry.parentPath, entry.name))
    assert(!/[$"\r\n]/.test(path))
    if (entry.isFile()) {
      files.push(path)
    } else {
      dirs.push(path)
    }
  }
  const list = ['', ...dirs].map(
    (dir) => `Push "$INSTDIR${dir ? `\\${dir}` : ''}"\nCall un.schoolCheckDirectory`
  )
  for (const file of [...files, 'uninstallerIcon.ico']) {
    list.push(`Delete "$INSTDIR\\${file}"`)
  }
  for (const dir of dirs.sort((a, b) => b.length - a.length)) {
    list.push(`RMDir "$INSTDIR\\${dir}"`)
  }
  save('school-files.nsh', `\ufeff${list.join('\n')}`)
  await build({
    projectDir: project,
    config,
    targets: Platform.WINDOWS.createTarget('nsis', Arch.x64),
    prepackaged: stage,
    publish: 'never'
  })
  // The builder omits the size for full downloads without a block map.
  const manifest = join(dist, 'latest.yml')
  const update = load(read(manifest))
  assert.equal(update.files.length, 1)
  assert.equal(update.files[0].url, config.nsis.artifactName)
  update.files[0].size ??= fs.statSync(join(dist, config.nsis.artifactName)).size
  fs.writeFileSync(manifest, dump(update, { lineWidth: -1 }))
  console.log('설치와 제거를 실행하지 않고 묶었습니다.', files.length)
}
main().catch((err) => {
  console.error(err)
  process.exit(1)
})
