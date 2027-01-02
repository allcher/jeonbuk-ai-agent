import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { makeTestBot } from '#shared/bots/core/bot.test-fixture'
import { folderWorkspaceKey } from '#shared/workspace/identity/workspace-scope'
import {
  makeRecord,
  seedJournalDb
} from '../ai-vault/scanners/orca-journal/session-scanner-orca-journal-seed.test-fixture'
import { captureOrcaJournalSqliteSession } from '../ai-vault/scanners/orca-journal/session-scanner-orca-journal-sqlite-capture'
import type { Bot } from '#shared/bot-types'
import { BotController } from '../bots/core/bot-controller'
import { botEffectivePermissionMode } from '../bots/chats/bot-start-options'
import { applySchoolDefaults, permissionMarker } from './school-defaults'
import { migrateSchoolPermissions } from './school-permissions'
import { localBotHomeFilesystem } from '../bots/workspaces/bot-home'
import { FolderCatalog, intakeName } from './catalog.mjs'
import { restoreRoomBots } from './workroom-profiles.mjs'
import { restoreRoomBotHome } from './workroom-workspaces'
import { Store } from '../persistence/loading-store/store'
import { acquireProfileStateMaintenance } from '../persistence/profile-state/access/profile-state-access'
import { ProfileStateBackupRotation } from '../persistence/profile-state/backup/profile-state-backup-rotation'
import { profileStateDatabaseBackups } from '../persistence/profile-state/backup/profile-state-backup-path'
import { writeProfileStateBackup } from '../persistence/profile-state/backup/profile-state-backup-job'
import { openProfileStateDatabase } from '../persistence/profile-state/database/profile-state-database'
import { ensureProfileStateAuthorityMarker } from '../persistence/profile-state/database/profile-state-authority-marker'
import { profileStateJsonExportPath } from '../persistence/profile-state/legacy-json/profile-state-export-path'
import { ProfileStateSqliteAuthority } from '../persistence/profile-state/profile-state-sqlite-authority'
import { bootstrapProfileStateAuthority } from '../persistence/profile-state/startup/profile-state-authority-bootstrap'
import { ProfileStateRecoveryRequiredError } from '../persistence/profile-state/recovery/profile-state-recovery-required'
import * as recovery from '../persistence/profile-state/recovery/profile-state-recovery-command'
import {
  chooseSchoolRecovery,
  recoverSchoolProfile,
  type SchoolRecoveryRequest
} from './profile-recovery'

const profileId = 'local-default'
const roots: string[] = []
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

it('brings forward only teacher roster edits and keeps the oldest point on day one', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const root = mkdtempSync(join(tmpdir(), 'save-bots-'))
  roots.push(root)
  const path = join(root, 'profile-state.db')
  const authority = new ProfileStateSqliteAuthority(path, profileId)
  const store = new Store({
    dataFile: join(root, 'orca-data.json'),
    profileStateAuthority: authority
  })
  try {
    vi.stubEnv('JEONBUK_DESKTOP', '0')
    for (const name of ['첫 이름', '둘째 이름']) {
      store.saveBot(makeTestBot({ name }))
      await store.flushPendingOrThrowAsync()
      await authority.drainBackups()
    }
    expect(profileStateDatabaseBackups(path)).toHaveLength(1)
    vi.stubEnv('JEONBUK_DESKTOP', '1')
    store.saveBot(makeTestBot({ name: '둘째 이름', chatSessionId: 'chat', updatedAt: 10 }))
    await store.flushPendingOrThrowAsync()
    await authority.drainBackups()
    expect(profileStateDatabaseBackups(path)).toHaveLength(1)
    for (let i = 1; i <= 6; i++) {
      vi.setSystemTime(Date.now() + 10 * 60_000)
      store.saveBot(makeTestBot({ name: `수업 ${i}` }))
      await store.flushPendingOrThrowAsync()
      await authority.drainBackups()
    }
    store.updateSettings({ terminalFontSize: 18 })
    await store.flushPendingOrThrowAsync({ fullCheckpoint: true })
    await authority.drainBackups()
    expect(
      profileStateDatabaseBackups(path).map(({ path }) => {
        const snapshot = new ProfileStateSqliteAuthority(path, profileId)
        try {
          return JSON.parse(snapshot.readSerializedState() ?? '{}').bots[0].name
        } finally {
          snapshot.close()
        }
      })
    ).toEqual(['수업 6', '수업 5', '수업 4', '수업 3', '첫 이름'])
    vi.setSystemTime(Date.now() + 10 * 60_000)
    store.removeBot(makeTestBot())
    await store.flushPendingOrThrowAsync()
    await authority.drainBackups()
    expect(profileStateDatabaseBackups(path)[0].createdAtMs).toBe(Date.now())
  } finally {
    await store.freezeWritesAsync()
  }
})

