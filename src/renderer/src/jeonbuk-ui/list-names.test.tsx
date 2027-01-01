// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type * as BotHosts from '@/lib/bot-hosts'
import type { Bot } from '#shared/bot-types'
import type { CreditReading } from '#shared/jeonbuk'
import type { SchoolDesk, SchoolRequest, SchoolRow } from '#shared/jeonbuk-folders'
import type { NativeChatMessage } from '#shared/native-chat/native-chat-types'
import { foldedMailCard } from '#shared/agent-session/view/messages/folded-mail-card'
import { schoolFoldedMail, schoolMailLine, schoolMailView } from './mail-preview'
import { CreditLine } from '@/components/status-bar/CreditLine'
import { NativeChatBotRequestCard } from '@/components/native-chat/NativeChatBotRequestCard'
import { NativeChatBotUpdateFold } from '@/components/native-chat/messages/rows/NativeChatBotUpdateFold'
import { updateBotReporting } from '@/components/bots/settings-view/bot-update-reporting'
import { TooltipProvider } from '@/components/ui/tooltip'
import { publishBots, readHostBots } from '@/lib/bot-catalog-snapshot'
import { matchListNames } from './use-school-folders'
import { showRoomFiles } from './workroom-files'
import { FolderBotGroup } from './FolderBotGroup'
import { useAppStore } from '@/store'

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
          if (input.action === 'assistant') {
            const saved = readHostBots('local').find((item) => item.id === input.botId)!
            rows = rows.map((item) =>
              item.botId === saved.id ? { ...item, name: saved.name } : item
            )
          }
          return { rows }
        }
      }
    }
  })
  showRoomFiles({ rows })
})
afterEach(cleanup)

function receivedMail(bodies: string[]): NativeChatMessage {
  let text = ''
  const messages = bodies.map((body, i) => {
    text += '──── From: BOT (bot) (handoff) ────\nSubject: '
    const start = text.length
    text += '수업자료\n'
    const at = text.length
    text += `${body}\n`
    return {
      messageId: `msg_${i}`,
      runId: 'run_test',
      from: 'bot',
      content: { subject: [start, at - 1], body: [at, at + body.length] } as const
    }
  })
  return {
    id: 'received',
    timestamp: 1,
    role: 'user',
    source: 'transcript',
    blocks: [{ type: 'text', text }],
    from: {
      kind: 'agent',
      senders: [
        {
          name: '총괄',
          bot: true,
          party: { address: 'bot', orcaSessionId: null, terminalHandle: null }
        }
      ],
      orchestration: { message: 'mail-notice', mailbox: 'bot:class', dispatchId: null, messages }
    }
  }
}

it('받은 쪽지의 미리 보기가 근거와 번호, 경로를 옮기거나 저장된 제목을 바꾸지 않는다', () => {
  const body =
    "도서 목록 확인: 35권 msg_aa1122334455 'C:\\임시 폴더\\도서.txt'\n부족한 책은 따로 적으세요."
  const mail = `${body}\n이번 부탁에만 쓸 근거입니다.\n[{"source":"자료/도서.txt","value":"35권"}]`
  const message = receivedMail([mail])
  const before = JSON.stringify(message)
  const view = schoolMailView(message)
  expect(view?.body).toBe(body)
  expect(view?.subject).toContain('도서 목록 확인')
  expect(view?.subject).not.toMatch(/35권|도서.txt|msg_|임시|부족|근거|source|value/)
  const long = receivedMail(['기간별 안건 정리 '.repeat(8)])
  expect(schoolMailView(long)?.subject.length).toBeLessThanOrEqual(40)
  expect(schoolMailView(receivedMail(['자료 정리 source: 자료/a.txt value: 안건']))?.subject).toBe(
    '자료 정리'
  )
  expect(schoolMailView(receivedMail(['문서 작성\n\n```\n{"schoolMail":"test"}\n```']))?.body).toBe(
    '문서 작성'
  )
  expect(JSON.stringify(message)).toBe(before)
  const batch = receivedMail([mail, '준비물 확인\n개수를 적어 주세요.'])
  const original = foldedMailCard(batch.blocks, batch.from!)
  const shown = schoolFoldedMail(original)
  expect(shown?.firstSubject).toBe(view?.subject)
  expect(schoolMailLine(batch, '수업자료')).toBe(view?.subject)
  expect(shown?.items[1].subject).toBe('준비물 확인')
  expect(original?.firstSubject).toBe('수업자료')
  mode.jeonbukUI = false
  expect(schoolMailView(message)).toBeUndefined()
  expect(schoolFoldedMail(original)).toBe(original)
})

