import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pythonDirectory } from './script-runtime.mjs'

export function readSchoolMode(profile) {
  try {
    const file = join(profile, 'school-mode.json')
    const info = lstatSync(file)
    if (info.isFile() && info.nlink === 1 && info.size <= 256) {
      const saved = JSON.parse(readFileSync(file, 'utf8'))
      if (saved?.mode === 'orca' && Object.keys(saved).length === 1) {
        return 'orca'
      }
    }
  } catch {
    // Missing or damaged settings never grant extra access.
  }
  return 'teacher'
}

export function desktopPath(first, inherited, mode) {
  const paths = new Set(first)
  if (mode === 'teacher') {
    const python = pythonDirectory(inherited)
    if (python) {
      paths.add(python)
    }
  }
  if (mode === 'orca') {
    for (const segment of (inherited ?? '').split(';')) {
      const dir = segment.trim().replace(/^"|"$/g, '')
      if (
        /^[a-z]:[\\/]/i.test(dir) &&
        !/[\\/]orca(?:-dev)?[\\/](?:resources[\\/])?bin[\\/]?$/i.test(dir)
      ) {
        paths.add(dir)
      }
    }
  }
  return [...paths].join(';')
}

const serviceDomains = ['onorca.dev', 'orca.dev']

// Only the main process receives this closure. Chromium and ordinary fetch stay restricted.
function releases(send) {
  const repo = 'https://api.github.com/repos/allcher/jeonbuk-ai-agent/releases'
  return async (id, signal) => {
    const file = id !== undefined
    if (file && !(Number.isSafeInteger(id) && id > 0)) {
      throw new Error('받을 파일을 확인할 수 없습니다.')
    }
    const options = {
      signal,
      redirect: 'manual',
      credentials: 'omit',
      headers: {
        'User-Agent': 'jeonbuk-ai-agent',
        Accept: file ? 'application/octet-stream' : 'application/vnd.github+json'
      }
    }
    const result = await send(file ? `${repo}/assets/${id}` : `${repo}/latest`, options)
    if (!file || result.status !== 302) {
      return result
    }
    await result.body?.cancel()
    const url = new URL(result.headers.get('location'))
    if (
      url.origin !== 'https://release-assets.githubusercontent.com' ||
      url.username ||
      url.password ||
      !url.pathname.startsWith('/github-production-release-asset/')
    ) {
      throw new Error('새 판을 받을 주소가 다릅니다.')
    }
    return send(url.href, options)
  }
}

export function configureSchoolNetwork(app, mode) {
  const local = ['127.0.0.1', 'localhost', '[::1]']
  const native = mode === 'orca'
  const blocked = serviceDomains.flatMap((host) => [
    `MAP ${host} ~NOTFOUND`,
    `MAP *.${host} ~NOTFOUND`
  ])
  app.commandLine.appendSwitch(
    'host-resolver-rules',
    native
      ? blocked.join(', ')
      : 'MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1, EXCLUDE api.baze.co, EXCLUDE ai.jbe.go.kr'
  )
  const send = globalThis.fetch
  globalThis.fetch = (input, options) => {
    const url = new URL(typeof input === 'string' ? input : (input.url ?? input.href))
    const host = url.hostname.replace(/\.$/, '')
    if (local.includes(host)) {
      return send(input, native ? options : { ...options, redirect: 'error' })
    }
    if (['https://api.baze.co', 'https://ai.jbe.go.kr'].includes(url.origin)) {
      return send(input, { ...options, redirect: 'error' })
    }
    if (
      !native ||
      serviceDomains.some((domain) => host === domain || host.endsWith(`.${domain}`))
    ) {
      return Promise.reject(new Error('이 서비스에는 연결하지 않습니다.'))
    }
    return send(input, options)
  }
  return releases(send)
}
