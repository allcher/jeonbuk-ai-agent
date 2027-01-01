// @vitest-environment happy-dom
// 선생님 화면에서 플러그인, 컴퓨터 사용 안내, 받아쓰기가 설정과 설정 찾기, 단축키, 입력 칸에 나오지 않고
// 원본 모드에는 그대로 있는지 본다.
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

async function open(mode: 'teacher' | 'orca') {
  vi.resetModules()
  vi.stubEnv('RENDERER_VITE_JEONBUK', '1')
  vi.stubGlobal('api', { app: { schoolMode: mode } })
  const { buildSettingsNavigationMetadata } =
    await import('@/components/settings/navigation/build-settings-navigation-metadata')
  const { groupDefinitions } = await import('@/components/settings/shortcuts/shortcut-groups')
  const { isRailDestinationShown } = await import('@/components/app-rail/app-rail-destinations')
  const { NativeChatDictationButton } =
    await import('@/components/native-chat/composer/controls/NativeChatDictationButton')
  const { TooltipProvider } = await import('@/components/ui/tooltip')
  const rows = buildSettingsNavigationMetadata({
    isMac: false,
    isWindows: true,
    isWebClient: false,
    repos: []
  })
  if (mode === 'teacher') {
    expect(rows.map((row) => row.id).toSorted()).toEqual([
      'appearance',
      'bots',
      'general',
      'notifications'
    ])
    const index = JSON.stringify(rows)
    expect(index).not.toMatch(/MCP|terminal|터미널|remote host|원격 호스트|CLI 설치|Slack/i)
    expect(index).toContain('키 바꾸기')
    expect(index).toContain('일이 끝났을 때')
  }
  const noop = () => {}
  const { container } = render(
    <TooltipProvider>
      <NativeChatDictationButton
        disabled={false}
        isDictating={false}
        isHoldMode={false}
        onToggle={noop}
        onHoldStart={noop}
        onHoldEnd={noop}
      />
    </TooltipProvider>
  )
  return {
    panes: rows.map((row) => row.id).filter((id) => /^(plugins|computer-use|voice)$/.test(id)),
    found: rows
      .flatMap((row) => [row.title, ...row.searchEntries.map((entry) => entry.title)])
      .filter((title) => /plugin|computer use|dictation|voice|microphone/i.test(title)),
    shortcuts: groupDefinitions()
      .flatMap((group) => group.items.map((item) => item.id))
      .filter((id) => id === 'view.plugins' || id === 'voice.dictation'),
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: 이 함수가 읽는 한 칸만 둔다.
    rail: isRailDestinationShown({ settings: { showPluginsButton: true } as never }, 'plugins'),
    microphone: container.querySelector('button') !== null
  }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('교사용에서는 어디에도 나오지 않는다', async () => {
  expect(await open('teacher')).toEqual({
    panes: [],
    found: [],
    shortcuts: [],
    rail: false,
    microphone: false
  })
})

it('원본 모드에서는 그대로 나온다', async () => {
  const seen = await open('orca')
  expect(seen.panes.toSorted()).toEqual(['computer-use', 'plugins', 'voice'])
  expect(seen.found.length).toBeGreaterThan(3)
  expect(seen.shortcuts.toSorted()).toEqual(['view.plugins', 'voice.dictation'])
  expect(seen.rail).toBe(true)
  expect(seen.microphone).toBe(true)
})