it('기본 이름만 바꾸고 같은 봇의 대화와 모델 및 직접 붙인 이름을 보존한다', async () => {
  const lead = { ...bot('lead', '비서'), launch: { model: 'jbai/claude-sonnet-5-6' } }
  rows = [{ id: 'old', botId: 'lead', role: 'assistant', name: '비서' }, row('other', '비서실')]
  publishBots([lead, bot('other', '비서실')])
  await matchListNames(readHostBots('local'), rows)
  expect(rows.map((item) => item.name)).toEqual(['만능봇', '비서실'])
  expect(readHostBots('local')[0]).toMatchObject({
    id: 'lead',
    name: '만능봇',
    chatSessionId: 'chat-lead',
    launch: lead.launch
  })
  rows[0] = { ...rows[0], name: '길잡이' }
  publishBots([{ ...lead, name: '길잡이' }, bot('other', '비서실')])
  await matchListNames(readHostBots('local'), rows)
  expect(readHostBots('local')[0].name).toBe('길잡이')
})

it('이전 작업실에 만능봇이라는 폴더가 있어도 그 폴더와 두 대화를 그대로 둔다', async () => {
  const lead = bot('lead', '비서')
  rows = [{ id: 'old', botId: 'lead', role: 'assistant', name: '비서' }, row('existing', '만능봇')]
  publishBots([lead, bot('existing', '만능봇')])
  await matchListNames(readHostBots('local'), rows)
  await matchListNames(readHostBots('local'), rows)
  expect(rows.map((item) => item.name)).toEqual(['만능봇(총괄인공지능)', '만능봇'])
  expect(readHostBots('local').map(({ name, chatSessionId }) => [name, chatSessionId])).toEqual([
    ['만능봇(총괄인공지능)', 'chat-lead'],
    ['만능봇', 'chat-existing']
  ])
})

it('폴더봇이 늘어도 접기를 유지하고 알림과 저장한 펴기 상태를 복원한다', () => {
  const previous = useAppStore.getState().collapsedGroups
  let saved: string[] = []
  Object.assign(window.api, {
    ui: {
      set: async (value: { collapsedGroups: string[] }) => {
        saved = value.collapsedGroups
      }
    }
  })
  useAppStore.setState({ collapsedGroups: new Set<string>() })
  const working = {
    unread: true,
    paused: false,
    activity: { own: 'working' as const, workerStatuses: [], asks: [] }
  }
  const asking = {
    unread: false,
    paused: false,
    activity: { own: 'permission' as const, workerStatuses: [], asks: [null] }
  }
  const group = <FolderBotGroup entries={[working, asking]}>새로 추가한 일</FolderBotGroup>
  try {
    const view = render(<FolderBotGroup entries={[working]}>기존 일</FolderBotGroup>)
    view.rerender(group)
    const toggle = screen.getByRole('button')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.textContent).toMatch(/폴더봇 2개.*허락 대기 1.*안 읽은 답 1.*작업 중 1/)
    expect(screen.queryByText('새로 추가한 일')).toBeNull()
    fireEvent.click(toggle)
    view.unmount()
    useAppStore.setState({ collapsedGroups: new Set(saved) })
    render(group)
    expect(screen.getByText('새로 추가한 일')).toBeTruthy()
    fireEvent.click(screen.getByRole('button'))
    expect(saved).toEqual([])
  } finally {
    cleanup()
    useAppStore.setState({ collapsedGroups: previous })
  }
})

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
