// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type * as BotHosts from '@/lib/bot-hosts'
import type { Bot } from '#shared/bot-types'
import type { CreditReading } from '#shared/jeonbuk'
import type { SchoolDesk, SchoolRequest, SchoolRow } from '#shared/jeonbuk-folders'
import type { NativeChatMessage } from '#shared/native-chat/native-chat-types'
import { CreditLine } from '@/components/status-bar/CreditLine'
import { NativeChatBotRequestCard } from '@/components/native-chat/NativeChatBotRequestCard'
import { NativeChatBotUpdateFold } from '@/components/native-chat/messages/rows/NativeChatBotUpdateFold'
import { updateBotReporting } from '@/components/bots/settings-view/bot-update-reporting'
import { TooltipProvider } from '@/components/ui/tooltip'
import { publishBots, readHostBots } from '@/lib/bot-catalog-snapshot'
import { matchListNames } from './use-school-folders'
import { showRoomFiles } from './workroom-files'

const mode = vi.hoisted(() => ({ jeonbukUI: true }))
vi.mock('./mode', () => ({
  get jeonbukUI() {
    return mode.jeonbukUI
  },
  schoolDesktop: true,
  schoolOrca: false,
  hideSchoolFeature: () => false
}))
vi.mock('@/lib/bot-hosts', async (original) => ({
  ...(await original<typeof BotHosts>()),
  callBotRpc: async (
    _: unknown,
    method: string,
    params?: { botId: string; updates: Partial<Bot> }
  ) =>
    method === 'bots.update'
      ? {
          bot: {
            ...readHostBots('local').find(({ id }) => id === params?.botId),
            ...params?.updates
          }
        }
      : { outcome: null, answer: null, mailIds: [] }
}))

const bot = (id: string, name: string) =>
  ({
    id,
    name,
    hostId: 'local',
    agent: 'opencode',
    folderWorkspaceId: `home-${id}`,
    chatSessionId: `chat-${id}`,
    members: []
  }) as unknown as Bot
const row = (botId: string, name: string): SchoolRow => ({
  id: `row-${botId}`,
  botId,
  role: 'folder',
  name,
  root: `C:\\작업실\\${name}`
})
let rows: SchoolRow[]
let reading: ((value: CreditReading) => void) | undefined

function request(toBotId: string, toBotName: string): NativeChatMessage {
  return {
    id: `ask-${toBotId}`,
    role: 'system',
    timestamp: 1,
    source: 'transcript',
    blocks: [
      {
        type: 'text',
        text: `Handed to ${toBotName}: 수업자료`,
        presentation: 'bot-request',
        botRequest: {
          toBotId,
          toBotName,
          purpose: 'handoff',
          subject: '수업자료',
          messageId: `msg-${toBotId}`
        }
      }
    ]
  }
}
// As the chat kept them when they were sent.
const updates = [request('math', '5학년 수학 봄햇살53'), request('mail', '가정통신문 봄햇살53')]

beforeEach(() => {
  mode.jeonbukUI = true
  rows = [row('math', '5학년 수학 봄햇살53'), row('mail', '가정통신문 봄햇살53')]
  publishBots(rows.map((item) => bot(item.botId, item.name)))
  Object.assign(window, {
    api: {
      app: {
        onCreditReading(fn: typeof reading) {
          reading = fn
          return () => {}
        },
        async schoolDesk(input: SchoolRequest): Promise<SchoolDesk> {
          if (input.action === 'renameFolder') {
            rows = rows.map((item) => (item.id === input.id ? { ...item, name: input.name } : item))
          }
          return { rows }
        }
      }
    }
  })
  showRoomFiles({ rows })
})
afterEach(cleanup)

const showFold = () =>
  render(<NativeChatBotUpdateFold updates={updates} renderUpdate={() => null} foldKey="fold" />)
const foldLine = () => document.querySelector('[data-native-chat-bot-fold-line]')?.textContent

it('names every asked bot as the left list does, without the fixed subject', () => {
  showFold()
  expect(foldLine()).toMatch(/ 5학년 수학 봄햇살53, 가정통신문 봄햇살53$/)
  expect(document.body.textContent).not.toContain('수업자료')
})

it('follows a rename, also in a chat opened again later', () => {
  showFold()
  rows = [row('math', '6학년 수학'), rows[1]]
  act(() => showRoomFiles({ rows }))
  expect(foldLine()).toMatch(/ 6학년 수학, 가정통신문 봄햇살53$/)
  cleanup()
  showFold()
  expect(foldLine()).toMatch(/ 6학년 수학, 가정통신문 봄햇살53$/)
})

it('shows the same name in the opened record and the credit line', async () => {
  rows = [row('math', '6학년 수학'), rows[1]]
  showRoomFiles({ rows })
  const block = updates[0].blocks[0]
  if (block.type !== 'text' || !block.botRequest) {
    throw new Error('no request')
  }
  render(
    <TooltipProvider>
      <NativeChatBotRequestCard card={block.botRequest} cardId="a" timestamp={1} fallback="" />
      <CreditLine state={{ status: 'ready', remaining: 500 }} label="" />
    </TooltipProvider>
  )
  const cost = { estimated: false, unknown: false }
  await act(async () =>
    reading?.({
      last: { remaining: 500, at: 1 },
      failed: false,
      active: 0,
      bots: [
        { id: 'math', name: '5학년 수학 봄햇살53', amount: 1, ...cost },
        { id: 'mail', name: '가정통신문 봄햇살53', amount: 2, ...cost }
      ]
    })
  )
  expect(screen.getByRole('button', { name: '6학년 수학' })).toBeTruthy()
  expect(document.body.textContent).toContain('6학년 수학 1 · 가정통신문 봄햇살53 2')
  expect(document.body.textContent).not.toMatch(/5학년|수업자료/)
})

it('renames the folder with the bot from its settings', async () => {
  await updateBotReporting({ id: 'math', hostId: 'local' }, { name: '6학년 수학' })
  expect(rows[0].name).toBe('6학년 수학')
  expect(readHostBots('local')[0].name).toBe('6학년 수학')
})

it('gives a bot left behind by a rename the name on the left list', async () => {
  publishBots([bot('math', '수학'), bot('mail', rows[1].name)])
  await matchListNames(readHostBots('local'), rows)
  expect(readHostBots('local').map((item) => item.name)).toEqual(rows.map((item) => item.name))
})

it('leaves the original Orca line as it was', () => {
  mode.jeonbukUI = false
  showFold()
  expect(foldLine()).toMatch(/ 가정통신문 봄햇살53 · 수업자료$/)
})
