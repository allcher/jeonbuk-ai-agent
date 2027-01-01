import { mascotAvatar } from '#shared/bot-avatar'
import { chooseMascot } from './choose-mascot'
import { showRoomFiles } from './workroom-files'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { SchoolDesk, SchoolRequest, SchoolRow } from '#shared/jeonbuk-folders'
import { jeonbuk, schoolAssistant } from '#shared/jeonbuk'
import type { Bot } from '#shared/bot-types'
import { createBot, deleteBot, refreshBotHost, updateBot } from '@/lib/bot-catalog'
import { appStoreActions } from '@/store/actions'
import { ownBotHost } from '@/lib/bot-hosts'
import { jeonbukUI } from './mode'
import type { NewChatPermissionSettings } from '#shared/agent-launch/permissions/agent-chat-permission-mode'

export function messageOf(error: unknown): string {
  return (
    (error instanceof Error && error.message.split('Error: ').at(-1)) ||
    '작업 폴더를 확인해 주세요.'
  )
}
function folderError(error: unknown): string {
  const message = messageOf(error)
  if (message.includes('bot_name_taken')) {
    return '같은 이름의 폴더봇이 있습니다. 다른 이름을 적어 주세요.'
  }
  return /^[가-힣][^\r\n]*[가-힣]\.$/.test(message)
    ? message
    : '폴더봇을 만들지 못했습니다. 이름과 작업실 쓰기 권한을 확인해 주세요.'
}
export async function school(request: SchoolRequest): Promise<SchoolDesk> {
  const desk = await window.api.app.schoolDesk?.(request)
  if (!desk) {
    throw new Error(`${jeonbuk.name}에서 다시 열어 주세요.`)
  }
  showRoomFiles(desk)
  return desk
}
export async function createSchoolBot(
  name: string,
  modelId: (typeof jeonbuk.models)[number]['id'] = jeonbuk.models[0].id
) {
  return createBot(ownBotHost().hostId, {
    name,
    agent: 'opencode',
    avatar: mascotAvatar(chooseMascot()),
    launch: { model: `jbai/${modelId}` },
    takingOver: true
  })
}
async function renameFolderBot(bot: Bot, row: SchoolRow, name: string) {
  if (row.outside || row.role !== 'folder' || row.botId !== bot.id) {
    throw new Error('지금은 폴더 이름을 바꿀 수 없습니다.')
  }
  await updateBot(bot, { name })
  try {
    return await school({ action: 'renameFolder', id: row.id, name })
  } catch (error) {
    await updateBot(bot, { name: row.name })
    throw error
  }
}
async function renameAssistant(bot: Bot, name: string) {
  await school({ action: 'checkName', name })
  if (name !== bot.name) {
    await updateBot(bot, { name })
  }
  try {
    return await school({ action: 'assistant', botId: bot.id })
  } catch (error) {
    if (name !== bot.name) {
      await updateBot(bot, { name: bot.name })
    }
    throw error
  }
}
/** Renames from the bot's settings what the left list renames: the bot and its folder together. */
export async function renameListed(bot: Bot, name: string) {
  const { rows } = await school({ action: 'list' })
  const row = rows.find((item) => item.botId === bot.id)
  if (!row) {
    return false
  }
  await (row.role === 'assistant' ? renameAssistant(bot, name) : renameFolderBot(bot, row, name))
  window.dispatchEvent(new Event('school-ready'))
  return true
}
function freeAssistantName(rows: readonly SchoolRow[], bots: readonly Bot[] = []): string {
  const used = new Set([...rows, ...bots].map((item) => item.name.toLowerCase()))
  if (!used.has(schoolAssistant.name)) {
    return schoolAssistant.name
  }
  let name: string = schoolAssistant.title
  for (let n = 2; used.has(name); n++) {
    name = `${schoolAssistant.title} ${n}`
  }
  return name
}

/** The left list names a bot. A rename cut off halfway leaves the bot's own name behind it. */
export async function matchListNames(bots: readonly Bot[], rows: readonly SchoolRow[]) {
  for (const row of rows) {
    const bot = bots.find((item) => item.id === row.botId)
    if (bot && row.role === 'assistant' && row.name === '비서') {
      // A restart can find the bot already renamed but the desk still on the old name.
      const name = bot.name === '비서' ? freeAssistantName(rows, bots) : bot.name
      await renameAssistant(bot, name)
      window.dispatchEvent(new Event('school-ready'))
      continue
    }
    if (bot && bot.name !== row.name) {
      await updateBot(bot, { name: row.name })
    }
  }
}
let opening: Promise<SchoolDesk> | undefined
let permissionReady = false
export function schoolPermissionUpdate(settings: NewChatPermissionSettings) {
  const { agentPermissionDefault, agentPermissionOverrides, nativeChatPermissionMode } = settings
  if (
    agentPermissionOverrides?.opencode ||
    (agentPermissionDefault ?? nativeChatPermissionMode) !== 'full-access'
  ) {
    return
  }
  return agentPermissionDefault
    ? { agentPermissionOverrides: { ...agentPermissionOverrides, opencode: 'ask' as const } }
    : { nativeChatPermissionMode: 'ask' as const }
}