it('coalesces a burst at ten minutes and keeps a day-old point after the next restart', async () => {
  vi.stubEnv('JEONBUK_DESKTOP', '1')
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const root = mkdtempSync(join(tmpdir(), 'backup-spacing-'))
  roots.push(root)
  const path = join(root, 'profile-state.db')
  const start = Date.now()
  const interval = 10 * 60_000
  let now = start
  const rotate = () =>
    new ProfileStateBackupRotation(
      path,
      profileId,
      () => now,
      async ({ targetPath }) => writeFileSync(targetPath, String(now)),
      () => now
    )
  const times = () => profileStateDatabaseBackups(path).map((item) => item.createdAtMs - start)
  let rotation = rotate()
  const write = async (bot = true) => {
    rotation.schedule(bot)
    await rotation.drain()
  }
  await write(false)
  now += 100
  await write()
  rotation.stop()
  rotation = rotate()
  await write()
  await write()
  now += interval - 1
  await vi.advanceTimersByTimeAsync(interval - 1)
  await rotation.drain()
  expect(times()).toEqual([100, 0])
  now++
  await vi.advanceTimersByTimeAsync(1)
  await rotation.drain()
  expect(times()).toEqual([interval + 100, 100, 0])
  now += 24 * 60 * 60_000
  for (let i = 0; i < 6; i++) {
    await write()
    now += interval
  }
  expect(times()).toHaveLength(5)
  expect(times().at(-1)).toBe(interval + 100)
  rotation.stop()
})

async function fixture(firstSettings: Record<string, unknown> = {}, initialBots: Bot[] = []) {
  vi.stubEnv('JEONBUK_DESKTOP', '1')
  const userDataPath = mkdtempSync(join(tmpdir(), '교사용 복구-'))
  roots.push(userDataPath)
  const dir = join(userDataPath, 'profiles', profileId)
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(userDataPath, 'orca-profile-index.json'),
    JSON.stringify({ activeProfileId: profileId, profiles: [{ id: profileId }] })
  )
  const databaseFile = join(dir, 'profile-state.db')
  const dataFile = join(dir, 'orca-data.json')
  const options = { userDataPath, profileId, databaseFile, dataFile, allowEmptyProfileState: true }
  openProfileStateDatabase(databaseFile, profileId).db.close()
  ensureProfileStateAuthorityMarker(databaseFile)
  const authority = new ProfileStateSqliteAuthority(databaseFile, profileId)
  const rotation = new ProfileStateBackupRotation(
    databaseFile,
    profileId,
    Date.now,
    writeProfileStateBackup
  )
  try {
    authority.readInitialState()
    authority.writeSerializedState(
      Buffer.from(
        JSON.stringify({
          settings: { theme: 'dark', ...firstSettings },
          bots: initialBots
        })
      )
    )
    rotation.schedule()
    await rotation.drain()
    authority.writeSerializedState(
      Buffer.from('{"settings":{"theme":"light"},"bots":[{"name":"미술"}]}')
    )
    rotation.schedule(true)
    await rotation.drain()
  } finally {
    authority.close()
  }
  const backups = profileStateDatabaseBackups(databaseFile)
  expect(backups).toHaveLength(2)
  function open() {
    const result = bootstrapProfileStateAuthority(options)
    try {
      return result.initialState?.takeParsedState?.()
    } finally {
      result.authority?.close()
    }
  }
  async function choose(response = 0) {
    return chooseSchoolRecovery(userDataPath, profileId, async () => ({
      response,
      checkboxChecked: false
    }))
  }
  function apply(request: SchoolRecoveryRequest | undefined) {
    if (!request) {
      throw new Error('Missing approved request')
    }
    const maintenance = acquireProfileStateMaintenance(userDataPath)
    try {
      recoverSchoolProfile(request, maintenance)
    } finally {
      maintenance.release()
    }
  }
  function archived() {
    const directory = readdirSync(dir).find((entry) => entry.startsWith('profile-state-corrupt-'))
    if (!directory) {
      throw new Error('No preserved snapshot')
    }
    return join(dir, directory)
  }
  return { open, choose, apply, archived, databaseFile, dataFile, dir, backups, userDataPath }
}

