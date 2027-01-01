const https = require('node:https')
const { repository } = require('../../../shared/jeonbuk-product.json')
const feed = `https://github.com/${repository}/releases/latest/download`
const installer = `${repository.split('/')[1]}-setup.exe`

// Keep Electron's renderer network rules unchanged. Never forward cookies or the updater's staging ID.
function requestRelease(options, receive) {
  const { hostname, protocol, port, path, method, auth } = options
  const repoPath = `/${repository}/releases/`
  const allowed =
    hostname === 'github.com' &&
    path.startsWith(repoPath) &&
    /^(?:latest\/download|download\/v?\d+\.\d+\.\d+)\/(?:latest\.yml|jeonbuk-ai-agent-setup\.exe)$/.test(
      path.slice(repoPath.length).split('?')[0]
    )
  const asset =
    hostname === 'release-assets.githubusercontent.com' &&
    path.startsWith('/github-production-release-asset/')
  if (
    protocol !== 'https:' ||
    (port && Number(port) !== 443) ||
    auth ||
    (method && method !== 'GET') ||
    !(allowed || asset)
  ) {
    throw new Error('새 판을 받을 주소가 다릅니다.')
  }
  const req = https.request(
    { hostname, path, headers: { 'User-Agent': repository.split('/')[1] } },
    receive
  )
  req.setTimeout(30000, () => req.destroy(new Error('새 판을 받지 못했습니다.')))
  return req
}

function installedUpdate(directory) {
  let updater, publish, working, version
  let ready = false,
    busy = false,
    warned = false
  async function connect(send, hasWorkingAgents) {
    publish = send
    working = hasWorkingAgents
    if (updater) {
      return
    }
    try {
      const { NsisUpdater } = require('electron-updater')
      updater = new NsisUpdater()
      updater.logger = null
      updater.autoDownload = false
      updater.allowDowngrade = false
      updater.allowPrerelease = false
      updater.autoInstallOnAppQuit = false
      updater.disableDifferentialDownload = true
      updater.disableWebInstaller = true
      updater.installDirectory = directory
      updater.httpExecutor.createRequest = requestRelease
      updater.setFeedURL({ provider: 'generic', url: feed })
      updater.on('download-progress', ({ percent }) =>
        publish({ state: 'downloading', percent: Math.floor(percent), version })
      )
      const check = await updater.checkForUpdates()
      const info = check?.updateInfo
      if (
        !check?.isUpdateAvailable ||
        !/^\d+\.\d+\.\d+$/.test(info.version) ||
        info.packages ||
        info.files?.length !== 1 ||
        info.files[0].url !== installer ||
        info.files[0].isAdminRightsRequired ||
        !/^[a-zA-Z0-9+/]{86}==$/.test(info.files[0].sha512)
      ) {
        return
      }
      version = info.version
      publish({ state: 'available', version, changelog: null })
    } catch {
      // Offline startup is silent.
    }
  }
  function downloaded() {
    warned = working()
    publish({ state: 'downloaded', version, automaticInstallHeld: warned })
  }
  async function download() {
    if (!version || busy || ready) {
      return
    }
    busy = true
    publish({ state: 'downloading', version, percent: 0 })
    try {
      await updater.downloadUpdate()
      ready = true
      downloaded()
    } catch {
      publish({
        state: 'error',
        version,
        failurePhase: 'download',
        userInitiated: true,
        message: '새 판을 받거나 확인하지 못했습니다. 쓰던 판을 그대로 유지합니다.'
      })
    } finally {
      busy = false
    }
  }
  function install() {
    if (!ready || busy) {
      return { accepted: false, reason: 'busy' }
    }
    if (!warned && working()) {
      downloaded()
      return { accepted: false, reason: 'busy' }
    }
    busy = true
    publish({ state: 'downloaded', version, installing: true })
    setImmediate(() => updater.quitAndInstall(true, true))
    return { accepted: true }
  }
  return { connect, download, install }
}
module.exports = { installedUpdate, requestRelease }
