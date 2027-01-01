// "학교 도구…", "학교 할 일…"로 시작하는 말도 중계가 대신 답하지 않고 봇의 모델로 보내는지 본다.
import { mkdtempSync, rmSync } from 'node:fs'
import type { ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it, vi } from 'vitest'
import { ToolHub } from './tools/hub'
import type { ToolLease } from './tools/protocol'

const profile = mkdtempSync(join(tmpdir(), 'school-words-'))
afterAll(() => rmSync(profile, { recursive: true, force: true }))

it.each(['학교 할 일을 표로 정리해 줘', '학교 도구로 뭐 할 수 있어?', '오늘 할 일 알려 줘'])(
  '"%s"를 모델로 보낸다',
  (words) => {
    const hub = new ToolHub(profile, {
      gateway: vi.fn(),
      notify: vi.fn(),
      approve: vi.fn(),
      requireKey: vi.fn(),
      protect: async (value) => value
    })
    const answer = vi.fn()
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: 이 길에서 읽는 칸만 둔다.
    const lease = { signal: new AbortController().signal } as ToolLease
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: 대신 답할 때만 쓰며, 여기서는 쓰이면 안 된다.
    const res = {} as ServerResponse
    const messages = [{ role: 'user', content: [{ type: 'text', text: words }] }]
    expect(hub.beforeModel({ model: 'm', stream: true, messages }, lease, '1', res, answer)).toBe(
      false
    )
    expect(answer).not.toHaveBeenCalled()
  }
)