async function startDesk() {
  const current = await school({ action: 'list' })
  if (jeonbukUI && !permissionReady) {
    const update = schoolPermissionUpdate(await window.api.settings.get())
    if (update) {
      await appStoreActions.updateSettingsOrThrow(update)
    }
    permissionReady = true
  }
  if (current.rows.some((row) => row.role === 'assistant')) {
    return current
  }
  const bot = await createSchoolBot(freeAssistantName(current.rows), 'claude-sonnet-5-6')
  try {
    return await school({ action: 'assistant', botId: bot.id })
  } catch (error) {
    await deleteBot(bot)
    throw error
  }
}
export function useSchoolFolders() {
  const [desk, setDesk] = useState<SchoolDesk>({ rows: [] })
  const [busy, setBusy] = useState(false)
  const [warning, setWarning] = useState('')
  const lastBots = useRef<string>(undefined)
  const refresh = useCallback(async () => {
    try {
      opening ??= startDesk().finally(() => {
        opening = undefined
      })
      const initial = await opening
      setDesk(initial)
      const ids = JSON.stringify(initial.rows.map((row) => row.botId))
      if (lastBots.current !== undefined && lastBots.current !== ids) {
        await Promise.all([
          refreshBotHost('local'),
          appStoreActions.fetchFolderWorkspaces({ runtimeEnvironmentId: null })
        ])
      }
      lastBots.current = ids
      setWarning('')
    } catch (error) {
      setWarning(messageOf(error))
    }
  }, [])
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const reload = () => {
      clearTimeout(timer)
      void refresh()
    }
    const stop = window.api.app.onSchoolFilesChanged?.(() => {
      clearTimeout(timer)
      timer = setTimeout(reload, 200)
    })
    window.addEventListener('school-ready', reload)
    return () => {
      clearTimeout(timer)
      stop?.()
      window.removeEventListener('school-ready', reload)
    }
  }, [refresh])
  async function add(
    setup?: Extract<SchoolRequest, { action: 'desktopFolders' | 'createFolder' }>
  ) {
    if (busy) {
      return
    }
    setBusy(true)
    setWarning('')
    try {
      const response = await school(setup ?? { action: 'pick' })
      if (setup) {
        setDesk(response)
        if (response.partial) {
          setWarning(
            '정리할 파일은 준비했습니다. 작업 폴더 이름과 쓰기 권한을 확인한 뒤 다시 눌러 주세요.'
          )
        }
      }
      const { candidate } = response
      if (!candidate) {
        return
      }
      let bot: Bot | undefined
      try {
        bot = await createSchoolBot(candidate.name)
        setDesk(await school({ action: 'attach', root: candidate.root, botId: bot.id }))
      } catch (error) {
        const { root, creation } = candidate
        if (creation) {
          await school({ action: 'cancelFolder', root, creation }).catch(() => {})
        }
        if (bot) {
          await deleteBot(bot)
        }
        throw error
      }
      return bot
    } catch (error) {
      setWarning(folderError(error))
      return undefined
    } finally {
      setBusy(false)
    }
  }
  async function renameRoom(bot: Bot, row: SchoolRow, name: string) {
    if (busy) {
      throw new Error('지금은 폴더 이름을 바꿀 수 없습니다.')
    }
    setBusy(true)
    try {
      setDesk(await renameFolderBot(bot, row, name))
      setWarning('')
    } catch (error) {
      setWarning(messageOf(error))
      throw new Error(messageOf(error))
    } finally {
      setBusy(false)
    }
  }
  async function remove(bot: Bot) {
    const row = desk.rows.find((item) => item.botId === bot.id)
    if (busy || !row || row.role !== 'folder') {
      return
    }
    setBusy(true)
    setWarning('')
    try {
      setDesk(await school({ action: 'remove', id: row.id }))
      await deleteBot(bot)
      toast.success('목록에서 뺐습니다. 폴더와 파일은 그대로 있습니다.')
    } catch (error) {
      setWarning(messageOf(error))
    } finally {
      setBusy(false)
    }
  }
  async function rename(bot: Bot, name: string) {
    if (busy || bot.id !== desk.rows.find((row) => row.role === 'assistant')?.botId) {
      return false
    }
    setBusy(true)
    setWarning('')
    try {
      setDesk(await renameAssistant(bot, name))
      return true
    } catch (error) {
      setWarning(messageOf(error))
      return false
    } finally {
      setBusy(false)
    }
  }
  async function intake(mode: 'start' | 'existing' | 'another' | 'recreate') {
    setBusy(true)
    try {
      setDesk(await school({ action: 'intake', mode }))
      setWarning('')
    } catch (error) {
      setWarning(messageOf(error))
    } finally {
      setBusy(false)
    }
  }
  async function askChanges(enabled: boolean) {
    setBusy(true)
    try {
      setDesk(await school({ action: 'askChanges', enabled }))
      setWarning('')
    } catch (error) {
      setWarning(messageOf(error))
    } finally {
      setBusy(false)
    }
  }
  return { desk, add, remove, rename, renameRoom, refresh, busy, warning, intake, askChanges }
}
