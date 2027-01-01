import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, lstatSync, realpathSync, unlinkSync } from 'node:fs'
import { open, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parseFragment } from 'parse5'

function versionNumber(value) {
  if (typeof value !== 'string' || !/^v?\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(value)) {
    return
  }
  return value
    .replace(/^v/, '')
    .split('.')
    .reduce((n, part) => n * 10000 + Number(part), 0)
}

function plainText(node) {
  if (node.nodeName === '#text') {
    return node.value
  }
  if (['script', 'style', 'svg', 'template', 'iframe'].includes(node.tagName)) {
    return ''
  }
  const text = node.childNodes?.map(plainText).join('') ?? ''
  return ['p', 'li', 'div', 'br'].includes(node.tagName) ? `${text}\n` : text
}

function changelog(body) {
  if (typeof body !== 'string' || !body.trim()) {
    return null
  }
  const lines = []
  for (const line of plainText(parseFragment(body.slice(0, 8192))).split(/\r?\n/)) {
    const text = line
      .replace(/(!?)\[([^[\]]*)\](?:\((?:[^()]|\([^()]*\))*\)|\[[^\]]*\])/g, (_, image, label) =>
        image ? '' : label
      )
      .replace(
        /(?:[a-z][\w+.-]{0,24}:\/\/|mailto:|www\.|\b(?:[\w.+-]+@)?(?:[\w-]+\.)+[a-z]{2,}\b)\S*/giu,
        ''
      )
      .replace(/^[\s>#*+-]*(?:\d+[.)]\s+)?(?:\[[ xX]\]\s*)?/u, '')
      .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
      .replace(/[<>`*_~#[\]]/gu, '')
      .replace(/\s+/gu, ' ')
      .trim()
    const short = Array.from(text).slice(0, 80).join('').trim()
    if (/[가-힣]/u.test(short)) {
      lines.push(short)
      if (lines.length === 2) {
        break
      }
    }
  }
  const [title, description = ''] = lines
  return title
    ? { release: { title, description, releaseNotesUrl: '' }, releasesBehind: null }
    : null
}

function release(data, current) {
  const next = versionNumber(data.tag_name)
  if (data.draft || data.prerelease || !(next > versionNumber(current))) {
    return
  }
  const file = data.assets.find((a) => a.name === 'jeonbuk-ai-agent.exe')
  if (
    !file ||
    file.state !== 'uploaded' ||
    !Number.isSafeInteger(file.id) ||
    file.id <= 0 ||
    !Number.isSafeInteger(file.size) ||
    file.size <= 0 ||
    file.size > 2 ** 31 ||
    !/^sha256:[0-9a-f]{64}$/i.test(file.digest)
  ) {
    return
  }
  return {
    version: data.tag_name.replace(/^v/, ''),
    changelog: changelog(data.body),
    id: file.id,
    size: file.size,
    digest: file.digest.slice(7).toLowerCase()
  }
}

export async function checksum(file) {
  const stat = lstatSync(file)
  if (!stat.isFile() || stat.nlink !== 1 || realpathSync.native(file) !== file) {
    throw new Error('실행 파일 위치가 달라졌습니다.')
  }
  const sha = createHash('sha256')
  for await (const chunk of createReadStream(file)) {
    sha.update(chunk)
  }
  return sha.digest('hex')
}

async function save(response, dest, offer, progress) {
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel()
    throw new Error('새 판을 받지 못했습니다.')
  }
  const sha = createHash('sha256')
  const file = await open(dest, 'wx')
  let received = 0
  let percent = 0
  try {
    for await (const chunk of response.body) {
      received += chunk.length
      if (received > offer.size) {
        throw new Error('파일 크기가 다릅니다.')
      }
      sha.update(chunk)
      await file.writeFile(chunk)
      const next = Math.floor((received * 100) / offer.size)
      if (percent !== next) {
        percent = next
        progress(percent)
      }
    }
    if (received !== offer.size || sha.digest('hex') !== offer.digest) {
      throw new Error('받은 파일의 내용이 다릅니다.')
    }
    await file.sync()
  } catch (error) {
    await file.close()
    await unlink(dest).catch(() => {})
    throw error
  }
  await file.close()
}

export function portableUpdate({ app, launcher, workroom, env, node, version, request }) {
  if (
    !launcher ||
    !workroom ||
    !/\.exe$/i.test(launcher) ||
    join(dirname(launcher), '작업실') !== workroom ||
    realpathSync.native(launcher) !== launcher
  ) {
    return
  }
  const initial = lstatSync(launcher)
  let offer
  let send
  let working
  let downloading = false
  let ready
  let restarting = false
  let warned = false

  async function connect(publish, hasWorkingAgents) {
    working = hasWorkingAgents
    if (send) {
      send = publish
      return
    }
    send = publish
    try {
      const response = await request(undefined, AbortSignal.timeout(10000))
      if (response.status !== 200) {
        await response.body?.cancel()
        return
      }
      offer = release(await response.json(), version)
      if (offer) {
        send({ state: 'available', version: offer.version, changelog: offer.changelog })
      }
    } catch {
      // A startup check must never interrupt offline work.
    }
  }

  function downloaded() {
    warned = working()
    send({
      state: 'downloaded',
      version: offer.version,
      ...(warned ? { automaticInstallHeld: true } : {})
    })
  }

  async function download() {
    if (!offer || downloading || ready) {
      return
    }
    downloading = true
    const progress = (percent) => send({ state: 'downloading', version: offer.version, percent })
    progress(0)
    try {
      const now = lstatSync(launcher)
      if (now.ino !== initial.ino || now.mtimeMs !== initial.mtimeMs || now.size !== initial.size) {
        throw new Error('실행 파일이 바뀌었습니다.')
      }
      const original = await checksum(launcher)
      const dest = join(dirname(launcher), `.jbai-${randomUUID()}.part`)
      const response = await request(offer.id, AbortSignal.timeout(15 * 60 * 1000))
      await save(response, dest, offer, progress)
      ready = { dest, original }
      downloaded()
    } catch {
      send({
        state: 'error',
        version: offer.version,
        failurePhase: 'download',
        userInitiated: true,
        message: '새 판을 받거나 확인하지 못했습니다. 쓰던 판을 그대로 유지합니다.'
      })
    } finally {
      downloading = false
    }
  }

  function install() {
    if (!ready || restarting) {
      return { accepted: false, reason: 'busy' }
    }
    if (!warned && working()) {
      downloaded()
      return { accepted: false, reason: 'busy' }
    }
    restarting = true
    send({ state: 'downloaded', version: offer.version, installing: true })
    void startHelper()
    return { accepted: true }
  }

  function launch(file, args, childEnv, waitForReady) {
    return new Promise((resolve, reject) => {
      // Windows closes non-detached children together with their parent's process job.
      const child = spawn(file, args, {
        env: childEnv,
        cwd: dirname(file),
        detached: true,
        windowsHide: true,
        stdio: waitForReady ? ['ignore', 'ignore', 'ignore', 'ipc'] : 'ignore'
      })
      child.once('error', reject)
      child.once('exit', () => reject(new Error('다시 켜기를 준비하지 못했습니다.')))
      child.once(waitForReady ? 'message' : 'spawn', () => {
        child.unref()
        resolve()
      })
    })
  }

  async function startHelper() {
    const pid = String(process.pid)
    try {
      const script = fileURLToPath(new URL('./swap.mjs', import.meta.url))
      await launch(
        node,
        [script, pid, launcher, ready.dest, ready.original, offer.digest],
        env,
        true
      )
    } catch {
      try {
        if ((await checksum(launcher)) !== ready.original) {
          throw new Error('실행 파일이 바뀌었습니다.')
        }
        await launch(launcher, [], { ...env, JBAI_RECOVER_AFTER: pid }, false)
        await unlink(ready.dest).catch(() => {})
      } catch {
        restarting = false
        await unlink(ready.dest).catch(() => {})
        ready = undefined
        send({
          state: 'error',
          version: offer.version,
          failurePhase: 'install',
          userInitiated: true,
          message: '새 판으로 바꾸지 못했습니다. 쓰던 판에서 계속 작업해 주세요.'
        })
        return
      }
    }
    app.quit()
  }
  app.once('quit', () => {
    if (ready && !restarting) {
      try {
        unlinkSync(ready.dest)
      } catch {
        /* Never remove another file. */
      }
    }
  })
  return { connect, download, install }
}