it('keeps the folder bot and its Home after quitting inside the ten-minute window', async () => {
  const { userDataPath, dir, databaseFile, dataFile, apply, choose, backups } = await fixture()
  for (const file of [databaseFile, ...backups.map((item) => item.path)]) {
    writeFileSync(file, '깨짐')
  }
  apply(await choose())
  const list = () => profileStateDatabaseBackups(databaseFile).map((item) => item.id)
  const launch = () => {
    const authority = new ProfileStateSqliteAuthority(databaseFile, profileId)
    const store = new Store({ dataFile, profileStateAuthority: authority })
    return { store, authority }
  }
  const { store, authority } = launch()
  let first: string[]
  const folder = makeTestBot({
    agent: 'opencode',
    id: 'art',
    name: '판화',
    folder: 'art',
    folderWorkspaceId: 'art-home',
    chatSessionId: '대화-판화'
  })
  const dbPath = join(userDataPath, 'agent-session-domain.db')
  seedJournalDb(dbPath, [
    {
      record: makeRecord({
        sessionId: '대화-판화',
        workspaceId: folderWorkspaceKey(folder.folderWorkspaceId),
        workspaceKind: 'folder',
        provider: 'opencode',
        handle: { transport: 'acp', agent: 'opencode', nativeId: 'art' }
      }),
      lastActivityAt: Date.now(),
      lastSequence: 2,
      messages: [
        { itemId: 'a', ordinal: 1, role: 'user', text: '쓸 도구는?' },
        { itemId: 'b', ordinal: 2, role: 'assistant', text: '고무판과 롤러입니다.' }
      ]
    }
  ])
  try {
    await applySchoolDefaults(dir, store, userDataPath)
    await authority.drainBackups()
    store.saveBot(makeTestBot({ agent: 'opencode', name: '만능봇' }))
    await store.flushPendingOrThrowAsync()
    await authority.drainBackups()
    first = list()
    expect(first).toHaveLength(2)
    store.saveBot(folder)
    await store.flushPendingOrThrowAsync()
    await authority.drainBackups()
    expect(list()).toEqual(first)
  } finally {
    await store.freezeWritesAsync()
  }
  const restart = async () => {
    const next = launch()
    try {
      await next.authority.drainBackups()
      return list()
    } finally {
      await next.store.freezeWritesAsync()
    }
  }
  const updated = await restart()
  expect(updated).toHaveLength(2)
  expect(updated[0]).not.toBe(first[0])
  expect(updated[1]).toBe(first[1])
  expect(await restart()).toEqual(updated)
  writeFileSync(databaseFile, '다시 손상')
  apply(await choose())
  const recovered = launch()
  try {
    const bot = recovered.store.getBots().find((item) => item.id === 'art')
    expect(bot).toMatchObject({ folderWorkspaceId: 'art-home', chatSessionId: '대화-판화' })
    const journal = captureOrcaJournalSqliteSession({
      dbPath,
      orcaSessionId: bot!.chatSessionId!,
      platform: process.platform
    })
    expect(journal.messages.map((message) => message.text)).toEqual([
      '쓸 도구는?',
      '고무판과 롤러입니다.'
    ])
  } finally {
    await recovered.store.freezeWritesAsync()
  }
})

