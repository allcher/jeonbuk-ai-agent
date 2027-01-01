import { withCreations } from './folder-undo.mjs'
import { changeRoom, roomMember, prepareRoom, workroomRoot } from './workroom.mjs'
import { describe } from './team.mjs'
import { basename, dirname } from 'node:path'
import { intakeName } from './catalog.mjs'
import { report, sortingRoot } from './arrange.mjs'
import { latestCommand } from './command-backup.mjs'
export function createDesk(workspaces, folders, lookup, desktop, roomNotice = undefined) {
  const { catalog, binding, rootOf, nativeWorkspace, sortingProfile = catalog.profile } = workspaces
  let recovered = false
  let existing = false
  let selected
  let parts = []
  const pendingFolders = new Map()
  function snapshot() {
    return {
      rows: catalog
        .rows()
        .map((row) =>
          !nativeWorkspace && row.role === 'folder' && !roomMember(row.root)
            ? { ...row, outside: true }
            : row
        ),
      needsName: catalog.data.named === false,
      askChanges: catalog.data.askChanges === true,
      intake: catalog.data.intake,
      roomNotice,
      existing,
      shopping: !!workspaces.shop
    }
  }
  /** @param {import('electron').BrowserWindow | null} [window] */
  async function handle(input, window) {
    if (
      !nativeWorkspace &&
      workroomRoot() &&
      (['pick', 'desktopFolders', 'intake'].includes(input?.action) ||
        (input?.action === 'attach' && !roomMember(input.root)))
    ) {
      throw new Error('왼쪽의 폴더 만들기를 이용해 주세요.')
    }
    switch (input?.action) {
      case 'workroom':
        await prepareRoom(workspaces, folders)
        break
      case 'createFolder':
      case 'renameFolder': {
        const candidate = await changeRoom(workspaces, folders, input, pendingFolders)
        return { ...snapshot(), candidate }
      }
      case 'cancelFolder': {
        const pending = pendingFolders.get(input.root)
        if (pending && pending.creation === input.creation) {
          pendingFolders.delete(input.root)
          await folders.verify(input.root)
          pending.discard()
        }
        break
      }
      case 'askChanges':
        if (typeof input.enabled !== 'boolean') {
          throw new Error('설정 값을 다시 골라 주세요.')
        }
        catalog.save({ ...catalog.data, askChanges: input.enabled })
        break
      case 'shopStatus':
      case 'shopOpen':
      case 'shopReturn':
      case 'shopAnswer':
      case 'shopClose': {
        if (!workspaces.shop) {
          throw new Error('쇼핑 도구를 사용할 수 없습니다.')
        }
        const row = input.id ? binding(input.id) : undefined
        return { ...snapshot(), shop: await workspaces.shop.control(input, window, row) }
      }
      case 'hangul': {
        const member =
          !nativeWorkspace &&
          catalog.rows().find((row) => (row.root ?? catalog.data.intake) === input.id)
        const root = nativeWorkspace
          ? nativeWorkspace(input.id)
          : rootOf(member || binding(input.id))
        const picture = await folders.run(root, 'showHangul', [
          input.folders,
          input.name,
          input.index
        ])
        return { ...snapshot(), picture }
      }
      case 'desktopFolders': {
        if (!desktop) {
          throw new Error('바탕 화면 위치를 확인해 주세요.')
        }
        if (input.mode !== 'another') {
          catalog.checkName(input.name)
        }
        const made = await folders.run(desktop, 'desktopFolders', [
          input.name,
          input.mode,
          catalog.data.intake
        ])
        if (made.conflict) {
          return { ...snapshot(), conflict: made.conflict }
        }
        if (made.intake) {
          catalog.setIntake(made.intake)
        }
        if (made.partial) {
          return { ...snapshot(), partial: true }
        }
        const candidate = await workspaces.candidate(made.root)
        return { ...snapshot(), candidate }
      }
      case 'intake': {
        if (catalog.data.intake) {
          if (input.mode === 'recreate') {
            if (!desktop || dirname(catalog.data.intake).toLowerCase() !== desktop.toLowerCase()) {
              throw new Error('바탕 화면 위치를 확인해 주세요.')
            }
            await folders.run(catalog.data.intake, 'recreate')
          }
          break
        }
        if (!desktop) {
          throw new Error('바탕 화면 위치를 확인해 주세요.')
        }
        const prepared = await folders.run(desktop, 'intake', [input.mode])
        existing = !!prepared.existing
        if (existing) {
          return snapshot()
        }
        catalog.setIntake(prepared.root)
        break
      }
      case 'intakeStatus': {
        const root = catalog.data.intake
        if (
          nativeWorkspace ||
          !roomMember(root) ||
          basename(root) !== intakeName ||
          catalog.data.assistant?.botId !== input.botId
        ) {
          throw new Error('만능봇의 정리할 파일 폴더를 확인해 주세요.')
        }
        const hasIntakeFiles = await folders.run(root, 'hasIntakeFiles')
        return { ...snapshot(), intake: root, hasIntakeFiles }
      }
      case 'report': {
        if (nativeWorkspace) {
          const root = sortingRoot(sortingProfile)
          if (root && !recovered) {
            await folders.run(nativeWorkspace(root), 'recover', [[]])
            recovered = true
          }
          return { ...snapshot(), sorting: latestCommand(sortingProfile, report(sortingProfile)) }
        }
        if (catalog.data.intake && (await folders.run(catalog.data.intake, 'missing'))) {
          return { ...snapshot(), missing: true }
        }
        if (catalog.data.intake && !recovered) {
          const found = await folders.run(catalog.data.intake, 'recover', [catalog.data.folders])
          for (const item of found) {
            workspaces.activity.record(
              catalog.data.assistant.name,
              '옮김 확인',
              `${item.name} → ${item.location}`
            )
          }
          recovered = true
        }
        return {
          ...snapshot(),
          sorting: latestCommand(sortingProfile, withCreations(catalog, report(catalog.profile)))
        }
      }
      case 'undo':
        return { ...snapshot(), sorting: await workspaces.undo(input.id) }
      case 'hwpxState':
        return { ...snapshot(), hwpx: await workspaces.hwpxState(input.id) }
      case 'verifyCitations':
        return { ...snapshot(), verified: await workspaces.verifyCitations(input.text) }
      case 'delegations':
        return {
          ...snapshot(),
          notifications:
            input.notify === true && !workspaces.tickets.busy(catalog.data.assistant?.botId)
              ? workspaces.delegations.notifications()
              : [],
          delegations: workspaces.delegations.items().flatMap((item) => {
            // The folder may have been renamed since it was asked.
            const row = catalog.rows().find((r) => r.id === item.folder)
            return row ? [{ ...item, name: row.name }] : []
          })
        }
      case 'history':
        return { ...snapshot(), history: workspaces.activity.recent() }
      case 'list':
        break
      case 'pick':
        return { ...snapshot(), candidate: await workspaces.candidate(input.root) }
      case 'attach': {
        const row = await workspaces.attach(input.root, input.botId)
        pendingFolders.delete(row.root)
        selected = row.id
        parts = []
        break
      }
      case 'select': {
        const row = binding(input.id)
        if (input.folders?.length) {
          await folders.run(rootOf(row), 'status', [input.folders])
        }
        selected = row.id
        parts = input.folders ?? []
        break
      }
      case 'introduction': {
        const row = binding(input.id)
        if (row.role !== 'folder') {
          throw new Error('소개를 고칠 폴더봇을 선택해 주세요.')
        }
        if (input.value === undefined) {
          const { introduction } = await describe(row, folders)
          return { ...snapshot(), introduction }
        }
        catalog.introduce(input.id, input.value)
        break
      }
      case 'remove': {
        workspaces.remove(input.id)
        if (selected === input.id) {
          selected = undefined
          parts = []
        }
        break
      }
      case 'checkName':
        catalog.checkAssistant(input.name)
        break
      case 'assistant': {
        const bot = lookup(input.botId)
        if (!bot || bot.agent !== 'opencode') {
          throw new Error('만능봇을 찾지 못했습니다. 앱을 다시 열어 주세요.')
        }
        catalog.setAssistant(bot, !!catalog.data.assistant)
        break
      }
      default:
        throw new Error('목록에서 작업할 폴더를 다시 골라 주세요.')
    }
    return snapshot()
  }
  function current() {
    return catalog.rows().find((row) => row.id === selected) ?? catalog.rows()[0]
  }
  async function status() {
    const row = current()
    if (!row || (row.role === 'assistant' && !catalog.data.intake)) {
      return { root: '', files: [], moves: [] }
    }
    const root = rootOf(row)
    const sub = parts
    const { files, change } = await folders.run(root, 'status', [sub])
    return {
      root,
      category: row.name,
      folders: sub,
      id: row.id,
      files: files.map((file) => ({ ...file, category: row.name })),
      moves: [],
      change: change && { ...change, category: [row.name, ...change.folders].join(' / ') }
    }
  }
  function preview(category, name, browser = false) {
    const row = current()
    if (!row || row.name !== category) {
      throw new Error('목록에서 파일을 다시 골라 주세요.')
    }
    return folders.run(rootOf(row), browser ? 'browserFile' : 'preview', [parts, name])
  }
  async function restore(id) {
    const row = current()
    if (!row || row.role !== 'folder') {
      throw new Error('복원할 폴더를 선택해 주세요.')
    }
    const state = await folders.run(rootOf(row), 'restore', [id])
    workspaces.activity.record(row.name, '되돌림', state.restored)
    return status()
  }
  async function result(id) {
    const item = workspaces.delegations.items().find((x) => x.id === id)
    if (!item?.file || item.state !== 'done') {
      throw new Error('완성된 파일을 선택해 주세요.')
    }
    const row = binding(item.folder)
    const html = await folders.run(rootOf(row), 'preview', [item.parts, item.file])
    return { html, name: item.file }
  }
  return { handle, status, preview, restore, snapshot, result }
}
