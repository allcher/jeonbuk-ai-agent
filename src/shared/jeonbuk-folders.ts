export type SchoolRow = {
  id: string
  botId: string
  role: 'assistant' | 'folder'
  name: string
  root?: string
  outside?: boolean
}
export type SchoolEvent = { at: string; actor: string; action: string; detail: string }
export type Sorting = {
  foldersOnly?: boolean
  remaining: number
  id: string
  at: string
  undoable: boolean
  files: {
    name: string
    reason: string
    location?: string
    restored?: boolean
    issue?: string
    uncertain?: boolean
  }[]
}
type Priced = { id: string; name: string; price: number | null; fee: number | null }
export type ShopState = {
  mode: 'teacher' | 'bot' | 'idle'
  name?: string
  question?: { id: string; folder: string; name: string; spec: string; qty: number }
  matches: (Priced & { specs: string[]; available: boolean })[]
  cart?: {
    items: (Priced & { spec: string; qty: number | null; total: number | null; url: string })[]
    amount: number | null
    notice?: string
  }
  file?: string
}
export type SchoolDesk = {
  introduction?: string
  askChanges?: boolean
  shopping?: boolean
  shop?: ShopState
  picture?: { count: number; index: number; image: string }
  missing?: boolean
  sorting?: Sorting
  /** One Hangul edit: undoable, undone, or its kept original is no longer there. */
  hwpx?: 'kept' | 'restored' | 'gone'
  needsName?: boolean
  existing?: boolean
  conflict?: { names: string[]; blocked: boolean }
  partial?: boolean
  history?: SchoolEvent[]
  verified?: boolean
  notifications?: string[]
  delegations?: {
    notice?: string
    pending?: boolean
    id: string
    name: string
    state: 'working' | 'failed' | 'stopped' | 'done'
    file?: string
  }[]
  rows: SchoolRow[]
  intake?: string
  hasIntakeFiles?: boolean
  roomNotice?: { text: string; path: string }
  candidate?: { root: string; name: string; creation?: string }
}
export type SchoolRequest =
  | { action: 'workroom' }
  | { action: 'createFolder'; name: string }
  | { action: 'cancelFolder'; root: string; creation: string }
  | { action: 'renameFolder'; name: string; id: string }
  | { action: 'introduction'; id: string; value?: string }
  | { action: 'askChanges'; enabled: boolean }
  | { action: 'shopStatus' | 'shopClose' | 'shopReturn'; id?: string }
  | { action: 'shopOpen'; id: string; box: { x: number; y: number; width: number; height: number } }
  | { action: 'shopAnswer'; id?: string; question: string; yes: boolean }
  | { action: 'hangul'; id: string; folders: string[]; name: string; index: number }
  | { action: 'list' | 'history' }
  | { action: 'delegations'; notify?: boolean }
  | { action: 'openResult'; id: string }
  | { action: 'verifyCitations'; text: string }
  | { action: 'pick'; root?: string }
  | { action: 'attach'; root: string; botId: string }
  | { action: 'remove'; id: string }
  | { action: 'assistant'; botId: string }
  | { action: 'select'; id: string; folders?: string[] }
  | { action: 'checkName'; name: string }
  | { action: 'intake'; mode: 'start' | 'existing' | 'another' | 'recreate' }
  | { action: 'desktopFolders'; name: string; mode: 'start' | 'existing' | 'another' }
  | { action: 'report' }
  | { action: 'intakeStatus'; botId: string }
  | { action: 'undo' | 'hwpxState'; id: string }
  | { action: 'standardChoices' }
  | { action: 'standardAnswer'; id: string; codes: string[] }
  | { action: 'sortAnswer'; id: string; answers: { name: string; folderId?: string }[] }
