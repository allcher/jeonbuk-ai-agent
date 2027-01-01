import { afterEach, expect, it, vi } from 'vitest'
import type { SchoolKeyPreview } from '#shared/jeonbuk'
import { schoolApi } from './jeonbuk'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({ ipcRenderer: { invoke, sendSync: () => 'teacher' } }))

function events() {
  const listeners = new Map<string, (event: Pick<Event, 'isTrusted'>) => void>()
  return {
    addEventListener: listeners.set.bind(listeners),
    removeEventListener: listeners.delete.bind(listeners),
    send: (name: string, isTrusted = true) => listeners.get(name)?.({ isTrusted })
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  invoke.mockReset()
})

it('복사 알림 없이도 돌아오면 한 번만 묻고 중단 뒤 늦게 온 키를 표시하지 않는다', async () => {
  const page = events()
  const clipboard = events()
  vi.stubGlobal('window', page)
  vi.stubGlobal('navigator', { userActivation: { isActive: true }, clipboard })
  const first = { id: 'one', suffix: '1234' }
  const last = Promise.withResolvers<SchoolKeyPreview>()
  let reads = 0
  invoke.mockImplementation((_channel, action) => {
    if (action === 'preview') {
      return ++reads <= 2 ? Promise.resolve(first) : last.promise
    }
    return Promise.resolve()
  })
  const seen: SchoolKeyPreview[] = []
  const stop = schoolApi.onSchoolKeyCopy((preview) => {
    if (preview) {
      seen.push(preview)
    }
  })
  page.send('focus', false)
  expect(reads).toBe(0)
  page.send('focus')
  await Promise.resolve()
  expect(seen).toEqual([first])
  clipboard.send('clipboardchange')
  await Promise.resolve()
  page.send('focus')
  stop()
  last.resolve({ id: 'two', suffix: '5678' })
  await last.promise
  page.send('focus')
  clipboard.send('clipboardchange')
  expect(reads).toBe(3)
  expect(seen).toEqual([first])
})
