import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { accountMessages, jeonbuk, type JeonbukCredits, type CreditReading } from '#shared/jeonbuk'
import { setTimeout as delay } from 'node:timers/promises'
import { creditMeter } from './jeonbuk/credit-meter.mjs'
import { createModelMenu } from './jeonbuk/model-menu.mjs'
import type { guardedSafeStorage } from './host/safe-storage-availability'

type KeyStorage = Pick<
  typeof guardedSafeStorage,
  'encryptString' | 'decryptString' | 'isEncryptionAvailable'
>
let vault: { path: string; storage: KeyStorage } | undefined
let locked = true
let life = new AbortController()
let queue = Promise.resolve()
type AccountHooks = {
  notify: (state: JeonbukCredits) => void
  stop: () => Promise<void>
  meter?: (reading: CreditReading) => void
}
let hooks: AccountHooks | undefined
let nextBalance = 0
export const schoolMeter = creditMeter(
  (reading: CreditReading) => hooks?.meter?.(reading),
  async () => {
    const session = life.signal
    const state = await jeonbukCredits()
    if (session === life.signal || (locked && state.status === 'invalid')) {
      hooks?.notify(state)
    }
  }
)

export function bindJeonbukStorage(
  profile: string,
  storage: KeyStorage,
  events?: AccountHooks
): void {
  hooks = events
  schoolModels.bind(profile)
  vault = { path: join(profile, 'jeonbuk-key.bin'), storage }
  locked = existsSync(`${vault.path}.locked`) || !existsSync(vault.path)
}

export function requireJeonbukKey(): void {
  if (locked) {
    throw new Error('대화를 멈췄습니다. 전북AI 키를 다시 입력해 주세요.')
  }
}

function keyPath(): string {
  if (!vault) {
    throw new Error('Private storage unavailable')
  }
  return vault.path
}

async function readKey(): Promise<string | undefined> {
  try {
    const encrypted = await readFile(keyPath())
    if (process.platform !== 'win32' || !vault?.storage.isEncryptionAvailable()) {
      throw new Error('Private storage unavailable')
    }
    return vault.storage.decryptString(encrypted)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined
    }
    throw new Error('전북AI 키를 열 수 없습니다.')
  }
}

function serial(work: () => Promise<JeonbukCredits>): Promise<JeonbukCredits> {
  const result = queue.then(work).catch((): JeonbukCredits => ({ status: 'storage' }))
  queue = result.then(() => {})
  return result
}

export function forgetSchoolKey(): Promise<JeonbukCredits> {
  return serial(async () => {
    await lockChats()
    await rm(keyPath(), { force: true })
    await rm(`${keyPath()}.locked`, { force: true })
    await hooks?.stop()
    return { status: 'missing' }
  })
}

export function jeonbukCredits(input?: unknown): Promise<JeonbukCredits> {
  return serial(async () => {
    if (process.platform !== 'win32' || !vault?.storage.isEncryptionAvailable()) {
      return { status: 'storage' }
    }
    if (input !== undefined) {
      const replacing = existsSync(keyPath())
      await lockChats()
      if (replacing) {
        await hooks?.stop()
      }
    } else if (locked) {
      return { status: existsSync(keyPath()) ? 'invalid' : 'missing' }
    }
    const state = await checkCredits(vault.storage, input)
    if (!locked) {
      schoolMeter.balance(state)
    }
    return state
  })
}

// Recheck the lock on every request, including requests from existing chats.
async function lockChats(): Promise<void> {
  locked = true
  schoolMeter.reset()
  life.abort()
  life = new AbortController()
  if (existsSync(keyPath())) {
    await writeFile(`${keyPath()}.locked`, '')
  }
}

async function checkCredits(storage: KeyStorage, input?: unknown): Promise<JeonbukCredits> {
  if (input !== undefined && (typeof input !== 'string' || !/^\S{1,4096}$/.test(input))) {
    return { status: 'invalid' }
  }
  const key = typeof input === 'string' ? input : await readKey()
  if (!key) {
    return { status: 'missing' }
  }
  let remaining: unknown
  try {
    while (performance.now() < nextBalance) {
      await delay(Math.ceil(nextBalance - performance.now()))
    }
    nextBalance = performance.now() + 1000
    const response = await fetch(`${jeonbuk.gateway}/credits/`, {
      headers: { Authorization: `Bearer ${key}` },
      redirect: 'error',
      signal: AbortSignal.timeout(10000)
    })
    if (response.status === 401 || response.status === 403) {
      if (input === undefined) {
        await lockChats()
      }
      return { status: 'invalid' }
    }
    if (response.status === 402) {
      return { status: 'empty' }
    }
    if (!response.ok) {
      return { status: 'unavailable' }
    }
    remaining = (await response.json())?.total?.remaining
    if (typeof remaining === 'string' && /^-?\d+(\.\d+)?$/.test(remaining)) {
      remaining = Number(remaining)
    }
    if (typeof remaining !== 'number' || !Number.isFinite(remaining)) {
      return { status: 'unavailable' }
    }
  } catch {
    return { status: 'offline' }
  }
  if (input !== undefined) {
    const temp = `${keyPath()}.${randomUUID()}`
    try {
      await writeFile(temp, storage.encryptString(key), { flag: 'wx', mode: 0o600 })
      await rename(temp, keyPath())
      await rm(`${keyPath()}.locked`, { force: true })
      locked = false
    } catch {
      return { status: 'storage' }
    } finally {
      await rm(temp, { force: true }).catch(() => {})
    }
  }
  return { status: 'ready', remaining }
}

