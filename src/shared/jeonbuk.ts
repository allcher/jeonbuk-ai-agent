import type { SchoolDesk, SchoolRequest } from './jeonbuk-folders'
import type { SchoolMediaApi } from './school-media'
import type { TeacherTodoApi } from './jeonbuk-todos'
import type { TeacherToolApi } from './jeonbuk-tools'

import product from './jeonbuk-product.json'

export const schoolAssistant = {
  name: '만능봇',
  model: 'claude-sonnet-5-6',
  title: '만능봇(총괄인공지능)',
  hint: '무엇이든 여기에 말하세요'
} as const

export const schoolWarning = [
  {
    symbol: '✕',
    label: '넣지 마세요',
    text: '학생과 학부모 정보, 성적, 상담 내용, 비공개 공문(이름을 바꿔도 안 됩니다)'
  },
  {
    symbol: '●',
    label: '넣어도 됩니다',
    text: '직접 만든 학습지처럼 개인정보가 없는 자료'
  }
] as const

export const jeonbuk = {
  ...product,
  gateway: 'https://api.baze.co/v1/gateway',
  models: [
    { id: 'claude-haiku-5-5', label: 'Haiku 5.5', effort: 'low' },
    { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5', effort: 'low' },
    { id: 'claude-sonnet-5-6', label: 'Sonnet 5.6', effort: 'medium' },
    { id: 'claude-opus-5-6', label: 'Opus 5.6', effort: 'medium' }
  ]
} as const

export type JeonbukCredits =
  | { status: 'ready'; remaining: number }
  | { status: 'missing' | 'unavailable' | 'invalid' | 'storage' | 'offline' | 'empty' }

export type SchoolKeyPreview = { id: string; suffix: string }

export type CreditReading = {
  last?: { remaining: number; at: number }
  failed: boolean
  active: number
  bots: { id: string; name: string; amount: number; estimated: boolean; unknown: boolean }[]
}

export const accountMessages = {
  missing: '키 입력',
  unavailable: '전북AI에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
  invalid: '키가 틀렸거나 더 쓸 수 없습니다. 전북AI에서 키를 다시 복사해 주세요.',
  storage:
    '이 컴퓨터에서 키를 잠가 두거나 지울 수 없습니다. 저장 공간과 쓰기 권한을 확인해 주세요.',
  offline: '인터넷 연결을 확인한 뒤 다시 시도해 주세요.',
  empty: '사용할 크레딧이 없습니다. 잔액을 확인해 주세요.'
}

export type SchoolChange = {
  id: string
  name: string
  category: string
  action: 'replace' | 'delete' | 'move'
  hwpxScope?: string
  before: string
  after?: string
}
export type SchoolFolderState = {
  id?: string
  category?: string
  folders?: string[]
  change?: Omit<SchoolChange, 'before' | 'after'>
  root: string
  files: { name: string; category: string; directory?: boolean }[]
  moves: { name: string; category: string; at: string }[]
}

export type SchoolMode = 'teacher' | 'orca'
export type SchoolApi = SchoolMediaApi &
  Partial<TeacherTodoApi & TeacherToolApi> & {
    readonly schoolMode: SchoolMode
    setSchoolMode: (mode: SchoolMode) => Promise<boolean>
    schoolDesk?: (request: SchoolRequest) => Promise<SchoolDesk>
    schoolFolder?: (
      mode: 'choose' | 'status' | 'undo' | 'restore' | 'allow' | 'deny',
      input?: string
    ) => Promise<SchoolFolderState>
    onSchoolChange?: (fn: (change: SchoolChange | null) => void) => () => void
    openSchoolHtml?: (category: string, name: string, large: boolean) => Promise<void>
    schoolHtml?: (category: string, name: string) => Promise<string>
    jeonbukCredits?: (key?: string) => Promise<JeonbukCredits>
    onSchoolKeyCopy?: (show: (preview: SchoolKeyPreview | null | undefined) => void) => () => void
    confirmSchoolKey?: (id: string) => Promise<JeonbukCredits>
    forgetSchoolKey?: () => Promise<JeonbukCredits>
    onSchoolFilesChanged?: (fn: () => void) => () => void
    onSchoolAccount?: (fn: (state: JeonbukCredits) => void) => () => void
    onCreditReading?: (fn: (reading: CreditReading) => void) => () => void
  }
