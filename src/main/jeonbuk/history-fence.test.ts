import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, expect, it, vi } from 'vitest'

// Every folder and chat here is made up.
const place = vi.hoisted(() => ({ base: '', teacher: true }))
// Opening any program's own transcript folder fails the test instead of reading it.
const closed = vi.hoisted(() => () => {
  throw new Error('다른 프로그램의 기록 폴더를 열려고 했습니다.')
})
vi.mock('../ai-vault/discovery/session-scanner-agent-sources', () => ({
  AI_VAULT_AGENT_SOURCES: { claude: { rootDirs: closed, extensions: [] } },
  DEFAULT_CODEX_HOME_DIR: ''
}))
vi.mock('../ai-vault/scanners/opencode/session-scanner-opencode-sources', () => ({
  opencodeDiscoveries: closed
}))
vi.mock('./mode', () => ({ isTeacherMode: () => place.teacher }))
vi.mock('../orca-profiles/profile-storage-paths', async (original) => ({
  ...(await original<object>()),
  getProfileUserDataPath: () => join(place.base, 'profile')
}))
vi.mock('../ai-vault/discovery/ai-vault-scan-roots', () => ({
  resolveLocalAiVaultScanRoots: async () => ({
    roots: { orcaJournalDbPath: join(place.base, 'profile', 'agent-session-domain.db') },
    wslConfirmed: true
  })
}))
vi.mock('../ai-vault/scan-service/session-scanner-background', () => ({
  clearAiVaultBackgroundRestartCircuit: () => {},
  readAiVaultFirstUserPromptInBackground: async () => ({ prompt: '바깥 글' }),
  resolveAiVaultSessionTitlesInBackground: async () => ({ titles: [{ title: '바깥 제목' }] }),
  scanAiVaultSessionsInBackground: async (options: { ownChatsOnly?: boolean }) => {
    if (options.ownChatsOnly !== true) {
      return closed()
    }
    return (await import('../ai-vault/session-scanner')).scanAiVaultSessions(options)
  }
}))
vi.mock('../ai-vault/scanners/orca-journal/session-scanner-orca-journal-worker', async (original) =>
  (
    await import('../ai-vault/scanners/orca-journal/session-scanner-orca-journal-worker.test-fixture')
  ).realOrcaJournalWorker(await original())
)

import {
  sessionSearchPolicy,
  installSessionSearchPolicySource
} from '../ai-vault-search/session-search-policy'
import {
  invalidateAiVaultSessionListCache,
  listAiVaultSessions
} from '../ai-vault/listing/cached-session-list'
import { handleAiVaultGetFirstUserPrompt } from '../ai-vault/prompts/session-first-user-prompt-handler'
import {
  makeRecord,
  seedJournalDb
} from '../ai-vault/scanners/orca-journal/session-scanner-orca-journal-seed.test-fixture'
import { disposeRealOrcaJournalWorker } from '../ai-vault/scanners/orca-journal/session-scanner-orca-journal-worker.test-fixture'
import { resolveLocalAiVaultSessionTitles } from '../ai-vault/session-titles/session-title-resolver'

place.base = mkdtempSync(join(tmpdir(), 'history-fence-'))
const at = (...parts: string[]) => join(place.base, ...parts)
const folders = {
  수학: ['작업실', '수학'],
  비서: ['profile', 'bots', 'leader'],
  바깥: ['바깥', '개인'],
  이웃: ['작업실2', '남의 것']
}
const outside = () => at('home', '.claude', 'projects', 'p', 'outside.jsonl')

for (const dir of Object.values(folders)) {
  mkdirSync(at(...dir), { recursive: true })
}
seedJournalDb(
  at('profile', 'agent-session-domain.db'),
  Object.entries(folders).map(([name, dir], index) => ({
    record: makeRecord({
      sessionId: `s${index}`,
      provider: 'devin',
      workspaceId: `w${index}`,
      launchDirectory: at(...dir),
      conversationName: name
    }),
    lastActivityAt: 1_775_000_000_000 + index,
    lastSequence: 2,
    messages: [
      { itemId: 'a', ordinal: 1, role: 'user', text: name },
      { itemId: 'b', ordinal: 2, role: 'assistant', text: '답' }
    ]
  }))
)

beforeEach(() => {
  place.teacher = true
  process.env.JBAI_WORKROOM = at('작업실')
  invalidateAiVaultSessionListCache()
})
afterAll(() => {
  delete process.env.JBAI_WORKROOM
  disposeRealOrcaJournalWorker()
  rmSync(place.base, { recursive: true, force: true })
})

const titles = async (args?: Parameters<typeof listAiVaultSessions>[0]) =>
  (await listAiVaultSessions(args)).sessions.map((row) => row.title).sort()

it('asks for the whole list only outside teacher mode', async () => {
  place.teacher = false
  await expect(listAiVaultSessions()).rejects.toThrow('기록 폴더를 열려고')
})

it("lists only this app's chats in the 작업실 and the bots' homes for a teacher", async () => {
  expect(await titles()).toEqual(['비서', '수학'])
  expect(await titles({ unlimited: true, force: true })).toEqual(['비서', '수학'])
  expect(await titles({ scopePaths: [at(...folders.수학)] })).toEqual(['수학'])
  expect(await titles({ scopePaths: [place.base] })).toEqual(['비서', '수학'])
  expect(await titles({ scopePaths: [at(...folders.바깥)] })).toEqual([])
  expect(await titles({ scopePaths: [at(...folders.이웃)], scopeOnly: false })).toEqual([])
})

it('lists nothing but the bots when a teacher has no 작업실 yet', async () => {
  delete process.env.JBAI_WORKROOM
  expect(await titles()).toEqual(['비서'])
})

it('opens no other conversation for a teacher, and never searches inside them', async () => {
  const ask = () => handleAiVaultGetFirstUserPrompt({ agent: 'claude', filePath: outside() })
  const name = () =>
    resolveLocalAiVaultSessionTitles([
      { agent: 'claude', sessionId: 'outside', transcriptPath: outside() }
    ])
  installSessionSearchPolicySource(() => ({ aiVaultSearch: { enabled: true, historyDays: null } }))
  expect(await ask()).toEqual({ prompt: null })
  expect(await name()).toEqual({ titles: [] })
  expect(sessionSearchPolicy().enabled).toBe(false)
  place.teacher = false
  expect(await ask()).toEqual({ prompt: '바깥 글' })
  expect((await name()).titles).toHaveLength(1)
  expect(sessionSearchPolicy().enabled).toBe(true)
  installSessionSearchPolicySource(null)
})