it.each(['explicit', 'incomplete', 'pending'])(
  'applies recovered defaults before the first chat (%s)',
  async (kind) => {
    const explicit = kind === 'explicit'
    const { userDataPath, dir, dataFile, databaseFile, apply, choose, backups } = await fixture(
      {
        agentPermissionDefault: 'full-access',
        agentPermissionOverrides: explicit ? { opencode: 'full-access' } : {},
        nativeChatResumeWorkOnRestart: true
      },
      [
        makeTestBot({
          agent: 'opencode',
          permissionMode: explicit ? 'ask' : 'full-access',
          tidyUp: { on: true }
        })
      ]
    )
    const path = join(userDataPath, permissionMarker)
    writeFileSync(path, '{"done":true}')
    writeFileSync(join(dir, 'school-resume-v1.json'), '{"done":true}')
    writeFileSync(join(dir, 'school-tidy-up-v1.json'), '{"done":true}')
    writeFileSync(databaseFile, '손상')
    writeFileSync(backups[0].path, '손상')
    const request = await choose()
    expect(readFileSync(path, 'utf8')).toBe('{"done":true}')
    apply(request)
    if (!explicit) {
      writeFileSync(path, kind === 'pending' ? '{"pending":["old"]}' : '{"done":false}')
    }
    const store = new Store({
      dataFile,
      profileStateAuthority: new ProfileStateSqliteAuthority(databaseFile, profileId)
    })
    try {
      await applySchoolDefaults(dir, store, userDataPath)
      const first = store.getSettings()
      expect(first.nativeChatResumeWorkOnRestart).toBe(false)
      expect(store.getBots()[0].tidyUp?.on).toBe(false)
      expect(first.agentPermissionOverrides?.opencode).toBe(explicit ? 'full-access' : 'ask')
      expect(botEffectivePermissionMode(first, store.getBots()[0])).toBe(
        explicit ? 'ask' : 'full-access'
      )
      await migrateSchoolPermissions(userDataPath, store)
      const mark = readFileSync(path)
      expect(JSON.parse(mark.toString())).toEqual({ done: true })
      await applySchoolDefaults(dir, store, userDataPath)
      await migrateSchoolPermissions(userDataPath, store)
      expect(readFileSync(path)).toEqual(mark)
      expect(store.getSettings()).toEqual(first)
    } finally {
      await store.freezeWritesAsync()
    }
  }
)

it('clears a completed permission migration before even an interrupted rollback', async () => {
  const { userDataPath, databaseFile, apply, choose } = await fixture()
  const marker = join(userDataPath, permissionMarker)
  writeFileSync(marker, '{"done":true}')
  writeFileSync(databaseFile, '손상')
  vi.spyOn(recovery, 'rollbackProfileState').mockImplementationOnce(() => {
    expect(existsSync(marker)).toBe(false)
    throw new Error('중단')
  })
  const request = await choose()
  expect(() => apply(request)).toThrow('중단')
})