export function schoolSession(): AbortSignal {
  requireJeonbukKey()
  return life.signal
}

export async function forwardTool(
  suite: string | undefined,
  payload: string | undefined,
  signal: AbortSignal
): Promise<Response> {
  if (suite !== undefined && !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(suite)) {
    throw new Error('허용되지 않은 도구 묶음입니다.')
  }
  const session = schoolSession()
  const key = await readKey()
  session.throwIfAborted()
  requireJeonbukKey()
  if (!key) {
    throw new Error('전북AI 키가 필요합니다.')
  }
  return fetch(`${jeonbuk.gateway}/mcp/${suite ? `${suite}/` : ''}`, {
    method: suite ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json'
    },
    body: payload,
    redirect: 'error',
    signal: AbortSignal.any([signal, session])
  })
}

export async function schoolGateway(path: string, body: unknown, signal: AbortSignal) {
  const session = schoolSession()
  const key = await readKey()
  const stop = AbortSignal.any([
    signal,
    session,
    AbortSignal.timeout(path === 'images/generate/' ? 150000 : 12000)
  ])
  stop.throwIfAborted()
  if (!key) {
    throw new Error('키를 다시 넣어 주세요.')
  }
  const response = await fetch(`${jeonbuk.gateway}/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    redirect: 'error',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    signal: stop,
    body: JSON.stringify(body)
  })
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    if (response.status === 401) {
      await serial(async () => {
        if (!session.aborted) {
          await lockChats()
          hooks?.notify({ status: 'invalid' })
        }
        return { status: 'invalid' }
      })
    }
    throw Object.assign(new Error('전북AI에서 요청을 받지 못했습니다.'), {
      status: response.status
    })
  }
  const data = await response.json()
  stop.throwIfAborted()
  return data
}

export const schoolModels = createModelMenu({
  call: schoolGateway,
  session: schoolSession,
  chat: jeonbuk.models
})

export async function forwardMessage(
  body: Buffer,
  signal?: AbortSignal,
  chat = false
): Promise<Response> {
  const session = life.signal
  const key = await readKey()
  session.throwIfAborted()
  requireJeonbukKey()
  if (!key) {
    throw new Error('전북AI 키가 필요합니다.')
  }
  const stop = signal ? AbortSignal.any([signal, session]) : session
  let response: Response
  try {
    const path = chat ? 'chat/completions/' : 'claude/v1/messages'
    response = await fetch(`${jeonbuk.gateway}/${path}`, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        ...(chat
          ? { Authorization: `Bearer ${key}` }
          : { 'anthropic-version': '2023-06-01', 'x-api-key': key })
      },
      body: new Uint8Array(body),
      signal: stop
    })
  } catch (error) {
    if (!stop.aborted) {
      hooks?.notify({ status: 'offline' })
    }
    throw error
  }
  stop.throwIfAborted()
  const invalid = response.status === 401 || response.status === 403
  if (!invalid && response.status !== 402 && response.status !== 429) {
    return response
  }
  await response.body?.cancel().catch(() => {})
  let status: 'invalid' | 'empty' | 'unavailable' = invalid ? 'invalid' : 'empty'
  if (response.status === 429) {
    const balance = await jeonbukCredits()
    status =
      balance.status === 'empty' || (balance.status === 'ready' && balance.remaining <= 0)
        ? 'empty'
        : balance.status === 'invalid'
          ? 'invalid'
          : 'unavailable'
  }
  if (invalid) {
    await serial(async () => {
      if (!session.aborted) {
        await lockChats()
        hooks?.notify({ status: 'invalid' })
      }
      return { status: 'invalid' }
    })
  } else if (life.signal === session || (locked && status === 'invalid')) {
    hooks?.notify({ status })
  }
  return Response.json(
    { type: 'error', error: { type: 'invalid_request_error', message: accountMessages[status] } },
    { status: 400 }
  )
}