it.each(['fresh', 'initial'])(
  'reconnects three folders once after %s recovery without losing the catalog',
  async (mode) => {
    const { choose, apply, databaseFile, dataFile, backups, userDataPath, dir } = await fixture()
    const room = join(userDataPath, '작업실')
    vi.stubEnv('JBAI_WORKROOM', room)
    const catalog = new FolderCatalog(userDataPath)
    const intake = join(room, intakeName)
    mkdirSync(intake, { recursive: true })
    catalog.setIntake(intake)
    catalog.setAssistant({ id: 'old', name: '우리 반 도우미' })
    for (const name of ['낭독', '합창', '관찰']) {
      const root = join(room, name)
      mkdirSync(root)
      writeFileSync(join(root, '기록.txt'), name)
      if (name !== '관찰') {
        catalog.attach(root, { id: name, name }, '자료를 모으는 곳', undefined)
      }
    }
    const before = catalog.rows()
    const marker = join(userDataPath, permissionMarker)
    for (const file of [
      marker,
      join(dir, 'school-resume-v1.json'),
      join(dir, 'school-tidy-up-v1.json')
    ]) {
      writeFileSync(file, '{"done":true}')
    }
    writeFileSync(databaseFile, '손상')
    for (const backup of mode === 'fresh' ? backups : backups.slice(0, 1)) {
      writeFileSync(backup.path, '손상')
    }
    apply(await choose())
    expect(existsSync(marker)).toBe(false)
    const authority = new ProfileStateSqliteAuthority(databaseFile, profileId)
    const store = new Store({ dataFile, profileStateAuthority: authority })
    const controller = new BotController({
      getStore: () => store,
      botsRoot: () => join(userDataPath, 'bots'),
      slackIconsRoot: () => join(userDataPath, 'icons'),
      notifyBotsWritten: vi.fn(),
      createFolderWorkspace: async (input) => store.createFolderWorkspace(input),
      deleteFolderWorkspace: vi.fn(),
      deleteBotAutomations: vi.fn(),
      filesystem: localBotHomeFilesystem
    })
    const reopen = () => {
      const current = new FolderCatalog(userDataPath)
      return restoreRoomBots(
        userDataPath,
        {
          catalog: current,
          candidate: async (root: string) => ({ root, name: current.candidate(root) })
        },
        { verify: async (root: string) => root },
        {
          list: store.getBotsIncludingPending,
          create: (name: string) =>
            controller.create({ name, agent: 'opencode', takingOver: true }),
          ensureHome: (bot: Bot) => restoreRoomBotHome(store, userDataPath, bot)
        },
        (id: string) => store.getBots().find((bot) => bot.id === id)
      )
    }
    try {
      expect(store.getBots()).toHaveLength(0)
      await applySchoolDefaults(dir, store, userDataPath)
      expect(store.getSettings().agentPermissionOverrides?.opencode).toBe('ask')
      expect(store.getSettings().nativeChatResumeWorkOnRestart).toBe(false)
      if (mode === 'initial') {
        expect(store.getSettings().theme).toBe('dark')
      }
      await reopen()
      const restored = store.getBots()
      for (const bot of restored) {
        expect(botEffectivePermissionMode(store.getSettings(), bot)).toBe('ask')
      }
      expect(restored.map((bot) => bot.name).sort()).toEqual(
        ['낭독', '합창', '관찰', '우리 반 도우미'].sort()
      )
      const rows = new FolderCatalog(userDataPath).rows()
      for (const row of before) {
        expect(rows).toContainEqual({
          ...row,
          botId: restored.find((bot) => bot.name === row.name)?.id
        })
      }
      for (const name of ['낭독', '합창', '관찰']) {
        expect(readFileSync(join(room, name, '기록.txt'), 'utf8')).toBe(name)
      }
      const assistant = restored.find((bot) => bot.name === '우리 반 도우미')!
      const home = join(userDataPath, 'bots', assistant.folder)
      writeFileSync(join(home, 'SOUL.md'), '그대로')
      store.removeFolderWorkspace(assistant.folderWorkspaceId)
      await reopen()
      expect(store.getFolderWorkspace(assistant.folderWorkspaceId)?.folderPath).toBe(home)
      expect(readFileSync(join(home, 'SOUL.md'), 'utf8')).toBe('그대로')
      const previousHome = join(userDataPath, '분리한 봇 자리')
      renameSync(home, previousHome)
      await reopen()
      expect(JSON.parse(readFileSync(join(home, 'bot.json'), 'utf8')).id).toBe(assistant.id)
      expect(readFileSync(join(previousHome, 'SOUL.md'), 'utf8')).toBe('그대로')
      await reopen()
      expect(store.getBots()).toEqual(restored)
      expect(new FolderCatalog(userDataPath).rows()).toEqual(rows)
    } finally {
      await store.freezeWritesAsync()
    }
  }
)

it.each(['half', 'empty', 'text'])(
  'preserves a %s damaged primary, restores the latest bot and leaves other files alone',
  async (kind) => {
    const { open, choose, apply, archived, databaseFile, dir } = await fixture()
    const bytes = readFileSync(databaseFile)
    const damaged =
      kind === 'text'
        ? Buffer.from('손상')
        : bytes.subarray(0, kind === 'half' ? bytes.length / 2 : 0)
    writeFileSync(databaseFile, damaged)
    const other = ['school-catalog.json', 'chats.db', 'jeonbuk-key.bin'].map((name) =>
      join(dir, name)
    )
    for (const file of other) {
      writeFileSync(file, 'fixture')
    }
    expect(open).toThrow(ProfileStateRecoveryRequiredError)
    const snapshot = () => readdirSync(dir).map((name) => [name, readFileSync(join(dir, name))])
    const before = snapshot()
    expect(await choose(1)).toBeUndefined()
    const request = await choose()
    expect(snapshot()).toEqual(before)
    apply(request)
    expect(readFileSync(join(archived(), 'profile-state.db'))).toEqual(damaged)
    expect(open()).toMatchObject({ settings: { theme: 'light' }, bots: [{ name: '미술' }] })
    for (const file of other) {
      expect(readFileSync(file, 'utf8')).toBe('fixture')
    }
  }
)

it('skips an unreadable latest copy and refuses changed files after consent', async () => {
  const { open, choose, apply, databaseFile, backups } = await fixture()
  writeFileSync(databaseFile, '손상')
  const request = await choose()
  writeFileSync(backups[0].path, '잘림')
  expect(() => apply(request)).toThrow()
  expect(readFileSync(databaseFile, 'utf8')).toBe('손상')
  apply(await choose())
  expect(open()).toMatchObject({ settings: { theme: 'dark' } })
})

it('archives all unreadable copies before starting fresh', async () => {
  const { open, choose, apply, databaseFile, backups, archived } = await fixture()
  writeFileSync(databaseFile, '깨진 원본')
  for (const backup of backups) {
    writeFileSync(backup.path, '깨진 사본')
  }
  apply(await choose())
  expect(readFileSync(join(archived(), 'originals', 'profile-state.db'), 'utf8')).toBe('깨진 원본')
  expect(existsSync(databaseFile)).toBe(false)
  expect(open()).toBeUndefined()
})

it('uses an older JSON revision if SQLite copies and the latest JSON are damaged', async () => {
  const { choose, apply, databaseFile, dataFile, backups } = await fixture()
  writeFileSync(databaseFile, '깨짐')
  for (const backup of backups) {
    writeFileSync(backup.path, '손상')
  }
  writeFileSync(profileStateJsonExportPath(dataFile, 1), '{"settings":{"theme":"dark"}}')
  writeFileSync(profileStateJsonExportPath(dataFile, 2), '{')
  apply(await choose())
  expect(JSON.parse(readFileSync(dataFile, 'utf8'))).toEqual({ settings: { theme: 'dark' } })
})

it('tries exactly one older copy if a published restore is unreadable', async () => {
  const { open, choose, apply, databaseFile } = await fixture()
  writeFileSync(databaseFile, '깨짐')
  const rollback = recovery.rollbackProfileState
  vi.spyOn(recovery, 'rollbackProfileState').mockImplementationOnce((...args) => {
    const result = rollback(...args)
    writeFileSync(databaseFile, '깨진 복구본')
    return result
  })
  apply(await choose())
  expect(open()).toMatchObject({ settings: { theme: 'dark' } })
})

it('stops after two unreadable restores and preserves the original for manual recovery', async () => {
  const { choose, apply, databaseFile, dir } = await fixture()
  writeFileSync(databaseFile, '손상 원본')
  const rollback = recovery.rollbackProfileState
  vi.spyOn(recovery, 'rollbackProfileState').mockImplementation((...args) => {
    const result = rollback(...args)
    writeFileSync(databaseFile, '손상 사본')
    return result
  })
  const request = await choose()
  expect(() => apply(request)).toThrow()
  const preserved = readdirSync(dir).filter((name) => name.startsWith('profile-state-corrupt-'))
  expect(
    preserved.map((name) => readFileSync(join(dir, name, 'profile-state.db'), 'utf8')).sort()
  ).toEqual(['손상 사본', '손상 원본'])
})
